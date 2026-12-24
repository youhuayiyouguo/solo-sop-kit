import fs from 'node:fs';
import path from 'node:path';
import { checkRegressionBaseline } from './archive.mjs';
import { runDiffAudit } from './diff-audit.mjs';
import { buildTraceabilityMatrix } from './tracer.mjs';
import {
  getChangedFilesOnBranch,
  getGitState,
  readJsonIfExists,
  readTextIfExists,
  sha256,
} from './utils.mjs';

const PLACEHOLDER_RE = /<Define |<Primary |<Concrete |<List |<Core |<Why |<How |<Small |TODO:|TBD\b/;

const SCOPE_GUARD_EXEMPT_RE =
  /^(?:\.sop\/|docs\/|AGENTS\.md$|CLAUDE\.md$|GEMINI\.md$|README(?:\.[^/]+)?\.md$|CHANGELOG\.md$|package-lock\.json$|pnpm-lock\.yaml$|yarn\.lock$|\.gitignore$)/i;

function matchesAllowedFile(relPath, allowedFiles) {
  const norm = relPath.replace(/\\/g, '/');
  for (const pattern of allowedFiles) {
    const clean = pattern.replace(/\\/g, '/').replace(/^\.\//, '');
    if (clean === norm) return true;
    if (clean.endsWith('/') && norm.startsWith(clean)) return true;
    if (clean.endsWith('/*') && norm.startsWith(clean.slice(0, -1))) return true;
    if (clean.endsWith('/**') && norm.startsWith(clean.slice(0, -2))) return true;
  }
  return false;
}

function checkSpecDrift(cwd, profile) {
  if (!profile?.sourceFile || !profile?.specSha256) return null;
  const full = path.join(cwd, profile.sourceFile);
  const current = readTextIfExists(full);
  if (current === null) return `Source requirements file missing: ${profile.sourceFile}`;
  const currentHash = sha256(current.trim());
  if (currentHash !== profile.specSha256) {
    return `Spec drift detected! ${profile.sourceFile} changed after profiling. Re-run \`solo-sop profile --from ${profile.sourceFile}\`.`;
  }
  return null;
}

export function checkGate(cwd, stageInput = 'all') {
  const stage = stageInput.toUpperCase();
  const curDir = path.join(cwd, '.sop', 'current');
  const config = readJsonIfExists(path.join(cwd, '.sop', 'config.json')) || {};
  const profile = readJsonIfExists(path.join(curDir, 'profile.json'));
  const git = getGitState(cwd);

  const checks = [];
  const add = (stageId, id, passed, detail) => {
    checks.push({ stage: stageId, id, passed: Boolean(passed), detail });
  };

  const targets =
    stage === 'ALL'
      ? (profile?.requiredStages || ['S1', 'S2', 'S3', 'S4', 'S5', 'S6']).filter((s) => s !== 'S7')
      : [stage];

  const trace = buildTraceabilityMatrix(cwd);
  const mainBranches = config.mainBranches || ['main', 'master'];

  for (const st of targets) {
    if (st === 'S1') {
      add('S1', 'profile_exists', Boolean(profile), profile ? `changeType=${profile.changeType}, risk=${profile.riskLevel}` : 'Missing .sop/current/profile.json (run `solo-sop profile`)');
      const drift = checkSpecDrift(cwd, profile);
      add('S1', 'no_spec_drift', !drift, drift || 'Source spec matches profile SHA-256');

      const reqText = readTextIfExists(path.join(curDir, '01-req.md'));
      add('S1', 'req_doc_exists', Boolean(reqText), reqText ? '.sop/current/01-req.md present' : 'Missing .sop/current/01-req.md');
      add('S1', 'has_req_ids', trace.summary.reqCount > 0, `Found ${trace.summary.reqCount} REQ-xxx items`);
      add('S1', 'has_ac_ids', trace.summary.acCount > 0, `Found ${trace.summary.acCount} AC-xxx.y acceptance criteria`);
      const hasOutOfScope = Boolean(reqText && /out\s+of\s+scope|非目标|本次不做/i.test(reqText));
      add('S1', 'has_out_of_scope', hasOutOfScope, hasOutOfScope ? 'Out-of-Scope boundary documented' : 'Missing Out-of-Scope / 非目标 section in 01-req.md');
      const hasPlaceholder = Boolean(reqText && PLACEHOLDER_RE.test(reqText));
      add('S1', 'no_unfilled_placeholders', !hasPlaceholder, hasPlaceholder ? 'Unfilled template placeholders found in 01-req.md' : 'No unfilled placeholders');
    }

    if (st === 'S2') {
      const required = !profile || profile.requiredStages.includes('S2');
      if (!required) {
        add('S2', 'stage_skipped_by_profile', true, 'S2 skipped cleanly per S0 profile');
        continue;
      }
      const archText = readTextIfExists(path.join(curDir, '02-arch.md'));
      add('S2', 'arch_doc_exists', Boolean(archText), archText ? '.sop/current/02-arch.md present' : 'Missing .sop/current/02-arch.md');
      add('S2', 'has_adr', trace.summary.adrCount > 0, `Found ${trace.summary.adrCount} ADR-xxx decision(s)`);
      const hasRollback = Boolean(archText && /rollback|回滚/i.test(archText));
      add('S2', 'has_rollback_strategy', hasRollback, hasRollback ? 'Rollback strategy documented' : 'Missing Rollback / 回滚 section in 02-arch.md');
      for (const reqSection of profile?.archRequirements || []) {
        const keywords = reqSection.split('_').filter((w) => w.length > 3);
        const found = Boolean(
          archText &&
            (archText.toLowerCase().includes(reqSection.toLowerCase()) ||
              keywords.some((kw) => archText.toLowerCase().includes(kw))),
        );
        add('S2', `domain_arch_${reqSection}`, found, found ? `Domain requirement '${reqSection}' addressed` : `Missing required domain architecture section: ${reqSection}`);
      }
      const hasPlaceholder = Boolean(archText && PLACEHOLDER_RE.test(archText));
      add('S2', 'no_unfilled_placeholders', !hasPlaceholder, hasPlaceholder ? 'Unfilled template placeholders found in 02-arch.md' : 'No unfilled placeholders');
    }

    if (st === 'S3') {
      const required = !profile || profile.requiredStages.includes('S3');
      if (!required) {
        add('S3', 'stage_skipped_by_profile', true, 'S3 skipped cleanly per S0 profile');
        continue;
      }
      const designText = readTextIfExists(path.join(curDir, '03-design.md'));
      add('S3', 'design_doc_exists', Boolean(designText), designText ? '.sop/current/03-design.md present' : 'Missing .sop/current/03-design.md');
      add('S3', 'has_tasks', trace.summary.taskCount > 0, `Found ${trace.summary.taskCount} TASK-xxx slice(s)`);
      add(
        'S3',
        'all_reqs_covered_by_tasks',
        trace.summary.orphanReqs.length === 0 && trace.summary.reqCount > 0,
        trace.summary.orphanReqs.length === 0
          ? '100% of REQ items mapped to TASK slices'
          : `Orphan REQs without TASK: ${trace.summary.orphanReqs.join(', ')}`,
      );
      add(
        'S3',
        'all_acs_mapped_in_v_matrix',
        trace.summary.unplannedAcs.length === 0 && trace.summary.acCount > 0,
        trace.summary.unplannedAcs.length === 0
          ? '100% of AC items mapped in V-Model test matrix'
          : `Unplanned ACs missing from 03-design.md table: ${trace.summary.unplannedAcs.join(', ')}`,
      );
      const hasPlaceholder = Boolean(designText && PLACEHOLDER_RE.test(designText));
      add('S3', 'no_unfilled_placeholders', !hasPlaceholder, hasPlaceholder ? 'Unfilled template placeholders found in 03-design.md' : 'No unfilled placeholders');
    }

    if (st === 'S4') {
      const requiresIsolation =
        git.isGitRepo &&
        profile &&
        profile.riskLevel !== 'low' &&
        profile.changeType !== 'ui_tweak';
      const isolatedOk = !requiresIsolation || !mainBranches.includes(git.branch);
      add(
        'S4',
        'branch_isolation',
        isolatedOk,
        isolatedOk
          ? `Branch '${git.branch || 'non-git'}' satisfies isolation policy`
          : `Working directly on protected branch '${git.branch}' for risk=${profile.riskLevel}; create a feature/fix branch or worktree`,
      );

      if (profile?.mandatoryChecks?.includes('S4:failure_first_red_proof')) {
        const redProof = readJsonIfExists(path.join(cwd, '.sop', 'runs', 'red-proof.json'));
        add(
          'S4',
          'failure_first_red_proof',
          Boolean(redProof?.reproduced),
          redProof?.reproduced
            ? `Red proof recorded (${redProof.id}, exitCode=${redProof.exitCode})`
            : 'Missing failure-first Red proof! Run `solo-sop record-red --cmd "<failing test>"` before fixing a bug.',
        );
      }

      // Scope Guard: enforce that changed code/test files stay within 03-design.md allowedFiles
      if (git.isGitRepo && trace.allowedFiles.length > 0) {
        const changed = getChangedFilesOnBranch(cwd, mainBranches);
        const outOfScope = changed.filter(
          (f) => !SCOPE_GUARD_EXEMPT_RE.test(f) && !matchesAllowedFile(f, trace.allowedFiles),
        );
        add(
          'S4',
          'scope_guard',
          outOfScope.length === 0,
          outOfScope.length === 0
            ? `All changed files within 03-design.md Scope Guard (${trace.allowedFiles.length} allowed pattern(s))`
            : `Out-of-scope file(s) modified outside 03-design.md: ${outOfScope.join(', ')}. Revert accidental edits or update 03-design.md first.`,
        );
      }

      const audit = runDiffAudit(cwd);
      add(
        'S4',
        'anti_cheat_diff_audit',
        audit.passed,
        audit.passed
          ? `Diff audit clean (${audit.mode}, ${audit.scannedFiles} file(s), ${audit.waivers.length} waiver(s))`
          : `Diff audit FAILED (${audit.mode}): ${audit.blockCount} blocking violation(s), ${audit.warnCount} warning(s)`,
      );
    }

    if (st === 'S5') {
      const report = readJsonIfExists(path.join(curDir, '05-verify-report.json'));
      add('S5', 'verify_report_exists', Boolean(report), report ? `Found run ${report.runId}` : 'Missing .sop/current/05-verify-report.json (run `solo-sop verify`)');
      if (report) {
        add('S5', 'verify_report_passed', Boolean(report.passed), report.passed ? 'All verification commands & audits passed' : 'Latest verification run FAILED');
        const headMatches = report.git?.head === git.head;
        const fpMatches = report.git?.worktreeFingerprint === git.worktreeFingerprint;
        add(
          'S5',
          'report_fresh_for_current_code',
          headMatches && fpMatches,
          headMatches && fpMatches
            ? `Fresh evidence bound to HEAD=${git.shortHead} fp=${git.worktreeFingerprint}`
            : `STALE REPORT! Code changed since last verify (report=${report.git?.shortHead}/${report.git?.worktreeFingerprint}, current=${git.shortHead}/${git.worktreeFingerprint}). Re-run \`solo-sop verify\`.`,
        );
        add(
          'S5',
          'ac_test_code_traceability',
          trace.summary.acCount === 0 || trace.summary.untestedAcs.length === 0,
          trace.summary.untestedAcs.length === 0
            ? `AC test code coverage: ${trace.summary.acTestCodeCoveragePct}% (${trace.summary.acCount}/${trace.summary.acCount})`
            : `Untested ACs missing [AC-xxx.y] tag in test files: ${trace.summary.untestedAcs.join(', ')}`,
        );
      }

      const baseline = checkRegressionBaseline(cwd);
      add(
        'S5',
        'regression_baseline_intact',
        baseline.passed,
        baseline.passed
          ? `Historical regression baseline intact (${baseline.intactCount}/${baseline.lockedCount} locked ACs present)`
          : `REGRESSION BASELINE BREACH! Previously locked AC test(s) missing: ${baseline.missingAcs.map((m) => `${m.acId}(${m.iteration})`).join(', ')}`,
      );

      if (profile?.requiredVerificationLevels?.includes('L4')) {
        const uatPath = path.join(curDir, '05-uat-signoff.md');
        const uatText = readTextIfExists(uatPath);
        const signed = Boolean(
          uatText &&
            /STATUS\s*:\s*APPROVED/i.test(uatText) &&
            report?.runId &&
            uatText.includes(report.runId),
        );
        add(
          'S5',
          'l4_fresh_context_uat_signoff',
          signed,
          signed
            ? `L4 Fresh-Context UAT approved for run ${report.runId}`
            : `Missing or stale L4 UAT signoff in .sop/current/05-uat-signoff.md (must include 'STATUS: APPROVED' and runId '${report?.runId || '<runId>'}')`,
        );
      }
    }

    if (st === 'S6') {
      const s5Sub = st === 'S6' && !targets.includes('S5') ? checkGate(cwd, 'S5') : null;
      if (s5Sub) {
        add('S6', 's5_gate_passed', s5Sub.passed, s5Sub.passed ? 'S5 verification gate passed' : 'S5 gate has failing checks');
      }
      add('S6', 'clean_git_worktree', !git.isGitRepo || !git.isDirty, !git.isDirty ? 'Git working tree clean' : `Uncommitted changes present (${git.statusLines.length} file(s))`);

      const relPath = path.join(curDir, '06-release.md');
      const relExists = fs.existsSync(relPath);
      const relRequired = profile?.riskLevel === 'high' || profile?.riskLevel === 'critical';
      if (relRequired) {
        const relText = readTextIfExists(relPath) || '';
        const smokeOk = /SMOKE\s*:\s*PASS/i.test(relText);
        add('S6', 'release_checklist_and_smoke', relExists && smokeOk, relExists && smokeOk ? '06-release.md completed with SMOKE: PASS' : 'High/critical risk requires .sop/current/06-release.md with `SMOKE: PASS`');
      } else {
        add('S6', 'release_checklist_optional', true, relExists ? '06-release.md present' : '06-release.md optional for low/medium risk');
      }
    }
  }

  const failed = checks.filter((c) => !c.passed);
  return {
    ok: failed.length === 0,
    passed: failed.length === 0,
    stage: stageInput,
    passedCount: checks.length - failed.length,
    failedCount: failed.length,
    checks,
  };
}
