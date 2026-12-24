import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { analyzeRequirements, runDiffAudit } from '../src/index.mjs';
import { runGit } from '../src/utils.mjs';

function makeTempGitRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'solo-sop-audit-'));
  assert.equal(runGit(['init', '-b', 'main'], dir).ok, true);
  assert.equal(runGit(['config', 'user.email', 'test@solosop.dev'], dir).ok, true);
  assert.equal(runGit(['config', 'user.name', 'SoloSOP Test'], dir).ok, true);
  return dir;
}

describe('S0 Requirement Profiler (Adaptive SDLC)', () => {
  it('[AC-001.1] escalates payment + database migration + UI Chinese PRD to critical with S2, L3, and L4', () => {
    const prd = `
# 新功能需求：订阅支付与账单系统
- 新增 Stripe 支付与扣款接口，支持用户登录鉴权后订阅会员
- 新增数据库表结构 subscriptions 与数据迁移脚本
- 前端页面展示订阅状态表单和按钮交互
`;
    const profile = analyzeRequirements(prd);
    assert.equal(profile.changeType, 'new_feature');
    assert.equal(profile.riskLevel, 'critical');
    assert.equal(profile.requiresHumanApprovalAtS2, true);
    const domainIds = profile.domains.map((d) => d.id);
    assert.ok(domainIds.includes('auth_or_payment'));
    assert.ok(domainIds.includes('db_schema'));
    assert.ok(domainIds.includes('ui'));
    assert.ok(profile.requiredStages.includes('S2'));
    assert.ok(profile.requiredVerificationLevels.includes('L3'));
    assert.ok(profile.requiredVerificationLevels.includes('L4'));
    assert.ok(profile.mandatoryChecks.includes('L2:idempotency_and_replay_tests'));
    assert.ok(profile.mandatoryChecks.includes('L2:migration_up_and_rollback_tests'));
  });

  it('[AC-001.2] prunes S2 and S3 for a low-risk copy/UI tweak while keeping L1+L3 verification', () => {
    const req = '微调样式：调整首页文案错别字和按钮间距调整';
    const profile = analyzeRequirements(req);
    assert.equal(profile.changeType, 'ui_tweak');
    assert.equal(profile.riskLevel, 'medium');
    // Explicitly test pure low-risk copy tweak without UI keywords
    const pureTypo = analyzeRequirements('修正首页改文案和错别字');
    assert.equal(pureTypo.changeType, 'ui_tweak');
    assert.equal(pureTypo.riskLevel, 'low');
    assert.deepEqual(pureTypo.requiredStages, ['S1', 'S4', 'S5', 'S6']);
    assert.equal(pureTypo.requiredStages.includes('S2'), false);
  });

  it('[AC-001.3] enforces failure-first red proof and S7 closure on bugfix requirements and prevents risk downgrade', () => {
    const req = '修复 bug：导出 CSV 时空数组导致崩溃异常';
    const profile = analyzeRequirements(req, { riskLevel: 'low' });
    assert.equal(profile.changeType, 'bugfix');
    assert.ok(profile.mandatoryChecks.includes('S4:failure_first_red_proof'));
    assert.ok(profile.requiredStages.includes('S7'));

    // High-risk auth bug cannot be silently downgraded to low via override
    const authBug = analyzeRequirements('修复登录鉴权 token 越权漏洞', { riskLevel: 'low' });
    assert.equal(authBug.riskLevel, 'high');
    assert.ok(authBug.requiredStages.includes('S2'));
  });

  it('[AC-001.4] strips Out-of-Scope sections and inline negations so excluded keywords do not inflate risk', () => {
    const req = `
# 首页文案修复
- 修正首页改文案和错别字，本次不做支付功能，也不涉及数据库表结构变更

## 非目标 (Out of Scope)
- 登录鉴权、Stripe 扣款与数据迁移脚本
- 第三方 Webhook 回调
`;
    const profile = analyzeRequirements(req);
    assert.equal(profile.changeType, 'ui_tweak');
    assert.equal(profile.riskLevel, 'low');
    assert.equal(profile.domains.length, 0);
    assert.deepEqual(profile.requiredStages, ['S1', 'S4', 'S5', 'S6']);
    assert.ok(profile.ignoredNegations.length >= 3);
  });

  it('[AC-001.5] supports two-stage hybrid escalation via extraDomains without weakening rule baseline', () => {
    const req = '新增本地余额写入，避免多请求同时扣成负数';
    const profile = analyzeRequirements(req, { extraDomains: ['concurrency_or_perf'] });
    const conc = profile.domains.find((d) => d.id === 'concurrency_or_perf');
    assert.ok(conc);
    assert.equal(conc.source, 'ai_semantic');
    assert.ok(profile.requiredStages.includes('S2'));
    assert.ok(profile.mandatoryChecks.includes('L2:concurrency_and_race_condition_tests'));
  });
});

