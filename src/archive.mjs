import fs from 'node:fs';
import path from 'node:path';
import {
  buildTraceabilityMatrix,
  parseArchDoc,
  parseDesignDoc,
  parseRequirementsDoc,
  scanTestTagRefs,
} from './tracer.mjs';
import {
  ensureDir,
  getGitState,
  readJsonIfExists,
  readTextIfExists,
  writeJson,
} from './utils.mjs';

const BASELINE_REL = '.sop/regression-baseline.json';

export function loadRegressionBaseline(cwd) {
  return readJsonIfExists(path.join(cwd, BASELINE_REL)) || {
    schemaVersion: '1.0.0',
    updatedAt: null,
    lockedAcs: {},
  };
}

export function checkRegressionBaseline(cwd) {
  const baseline = loadRegressionBaseline(cwd);
  const lockedEntries = Object.values(baseline.lockedAcs || {});
  if (lockedEntries.length === 0) {
    return {
      ok: true,
      passed: true,
      lockedCount: 0,
      intactCount: 0,
      missingAcs: [],
    };
  }

  const acToTests = scanTestTagRefs(cwd);
  const missingAcs = [];
  for (const entry of lockedEntries) {
    const refs = acToTests.get(entry.acId) || [];
    if (refs.length === 0) {
      missingAcs.push({
        acId: entry.acId,
        reqId: entry.reqId,
        iteration: entry.iteration,
        expectedFiles: entry.testFiles || [],
      });
    }
  }

  const passed = missingAcs.length === 0;
  return {
    ok: passed,
    passed,
    lockedCount: lockedEntries.length,
    intactCount: lockedEntries.length - missingAcs.length,
    missingAcs,
  };
}

export function lockRegressionBaseline(cwd, opts = {}) {
  const trace = buildTraceabilityMatrix(cwd);
  const baseline = loadRegressionBaseline(cwd);
  const iterationLabel = opts.iteration || getGitState(cwd).branch || 'current';
  const now = new Date().toISOString();

  const newlyLocked = [];
  for (const row of trace.rows) {
    if (row.testCodeRefs.length === 0) continue;
    const files = Array.from(new Set(row.testCodeRefs.map((r) => r.file)));
    if (!baseline.lockedAcs[row.acId]) {
      newlyLocked.push(row.acId);
    }
    baseline.lockedAcs[row.acId] = {
      acId: row.acId,
      reqId: row.reqId,
      description: row.description,
      iteration: baseline.lockedAcs[row.acId]?.iteration || iterationLabel,
      lockedAt: baseline.lockedAcs[row.acId]?.lockedAt || now,
      updatedAt: now,
      testFiles: files,
    };
  }

  baseline.updatedAt = now;
  writeJson(path.join(cwd, BASELINE_REL), baseline);

  return {
    ok: true,
    baselinePath: BASELINE_REL,
    totalLocked: Object.keys(baseline.lockedAcs).length,
    newlyLocked,
  };
}

function sanitizeSlug(raw) {
  return String(raw || 'iteration')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'iteration';
}

export function archiveIteration(cwd, opts = {}) {
  const curDir = path.join(cwd, '.sop', 'current');
  if (!fs.existsSync(curDir)) {
    throw new Error('No .sop/current/ directory found. Nothing to archive.');
  }
  const files = fs.readdirSync(curDir).filter((f) => fs.statSync(path.join(curDir, f)).isFile());
  if (files.length === 0) {
    throw new Error('.sop/current/ is empty. Nothing to archive.');
  }

  const report = readJsonIfExists(path.join(curDir, '05-verify-report.json'));
  if (!opts.force && (!report || !report.passed)) {
    throw new Error(
      'Cannot archive unverified iteration: .sop/current/05-verify-report.json missing or FAILED. Run `solo-sop verify` first (or pass --force).',
    );
  }

  const git = getGitState(cwd);
  const profile = readJsonIfExists(path.join(curDir, 'profile.json'));
  const trace = buildTraceabilityMatrix(cwd);

  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
  const slug = sanitizeSlug(opts.slug || git.branch || profile?.changeType || 'iteration');
  const archiveId = `${stamp}-${slug}`;
  const archiveDir = path.join(cwd, '.sop', 'archive', archiveId);
  ensureDir(archiveDir);

  // Lock verified ACs into regression baseline BEFORE clearing .sop/current/
  const baselineLock = lockRegressionBaseline(cwd, { iteration: archiveId });

  for (const file of files) {
    fs.copyFileSync(path.join(curDir, file), path.join(archiveDir, file));
  }

  const manifest = {
    schemaVersion: '1.0.0',
    archiveId,
    slug,
    archivedAt: new Date().toISOString(),
    archivedWithForce: Boolean(opts.force),
    git: {
      branch: git.branch,
      head: git.head,
      shortHead: git.shortHead,
    },
    changeType: profile?.changeType || null,
    riskLevel: profile?.riskLevel || null,
    verifyRunId: report?.runId || null,
    verifyPassed: Boolean(report?.passed),
    reqs: trace.reqs.map((r) => r.id),
    acs: trace.rows.map((r) => r.acId),
    adrs: trace.adrs.map((a) => a.id),
    tasks: trace.tasks.map((t) => t.id),
    files,
  };
  writeJson(path.join(archiveDir, 'archive-manifest.json'), manifest);

  if (!opts.keepCurrent) {
    for (const file of files) {
      fs.unlinkSync(path.join(curDir, file));
    }
  }

  return {
    ok: true,
    archiveId,
    archivePath: path.relative(cwd, archiveDir),
    archivedFiles: files,
    clearedCurrent: !opts.keepCurrent,
    baselineLockedCount: baselineLock.totalLocked,
    newlyLockedAcs: baselineLock.newlyLocked,
  };
}

/**
 * Load active (.sop/current) + all historical (.sop/archive/*) iterations
 * so S7 triage can trace defects across months of archived iterations.
 */
export function loadAllIterations(cwd) {
  const iterations = [];

  const readIterDir = (id, dirPath, kind) => {
    const reqText = readTextIfExists(path.join(dirPath, '01-req.md'));
    const archText = readTextIfExists(path.join(dirPath, '02-arch.md'));
    const designText = readTextIfExists(path.join(dirPath, '03-design.md'));
    const profile = readJsonIfExists(path.join(dirPath, 'profile.json'));
    const verifyReport = readJsonIfExists(path.join(dirPath, '05-verify-report.json'));
    const manifest = readJsonIfExists(path.join(dirPath, 'archive-manifest.json'));
    if (!reqText && !archText && !designText && !profile) return null;

    const { reqs, acs } = parseRequirementsDoc(reqText);
    const { adrs } = parseArchDoc(archText);
    const { tasks, acMatrix, allowedFiles } = parseDesignDoc(designText);

    return {
      id,
      kind,
      dirPath,
      profile,
      verifyReport,
      manifest,
      reqs,
      acs,
      adrs,
      tasks,
      acMatrix,
      allowedFiles,
    };
  };

  const curDir = path.join(cwd, '.sop', 'current');
  if (fs.existsSync(curDir)) {
    const cur = readIterDir('current', curDir, 'current');
    if (cur) iterations.push(cur);
  }

  const archiveRoot = path.join(cwd, '.sop', 'archive');
  if (fs.existsSync(archiveRoot)) {
    const dirs = fs
      .readdirSync(archiveRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort()
      .reverse();
    for (const name of dirs) {
      const item = readIterDir(`archive/${name}`, path.join(archiveRoot, name), 'archive');
      if (item) iterations.push(item);
    }
  }

  return iterations;
}
