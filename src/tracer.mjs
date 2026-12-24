import fs from 'node:fs';
import path from 'node:path';
import {
  getGitState,
  readJsonIfExists,
  readTextIfExists,
  runGit,
  walkFiles,
} from './utils.mjs';

const TEST_FILE_RE = /(?:^|\/)(?:tests?|__tests__|specs?|e2e)\/|\.(?:test|spec)\.[a-z0-9]+$|_test\.go$|^test_.*\.py$/i;

export function parseRequirementsDoc(text) {
  const reqs = [];
  const acs = [];
  if (!text) return { reqs, acs };

  const reqRe = /\b(REQ-\d+)\b[:\s-]*(.*)/g;
  const seenReq = new Set();
  for (const line of text.split(/\r?\n/)) {
    if (/^#{1,4}\s+/.test(line) || /^[-*]\s+/.test(line)) {
      const m = line.match(/\b(REQ-\d+)\b[:\s-]*(.*)/);
      if (m && !seenReq.has(m[1])) {
        seenReq.add(m[1]);
        reqs.push({ id: m[1], title: m[2].replace(/\*\*/g, '').trim() });
      }
    }
    const acMatch = line.match(/\b(AC-\d+\.\d+)\b[:\s-]*(.*)/);
    if (acMatch) {
      const parentReq = `REQ-${acMatch[1].slice(3).split('.')[0]}`;
      acs.push({
        id: acMatch[1],
        reqId: parentReq,
        description: acMatch[2].replace(/\*\*/g, '').trim(),
      });
    }
  }
  void reqRe;
  return { reqs, acs };
}

export function parseArchDoc(text) {
  const adrs = [];
  if (!text) return { adrs };
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^#{1,4}\s+.*?\b(ADR-\d+)\b[:\s-]*(.*)/);
    if (m) {
      const linkedReqs = Array.from(new Set(line.match(/\bREQ-\d+\b/g) || []));
      adrs.push({ id: m[1], title: m[2].trim(), linkedReqs });
    }
  }
  return { adrs };
}