describe('S5 Anti-AI-Cheating Diff Audit', () => {
  it('[AC-002.1] blocks .skip, trivial assertions, @ts-ignore, empty catch, net assertion deletion, and secrets', () => {
    const dir = makeTempGitRepo();
    try {
      fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'src', 'app.js'), 'export function add(a, b) { return a + b; }\n');
      fs.writeFileSync(
        path.join(dir, 'tests', 'app.test.js'),
        'import assert from "node:assert";\nassert.equal(1 + 1, 2);\nassert.equal(2 + 2, 4);\n',
      );
      assert.equal(runGit(['add', '.'], dir).ok, true);
      assert.equal(runGit(['commit', '-m', 'init'], dir).ok, true);

      // Inject classic AI cheating shortcuts
      fs.writeFileSync(
        path.join(dir, 'src', 'app.js'),
        [
          '// @ts-ignore',
          'export function add(a, b) {',
          '  try { return a + b; } catch (e) {}',
          '}',
          'const leak = "ghp_1234567890abcdefghijklmnopqrstuvwxyz";',
        ].join('\n') + '\n',
      );
      fs.writeFileSync(
        path.join(dir, 'tests', 'app.test.js'),
        [
          'import assert from "node:assert";',
          'test.skip("broken test", () => {',
          '  expect(true).toBe(true);',
          '});',
        ].join('\n') + '\n',
      );

      const res = runDiffAudit(dir);
      assert.equal(res.passed, false);
      const ruleIds = new Set(res.findings.map((f) => f.ruleId));
      assert.ok(ruleIds.has('test_skip_or_only'), 'must catch test.skip');
      assert.ok(ruleIds.has('fake_trivial_assertion'), 'must catch expect(true).toBe(true)');
      assert.ok(ruleIds.has('lint_or_type_suppression'), 'must catch @ts-ignore');
      assert.ok(ruleIds.has('empty_catch_swallow'), 'must catch empty catch {}');
      assert.ok(ruleIds.has('hardcoded_secret'), 'must catch hardcoded GitHub token');
      assert.ok(ruleIds.has('assertion_net_deletion'), 'must catch net deletion of assertions');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('[AC-002.2] allows explicitly documented sop-waiver and logs it transparently', () => {
    const dir = makeTempGitRepo();
    try {
      fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'src', 'compat.js'), 'export const x = 1;\n');
      assert.equal(runGit(['add', '.'], dir).ok, true);
      assert.equal(runGit(['commit', '-m', 'init'], dir).ok, true);

      fs.writeFileSync(
        path.join(dir, 'src', 'compat.js'),
        [
          '// sop-waiver: legacy browser cleanup throws benign error on unload',
          'export function cleanup(fn) { try { fn(); } catch (e) {} }',
        ].join('\n') + '\n',
      );

      const res = runDiffAudit(dir);
      assert.equal(res.passed, true);
      assert.equal(res.blockCount, 0);
      assert.equal(res.waivers.length, 1);
      assert.equal(res.waivers[0].ruleId, 'empty_catch_swallow');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('[AC-002.3] catches cheating code ALREADY COMMITTED on a feature branch via auto merge-base diff', () => {
    const dir = makeTempGitRepo();
    try {
      fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'tests', 'base.test.js'), 'import assert from "node:assert";\nassert.equal(1, 1);\n');
      assert.equal(runGit(['add', '.'], dir).ok, true);
      assert.equal(runGit(['commit', '-m', 'main baseline'], dir).ok, true);

      // Branch off main, commit a cheat, leaving working tree 100% clean!
      assert.equal(runGit(['checkout', '-b', 'feat/sneaky'], dir).ok, true);
      fs.writeFileSync(
        path.join(dir, 'tests', 'sneaky.test.js'),
        [
          'import { vi } from "vitest";',
          'vi.mock("../src/checkout.mjs");',
          'test.skip("[AC-009.1] sneaky skipped test", () => {});',
          'test("[AC-009.2] empty shell test without assertions", () => { const a = 1 + 1; });',
        ].join('\n') + '\n',
      );
      assert.equal(runGit(['add', '.'], dir).ok, true);
      assert.equal(runGit(['commit', '-m', 'feat: commit cheat before verify'], dir).ok, true);

      // Even with a completely clean worktree and NO --base flag, branch merge-base catches ALL 3!
      const res = runDiffAudit(dir);
      assert.equal(res.passed, false);
      assert.ok(res.mode.startsWith('branch-since:main@'));
      const ruleIds = new Set(res.findings.map((f) => f.ruleId));
      assert.ok(ruleIds.has('test_skip_or_only'), 'must catch committed test.skip');
      assert.ok(ruleIds.has('self_mock_under_test'), 'must catch mocking local src module');
      assert.ok(ruleIds.has('empty_ac_test'), 'must catch 0-assertion AC test shell');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
