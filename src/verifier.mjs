import path from 'node:path';
import { checkRegressionBaseline } from './archive.mjs';
import { runDiffAudit } from './diff-audit.mjs';
import { buildTraceabilityMatrix } from './tracer.mjs';
import {
  getGitState,
  readJsonIfExists,
  runShell,
  writeJson,
} from './utils.mjs';

function tailText(str, maxChars = 1800) {
  if (!str) return '';
  return str.length <= maxChars ? str : `...<truncated>\n${str.slice(-maxChars)}`;
}

export function recordRedProof(cwd, opts = {}) {
  if (!opts.cmd) {
    throw new Error('record-red requires --cmd "<reproduction test command>"');
  }
  const git = getGitState(cwd);
  const exec = runShell(opts.cmd, cwd);
  const reproduced = exec.exitCode !== 0;

  const proof = {
    schemaVersion: '1.0.0',
    id: opts.id || `RED-${Date.now()}`,
    timestamp: new Date().toISOString(),
    gitHead: git.head,
    branch: git.branch,
    command: opts.cmd,
    exitCode: exec.exitCode,
    durationMs: exec.durationMs,
    reproduced,
    stdoutTail: tailText(exec.stdout),
    stderrTail: tailText(exec.stderr),
  };

  if (reproduced) {
    writeJson(path.join(cwd, '.sop', 'runs', 'red-proof.json'), proof);
  }

  return {
    ok: reproduced,
    message: reproduced
      ? `Failure-first Red proof recorded (exitCode=${exec.exitCode}).`
      : 'REJECTED: reproduction test exited 0 (passed). A valid Red proof MUST fail before fixing.',
    proof,
  };
}

export function runVerify(cwd, opts = {}) {
  const config = readJsonIfExists(path.join(cwd, '.sop', 'config.json'));
  if (!config) {
    throw new Error('Missing .sop/config.json. Run `solo-sop init` first.');
  }
  const profile = readJsonIfExists(path.join(cwd, '.sop', 'current', 'profile.json'));
  const git = getGitState(cwd);

  const requestedLevels = opts.levels
    ? opts.levels.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean)
    : (profile?.requiredVerificationLevels || ['L1', 'L2', 'L3']).filter((l) => l !== 'L4');

  const commandResults = [];
  const missingLevelCommands = [];

  for (const level of requestedLevels) {
    if (level === 'L4') continue;
    const cmds = config.verification?.[level] || [];
    if (cmds.length === 0) {
      const isRequiredByProfile = profile?.requiredVerificationLevels?.includes(level);
      if (isRequiredByProfile && opts.strict) {
        missingLevelCommands.push(level);
      }
      continue;
    }

    for (const cmd of cmds) {
      const res = runShell(cmd, cwd);
      commandResults.push({
        level,
        command: cmd,
        exitCode: res.exitCode,
        passed: res.exitCode === 0,
        durationMs: res.durationMs,
        stdoutTail: tailText(res.stdout),
        stderrTail: tailText(res.stderr),
      });
    }
  }

  const diffAudit = runDiffAudit(cwd, {
    base: opts.base,
    staged: opts.staged,
    strict: opts.strict ?? config.diffAudit?.strict ?? true,
  });

  const trace = buildTraceabilityMatrix(cwd);
  const regressionBaseline = checkRegressionBaseline(cwd);

  const commandsPassed = commandResults.every((r) => r.passed) && missingLevelCommands.length === 0;
  const traceRequired = Boolean(profile) && trace.summary.acCount > 0;
  const tracePassed = !traceRequired || trace.summary.untestedAcs.length === 0;
  const passed = commandsPassed && diffAudit.passed && tracePassed && regressionBaseline.passed;

  const timestamp = new Date().toISOString();
  const safeTs = timestamp.replace(/[:.]/g, '-');
  const runId = `${safeTs}-${git.shortHead || 'nogit'}`;

  const report = {
    schemaVersion: '1.1.0',
    runId,
    timestamp,
    passed,
    git: {
      isGitRepo: git.isGitRepo,
      head: git.head,
      shortHead: git.shortHead,
      branch: git.branch,
      isDirty: git.isDirty,
      worktreeFingerprint: git.worktreeFingerprint,
    },
    profileSnapshot: profile
      ? {
          changeType: profile.changeType,
          riskLevel: profile.riskLevel,
          specSha256: profile.specSha256,
          requiredVerificationLevels: profile.requiredVerificationLevels,
        }
      : null,
    levelsExecuted: requestedLevels,
    missingLevelCommands,
    commandResults,
    diffAudit: {
      mode: diffAudit.mode,
      passed: diffAudit.passed,
      blockCount: diffAudit.blockCount,
      warnCount: diffAudit.warnCount,
      findings: diffAudit.findings,
      waivers: diffAudit.waivers,
    },
    traceability: {
      required: traceRequired,
      passed: tracePassed,
      summary: trace.summary,
    },
    regressionBaseline,
  };

  const historyPath = path.join(cwd, '.sop', 'runs', `${runId}.json`);
  const latestPath = path.join(cwd, '.sop', 'current', '05-verify-report.json');
  writeJson(historyPath, report);
  writeJson(latestPath, report);

  return {
    ok: passed,
    report,
    historyPath: path.relative(cwd, historyPath),
    latestPath: path.relative(cwd, latestPath),
  };
}