export function parseDesignDoc(text) {
  const tasks = [];
  const acMatrix = [];
  const allowedFiles = new Set();
  if (!text) return { tasks, acMatrix, allowedFiles: [] };

  for (const line of text.split(/\r?\n/)) {
    const taskMatch = line.match(/\b(TASK-\d+)\b(.*)/);
    if (taskMatch && (line.trim().startsWith('-') || line.trim().startsWith('*') || line.trim().startsWith('#'))) {
      const linkedReqs = Array.from(new Set(line.match(/\bREQ-\d+\b/g) || []));
      const linkedAdrs = Array.from(new Set(line.match(/\bADR-\d+\b/g) || []));
      tasks.push({
        id: taskMatch[1],
        summary: taskMatch[2].replace(/\*\*/g, '').trim(),
        linkedReqs,
        linkedAdrs,
      });
    }

    if (/Files?\s*:/i.test(line)) {
      const backticks = line.matchAll(/`([^`]+)`/g);
      for (const b of backticks) {
        allowedFiles.add(b[1].trim());
      }
    }

    // Parse Markdown table rows mapping AC-xxx.y -> Layer -> Test target
    if (line.trim().startsWith('|') && /\bAC-\d+\.\d+\b/.test(line)) {
      const cols = line
        .split('|')
        .map((c) => c.trim())
        .filter(Boolean);
      const acId = (cols[0] || '').match(/\b(AC-\d+\.\d+)\b/)?.[1];
      if (acId) {
        acMatrix.push({
          acId,
          layer: (cols[1] || '').replace(/`/g, '').trim(),
          target: (cols[2] || '').replace(/`/g, '').trim(),
          notes: cols[3] || '',
        });
      }
    }
  }

  return { tasks, acMatrix, allowedFiles: Array.from(allowedFiles) };
}

export function scanTestTagRefs(cwd) {
  const acToTests = new Map();
  const files = walkFiles(cwd);
  for (const full of files) {
    const rel = path.relative(cwd, full).replace(/\\/g, '/');
    if (!TEST_FILE_RE.test(rel)) continue;
    const stat = fs.statSync(full);
    if (stat.size > 512 * 1024) continue;
    const content = fs.readFileSync(full, 'utf8');
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const matches = lines[i].match(/\bAC-\d+\.\d+\b/g);
      if (!matches) continue;
      for (const acId of matches) {
        if (!acToTests.has(acId)) acToTests.set(acId, []);
        acToTests.get(acId).push({ file: rel, line: i + 1 });
      }
    }
  }
  return acToTests;
}

export function scanGitCommitLinks(cwd) {
  const res = runGit(['log', '-n', '100', '--format=%H|%h|%aI|%s'], cwd);
  if (!res.ok || !res.stdout) return [];
  const commits = [];
  for (const line of res.stdout.split('\n').filter(Boolean)) {
    const [sha, shortSha, date, ...subjectParts] = line.split('|');
    const subject = subjectParts.join('|');
    const taskIds = Array.from(new Set(subject.match(/\bTASK-\d+\b/g) || []));
    const reqIds = Array.from(new Set(subject.match(/\bREQ-\d+\b/g) || []));
    const acIds = Array.from(new Set(subject.match(/\bAC-\d+\.\d+\b/g) || []));
    commits.push({ sha, shortSha, date, subject, taskIds, reqIds, acIds });
  }
  return commits;
}

export function buildTraceabilityMatrix(cwd) {
  const curDir = path.join(cwd, '.sop', 'current');
  const profile = readJsonIfExists(path.join(curDir, 'profile.json'));
  const reqText = readTextIfExists(path.join(curDir, '01-req.md'));
  const archText = readTextIfExists(path.join(curDir, '02-arch.md'));
  const designText = readTextIfExists(path.join(curDir, '03-design.md'));
  const verifyReport = readJsonIfExists(path.join(curDir, '05-verify-report.json'));

  const { reqs, acs } = parseRequirementsDoc(reqText);
  const { adrs } = parseArchDoc(archText);
  const { tasks, acMatrix, allowedFiles } = parseDesignDoc(designText);
  const acToTests = scanTestTagRefs(cwd);
  const commits = scanGitCommitLinks(cwd);
  const gitState = getGitState(cwd);

  const reportIsFresh = Boolean(
    verifyReport &&
      verifyReport.passed &&
      verifyReport.git?.head === gitState.head &&
      verifyReport.git?.worktreeFingerprint === gitState.worktreeFingerprint,
  );

  const rows = acs.map((ac) => {
    const linkedAdrs = adrs.filter((a) => a.linkedReqs.includes(ac.reqId)).map((a) => a.id);
    const linkedTasks = tasks.filter((t) => t.linkedReqs.includes(ac.reqId)).map((t) => t.id);
    const designEntry = acMatrix.find((m) => m.acId === ac.id) || null;
    const testRefs = acToTests.get(ac.id) || [];
    const linkedCommits = commits
      .filter(
        (c) =>
          c.acIds.includes(ac.id) ||
          c.reqIds.includes(ac.reqId) ||
          c.taskIds.some((tid) => linkedTasks.includes(tid)),
      )
      .map((c) => c.shortSha);

    const status =
      testRefs.length > 0 && reportIsFresh
        ? 'VERIFIED'
        : testRefs.length > 0
          ? 'TESTED_STALE'
          : designEntry
            ? 'PLANNED_ONLY'
            : 'UNCOVERED';

    return {
      acId: ac.id,
      reqId: ac.reqId,
      description: ac.description,
      adrs: linkedAdrs,
      tasks: linkedTasks,
      plannedLayer: designEntry?.layer || null,
      plannedTarget: designEntry?.target || null,
      testCodeRefs: testRefs,
      commits: linkedCommits,
      status,
    };
  });

  const orphanReqs = reqs
    .filter((r) => !tasks.some((t) => t.linkedReqs.includes(r.id)))
    .map((r) => r.id);
  const unplannedAcs = rows.filter((r) => !r.plannedLayer).map((r) => r.acId);
  const untestedAcs = rows.filter((r) => r.testCodeRefs.length === 0).map((r) => r.acId);

  const totalAcs = rows.length;
  const testedAcs = rows.filter((r) => r.testCodeRefs.length > 0).length;
  const plannedAcs = rows.filter((r) => Boolean(r.plannedLayer)).length;

  return {
    ok: totalAcs > 0 && untestedAcs.length === 0,
    profilePresent: Boolean(profile),
    reportIsFresh,
    summary: {
      reqCount: reqs.length,
      acCount: totalAcs,
      adrCount: adrs.length,
      taskCount: tasks.length,
      acDesignCoveragePct: totalAcs === 0 ? 0 : Math.round((plannedAcs / totalAcs) * 100),
      acTestCodeCoveragePct: totalAcs === 0 ? 0 : Math.round((testedAcs / totalAcs) * 100),
      orphanReqs,
      unplannedAcs,
      untestedAcs,
    },
    allowedFiles,
    reqs,
    adrs,
    tasks,
    rows,
  };
}
