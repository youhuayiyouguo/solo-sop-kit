import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { runGit } from '../src/utils.mjs';

const CLI_BIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../bin/solo-sop.mjs');

function runCli(args, cwd) {
  const res = spawnSync(process.execPath, [CLI_BIN, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 30_000,
  });
  let json = null;
  if (args.includes('--json') && res.stdout.trim()) {
    json = JSON.parse(res.stdout);
  }
  return {
    exitCode: res.status ?? 1,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    json,
  };
}

describe('End-to-End Real Git Repo SDLC Lifecycle (S0 -> S7)', () => {
  it('[AC-004.1] enforces full S0-S7 workflow, spec drift, red-proof, anti-cheat, stale report invalidation, and S7 root-cause triage', () => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'solo-sop-e2e-'));
    try {
      // 0. Create realistic mini Node project in a real git repo
      assert.equal(runGit(['init', '-b', 'main'], repo).ok, true);
      assert.equal(runGit(['config', 'user.email', 'dev@solo.local'], repo).ok, true);
      assert.equal(runGit(['config', 'user.name', 'Solo Dev'], repo).ok, true);

      fs.mkdirSync(path.join(repo, 'docs'), { recursive: true });
      fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
      fs.mkdirSync(path.join(repo, 'tests'), { recursive: true });

      fs.writeFileSync(
        path.join(repo, 'package.json'),
        JSON.stringify(
          {
            name: 'mini-checkout',
            type: 'module',
            scripts: {
              lint: 'node --check src/checkout.mjs',
              test: 'node --test tests/checkout.test.mjs',
              smoke: 'node -e "import(\'./src/checkout.mjs\').then(m => { if (!m.charge) process.exit(1); })"',
            },
          },
          null,
          2,
        ),
      );
      fs.writeFileSync(
        path.join(repo, 'src', 'checkout.mjs'),
        'export function charge(amount) { return { ok: false, amount }; }\n',
      );
      fs.writeFileSync(
        path.join(repo, 'docs', 'prd.md'),
        [
          '# 需求文档：会员支付与账单记录',
          '- 实现用户登录鉴权后的订单支付扣款接口（支持幂等防重）',
          '- 新增数据库表结构 payment_records 及迁移脚本',
          '- 前端支付页面展示扣款结果提示',
        ].join('\n') + '\n',
      );
      assert.equal(runGit(['add', '.'], repo).ok, true);
      assert.equal(runGit(['commit', '-m', 'chore: initial project skeleton'], repo).ok, true);

      // 1. solo-sop init --hooks
      const initRes = runCli(['init', '--hooks', '--json'], repo);
      assert.equal(initRes.exitCode, 0);
      assert.equal(initRes.json.stack, 'node');
      assert.ok(fs.existsSync(path.join(repo, '.sop', 'config.json')));
      assert.ok(fs.existsSync(path.join(repo, 'AGENTS.md')));
      assert.ok(fs.existsSync(path.join(repo, '.git', 'hooks', 'pre-push')));

      // 2. S0 Profile from Chinese PRD
      const profRes = runCli(['profile', '--from', 'docs/prd.md', '--json'], repo);
      assert.equal(profRes.exitCode, 0);
      assert.equal(profRes.json.profile.riskLevel, 'critical');
      assert.ok(profRes.json.profile.requiredStages.includes('S2'));
      assert.ok(profRes.json.profile.requiredVerificationLevels.includes('L4'));

      // 3. S1 Gate MUST FAIL while placeholders remain
      const s1Fail = runCli(['gate', '--stage', 'S1', '--json'], repo);
      assert.equal(s1Fail.exitCode, 1);
      assert.equal(s1Fail.json.passed, false);

      // Fill concrete S1 requirements
      fs.writeFileSync(
        path.join(repo, '.sop', 'current', '01-req.md'),
        [
          '# S1: Requirements',
          '### REQ-001: Idempotent Authenticated Checkout',
          '- **AC-001.1**: Valid authenticated user charge succeeds and records ledger entry',
          '- **AC-001.2**: Duplicate idempotencyKey returns cached receipt without double charging',
          '## Out of Scope',
          '- Refunds and multi-currency FX conversion',
        ].join('\n') + '\n',
      );
      const s1Pass = runCli(['gate', '--stage', 'S1', '--json'], repo);
      assert.equal(s1Pass.exitCode, 0);

      // Spec Drift Check: modify docs/prd.md without re-profiling -> S1 MUST FAIL
      fs.appendFileSync(path.join(repo, 'docs', 'prd.md'), '- 新增退款审批流\n');
      const s1Drift = runCli(['gate', '--stage', 'S1', '--json'], repo);
      assert.equal(s1Drift.exitCode, 1);
      assert.ok(s1Drift.json.checks.some((c) => c.id === 'no_spec_drift' && !c.passed));

      // Re-profile cleanly (without overwriting filled 01-req.md)
      const reprof = runCli(['profile', '--from', 'docs/prd.md', '--json'], repo);
      assert.equal(reprof.exitCode, 0);
      assert.equal(runCli(['gate', '--stage', 'S1', '--json'], repo).exitCode, 0);

      // 4. S2 & S3 Gates: write concrete 02-arch.md & 03-design.md
      fs.writeFileSync(
        path.join(repo, '.sop', 'current', '02-arch.md'),
        [
          '# S2: System Architecture',
          '### ADR-001: Idempotent Payment Ledger Contract [REQ-001]',
          '- Security & permission model: require authenticated userId before charge',
          '- Idempotency and audit trail: unique index on idempotencyKey in payment_records schema',
          '- Migration and rollback plan: additive table creation, drop table on rollback',
          '## Rollback Strategy',
          '- Revert commit and run down migration',
        ].join('\n') + '\n',
      );
      assert.equal(runCli(['gate', '--stage', 'S2', '--json'], repo).exitCode, 0);

      fs.writeFileSync(
        path.join(repo, '.sop', 'current', '03-design.md'),
        [
          '# S3: Detailed Design',
          '## Task Slices',
          '- **TASK-001** [REQ-001] [ADR-001]: Implement charge with idempotency store',
          '  - Files: `src/checkout.mjs`, `tests/checkout.test.mjs`',
          '## V-Model AC Matrix',
          '| AC ID | Layer | Target | Check |',
          '| :--- | :--- | :--- | :--- |',
          '| AC-001.1 | L2 | `tests/checkout.test.mjs` | auth & charge |',
          '| AC-001.2 | L2 | `tests/checkout.test.mjs` | idempotency replay |',
        ].join('\n') + '\n',
      );
      assert.equal(runCli(['gate', '--stage', 'S3', '--json'], repo).exitCode, 0);

      // 5. S4 Branch isolation gate MUST FAIL on main, then PASS on feat branch
      const s4Main = runCli(['gate', '--stage', 'S4', '--json'], repo);
      assert.equal(s4Main.exitCode, 1);
      assert.ok(s4Main.json.checks.some((c) => c.id === 'branch_isolation' && !c.passed));

      assert.equal(runGit(['checkout', '-b', 'feat/idempotent-checkout'], repo).ok, true);

      // 6. Failure-First Red Proof:
      // Write real failing tests tagged with [AC-001.1] & [AC-001.2]
      fs.writeFileSync(
        path.join(repo, 'tests', 'checkout.test.mjs'),
        [
          'import assert from "node:assert/strict";',
          'import { test } from "node:test";',
          'import { charge, resetLedger } from "../src/checkout.mjs";',
          '',
          'test("[AC-001.1] authenticated charge succeeds", () => {',
          '  resetLedger();',
          '  const res = charge({ userId: "u1", amount: 99, idempotencyKey: "k1" });',
          '  assert.equal(res.ok, true);',
          '  assert.equal(res.chargeCount, 1);',
          '});',
          '',
          'test("[AC-001.2] duplicate idempotencyKey does not double charge", () => {',
          '  resetLedger();',
          '  const first = charge({ userId: "u1", amount: 99, idempotencyKey: "k2" });',
          '  const second = charge({ userId: "u1", amount: 99, idempotencyKey: "k2" });',
          '  assert.equal(first.receiptId, second.receiptId);',
          '  assert.equal(second.chargeCount, 1);',
          '});',
        ].join('\n') + '\n',
      );

      // record-red MUST SUCCEED because the test genuinely fails before implementation
      const redOk = runCli(['record-red', '--cmd', 'node --test tests/checkout.test.mjs', '--id', 'RED-001', '--json'], repo);
      assert.equal(redOk.exitCode, 0);
      assert.equal(redOk.json.proof.reproduced, true);

      // Implement actual feature cleanly
      fs.writeFileSync(
        path.join(repo, 'src', 'checkout.mjs'),
        [
          'const receipts = new Map();',
          'let totalCharges = 0;',
          'export function resetLedger() { receipts.clear(); totalCharges = 0; }',
          'export function charge({ userId, amount, idempotencyKey }) {',
          '  if (!userId) throw new Error("UNAUTHORIZED");',
          '  if (receipts.has(idempotencyKey)) return receipts.get(idempotencyKey);',
          '  totalCharges += 1;',
          '  const receipt = { ok: true, receiptId: `rcpt_${totalCharges}`, amount, chargeCount: totalCharges };',
          '  receipts.set(idempotencyKey, receipt);',
          '  return receipt;',
          '}',
        ].join('\n') + '\n',
      );

      // Now record-red MUST REJECT because the test passes (exitCode 0)!
      const redReject = runCli(['record-red', '--cmd', 'node --test tests/checkout.test.mjs', '--json'], repo);
      assert.equal(redReject.exitCode, 1);
      assert.equal(redReject.json.ok, false);

      // 7. Adversarial AI cheat test: add test.skip -> solo-sop verify MUST BLOCK!
      fs.appendFileSync(path.join(repo, 'tests', 'checkout.test.mjs'), '\ntest.skip("lazy skip", () => {});\n');
      const verifyCheat = runCli(['verify', '--strict', '--json'], repo);
      assert.equal(verifyCheat.exitCode, 1);
      assert.equal(verifyCheat.json.report.diffAudit.passed, false);

      // Remove cheat first
      const cleanTest = fs
        .readFileSync(path.join(repo, 'tests', 'checkout.test.mjs'), 'utf8')
        .replace('\ntest.skip("lazy skip", () => {});\n', '');
      fs.writeFileSync(path.join(repo, 'tests', 'checkout.test.mjs'), cleanTest);

      // 7b. S4 Scope Guard test: editing an unplanned file outside 03-design.md MUST FAIL S4!
      fs.writeFileSync(path.join(repo, 'src', 'unrelated.mjs'), 'export const hijack = true;\n');
      const s4OutOfScope = runCli(['gate', '--stage', 'S4', '--json'], repo);
      assert.equal(s4OutOfScope.exitCode, 1);
      assert.ok(s4OutOfScope.json.checks.some((c) => c.id === 'scope_guard' && !c.passed && c.detail.includes('src/unrelated.mjs')));
      fs.unlinkSync(path.join(repo, 'src', 'unrelated.mjs'));
      assert.equal(runCli(['gate', '--stage', 'S4', '--json'], repo).exitCode, 0);

      // Commit cleanly with traceable IDs
      assert.equal(runGit(['add', '.'], repo).ok, true);
      assert.equal(runGit(['commit', '-m', 'feat(TASK-001): implement idempotent checkout [REQ-001]'], repo).ok, true);

      // 8. Run real S5 verification -> PASS
      const verifyPass = runCli(['verify', '--strict', '--json'], repo);
      assert.equal(verifyPass.exitCode, 0);
      assert.equal(verifyPass.json.report.passed, true);
      assert.equal(verifyPass.json.report.traceability.summary.acTestCodeCoveragePct, 100);
      const runId = verifyPass.json.report.runId;

      // Write L4 Fresh-Context UAT signoff matching runId
      fs.writeFileSync(
        path.join(repo, '.sop', 'current', '05-uat-signoff.md'),
        `# L4 Fresh-Context UAT Signoff\nSTATUS: APPROVED\nRun ID: ${runId}\n`,
      );
      assert.equal(runCli(['gate', '--stage', 'S5', '--json'], repo).exitCode, 0);

      // 9. Stale Report Invalidation Test: touch 1 char in src/checkout.mjs -> S5 MUST FAIL immediately!
      fs.appendFileSync(path.join(repo, 'src', 'checkout.mjs'), '// tiny tweak after verify\n');
      const s5Stale = runCli(['gate', '--stage', 'S5', '--json'], repo);
      assert.equal(s5Stale.exitCode, 1);
      assert.ok(s5Stale.json.checks.some((c) => c.id === 'report_fresh_for_current_code' && !c.passed));

      // Revert that post-verify edit -> S5 returns to PASS
      assert.equal(runGit(['checkout', '--', 'src/checkout.mjs'], repo).ok, true);
      assert.equal(runCli(['gate', '--stage', 'S5', '--json'], repo).exitCode, 0);

      // 10. S6 Release Gate (requires 06-release.md with SMOKE: PASS for critical risk)
      assert.equal(runCli(['gate', '--stage', 'S6', '--json'], repo).exitCode, 1);
      fs.writeFileSync(
        path.join(repo, '.sop', 'current', '06-release.md'),
        '# S6 Release Checklist\n- Migration verified\n- SMOKE: PASS\n',
      );
      assert.equal(runCli(['gate', '--stage', 'S6', '--json'], repo).exitCode, 0);

      // 11. Archive iteration + lock regression baseline + verify future regression deletion is BLOCKED
      const archRes = runCli(['archive', '--slug', 'idempotent-checkout', '--json'], repo);
      assert.equal(archRes.exitCode, 0);
      assert.equal(archRes.json.baselineLockedCount, 2);
      assert.equal(archRes.json.clearedCurrent, true);
      assert.equal(fs.readdirSync(path.join(repo, '.sop', 'current')).length, 0);
      assert.ok(fs.existsSync(path.join(repo, archRes.json.archivePath, 'archive-manifest.json')));

      // Regression baseline breach test: delete [AC-001.2] from tests -> baseline check & verify MUST FAIL!
      const origCheckoutTest = fs.readFileSync(path.join(repo, 'tests', 'checkout.test.mjs'), 'utf8');
      fs.writeFileSync(
        path.join(repo, 'tests', 'checkout.test.mjs'),
        origCheckoutTest.replace('[AC-001.2]', '[REMOVED]'),
      );
      const baseFail = runCli(['baseline', 'check', '--json'], repo);
      assert.equal(baseFail.exitCode, 1);
      assert.equal(baseFail.json.missingAcs[0].acId, 'AC-001.2');
      const verifyBreach = runCli(['verify', '--json'], repo);
      assert.equal(verifyBreach.exitCode, 1);
      assert.equal(verifyBreach.json.report.regressionBaseline.passed, false);
      // Restore test file and remove temp verify report from .sop/current/ so current stays archived
      fs.writeFileSync(path.join(repo, 'tests', 'checkout.test.mjs'), origCheckoutTest);
      fs.unlinkSync(path.join(repo, '.sop', 'current', '05-verify-report.json'));
      assert.equal(runCli(['baseline', 'check', '--json'], repo).exitCode, 0);

      // 12. S7 Cross-History Forensic Triage (works EVEN AFTER .sop/current/ is archived and empty!):
      // 12a. Known domain bug (concurrency was already in PRD via "幂等") -> diagnoses S5-L2/L3 test escape
      const triageKnown = runCli(
        [
          'triage',
          '--ac',
          'AC-001.2',
          '--symptom',
          '高并发竞态请求绕过幂等检查导致重复扣款',
          '--json',
        ],
        repo,
      );
      assert.equal(triageKnown.exitCode, 0);
      assert.ok(triageKnown.json.matchedIterations[0].startsWith('archive/'));
      assert.deepEqual(triageKnown.json.lineage.reqs, ['REQ-001']);
      assert.deepEqual(triageKnown.json.lineage.adrs, ['ADR-001']);
      assert.deepEqual(triageKnown.json.lineage.tasks, ['TASK-001']);
      assert.equal(triageKnown.json.lineage.commitSnapshots.length, 1);
      assert.equal(triageKnown.json.lineage.commitSnapshots[0].verifiedAtCommit, true);
      assert.equal(triageKnown.json.diagnosis.primaryEscapedStage, 'S5-L2/L3');

      // 12b. Unprofiled domain bug (data_privacy was NOT mentioned in docs/prd.md) -> diagnoses S0 escape & S2 injection + writes incident
      const triageUnprofiled = runCli(
        [
          'triage',
          '--ac',
          'AC-001.1',
          '--symptom',
          '支付审计日志未做隐私脱敏，明文打印了敏感密码凭证',
          '--create-incident',
          '--json',
        ],
        repo,
      );
      assert.equal(triageUnprofiled.exitCode, 0);
      assert.ok(triageUnprofiled.json.matchedIterations[0].startsWith('archive/'));
      assert.equal(triageUnprofiled.json.diagnosis.primaryEscapedStage, 'S0');
      assert.equal(triageUnprofiled.json.diagnosis.primaryInjectedStage, 'S2');
      assert.ok(fs.existsSync(path.join(repo, triageUnprofiled.json.incidentFile)));

      // 13. SOP Self-Retrospective (`solo-sop retro`):
      // Verify telemetry events were logged without breaking S5 fingerprints, and retro pinpoints S0 escape + blocked cheat!
      assert.ok(fs.existsSync(path.join(repo, '.sop', 'metrics', 'events.jsonl')));
      const retroRes = runCli(['retro', '--days', '30', '--json'], repo);
      assert.equal(retroRes.exitCode, 0);
      assert.ok(retroRes.json.summary.totalEvents >= 10);
      assert.equal(retroRes.json.summary.archivedIterations, 1);
      assert.equal(retroRes.json.summary.incidentCount, 1);
      assert.ok(retroRes.json.summary.totalCheatsBlocked >= 1);
      assert.equal(retroRes.json.defectEscapeHotspots[0].stage, 'S0');
      assert.ok(
        retroRes.json.recommendations.some((r) => r.category === 'defect_escape' && r.targetFile.includes('profile-rules.mjs')),
      );
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });
});
