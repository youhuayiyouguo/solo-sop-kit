/**
 * Deterministic S0 Requirement Risk Profiling & Adaptive SDLC Rules.
 *
 * AI extracts or supplies requirements text; this rule engine deterministically
 * classifies risk domains, required SDLC stages (S1-S7), and mandatory
 * verification layers (L1-L4) so AI cannot silently downgrade quality gates.
 */

export const STAGE_CATALOG = {
  S1: {
    id: 'S1',
    name: 'Requirements & Acceptance Contract',
    zhName: '需求分析与验收契约',
    artifact: '.sop/current/01-req.md',
    vModelPair: 'S5-L4 (UAT)',
  },
  S2: {
    id: 'S2',
    name: 'System Architecture & Contracts',
    zhName: '架构与接口契约设计',
    artifact: '.sop/current/02-arch.md',
    vModelPair: 'S5-L3 (System/E2E)',
  },
  S3: {
    id: 'S3',
    name: 'Detailed Design & Task Slicing',
    zhName: '详细设计与任务切片',
    artifact: '.sop/current/03-design.md',
    vModelPair: 'S5-L2 (Integration/Contract)',
  },
  S4: {
    id: 'S4',
    name: 'Isolated Implementation & TDD',
    zhName: '隔离编码与 TDD 实现',
    artifact: 'git branch/commits + unit tests',
    vModelPair: 'S5-L1 (Static + Unit)',
  },
  S5: {
    id: 'S5',
    name: '4-Layer Verification & Anti-Cheat Gate',
    zhName: '四层测试验证与反作弊门禁',
    artifact: '.sop/current/05-verify-report.json',
    vModelPair: 'All S1-S4 Layers',
  },
  S6: {
    id: 'S6',
    name: 'Release Gate & Environment Smoke',
    zhName: '发布门禁与环境烟测',
    artifact: '.sop/current/06-release.md',
    vModelPair: 'Prod/Staging Smoke',
  },
  S7: {
    id: 'S7',
    name: 'Ops Triage & Root-Cause Closure',
    zhName: '运维溯源与回归固化',
    artifact: '.sop/incidents/INC-*.md',
    vModelPair: 'Regression Baseline Lock',
  },
};

export const DOMAIN_RULES = [
  {
    id: 'auth_or_payment',
    label: 'Auth / Permissions / Payment / Funds',
    zhLabel: '鉴权/权限/支付/资金',
    riskWeight: 3,
    requiresS2: true,
    requiresHumanApprovalAtS2: true,
    mandatoryChecks: [
      'L2:auth_negative_tests',
      'L2:idempotency_and_replay_tests',
      'L4:fresh_context_uat',
    ],
    archRequirements: ['security_and_permission_model', 'idempotency_and_audit_trail'],
    patterns: [
      /\b(auth|oauth|jwt|rbac|acl|login|session|token|permission|role|payment|stripe|billing|checkout|refund|wallet|ledger|withdraw|deposit|subscription)\b/i,
      /(登录|鉴权|权限|角色|越权|支付|付款|扣款|退款|充值|钱包|账单|订阅|提现|资金|订单金额)/,
    ],
  },
  {
    id: 'db_schema',
    label: 'Database Schema & Data Migration',
    zhLabel: '数据库表结构与迁移',
    riskWeight: 2,
    requiresS2: true,
    requiresHumanApprovalAtS2: false,
    mandatoryChecks: [
      'L2:migration_up_and_rollback_tests',
      'L2:existing_data_compatibility_tests',
    ],
    archRequirements: ['schema_definition', 'migration_and_rollback_plan'],
    patterns: [
      /\b(schema|migration|migrate|sql|postgres|mysql|sqlite|prisma|drizzle|alembic|table|column|index|foreign\s+key|database)\b/i,
      /(数据库|建表|表结构|字段变更|数据迁移|索引|回滚脚本|存量数据|持久化存储)/,
    ],
  },
  {
    id: 'ui',
    label: 'User Interface & Interactive Flow',
    zhLabel: '前端界面与交互流程',
    riskWeight: 1,
    requiresS2: false,
    requiresHumanApprovalAtS2: false,
    mandatoryChecks: [
      'L3:e2e_critical_user_flow',
      'L3:zero_console_and_page_errors',
    ],
    archRequirements: [],
    patterns: [
      /\b(ui|ux|frontend|page|screen|modal|form|button|dashboard|react|vue|next\.?js|flutter|android|ios|css|responsive|playwright)\b/i,
      /(页面|界面|前端|按钮|表单|弹窗|交互|看板|移动端|渲染|样式|跳转|组件)/,
    ],
  },
  {
    id: 'external_api',
    label: 'External API / Webhook / Third-Party Integration',
    zhLabel: '第三方接口/Webhook集成',
    riskWeight: 2,
    requiresS2: true,
    requiresHumanApprovalAtS2: false,
    mandatoryChecks: [
      'L2:timeout_retry_degradation_tests',
      'L3:sandbox_or_contract_smoke',
    ],
    archRequirements: ['api_contract_and_error_handling', 'timeout_and_fallback_strategy'],
    patterns: [
      /\b(webhook|third[- ]?party|external\s+api|sdk|mcp|rest\s+api|graphql|grpc|callback|smtp|s3|cloudflare|openai|llm\s+api)\b/i,
      /(第三方|外部接口|回调|Webhook|大模型接口|网关|对接|拉取外部|远程服务|超时重试|降级)/,
    ],
  },
  {
    id: 'concurrency_or_perf',
    label: 'Concurrency / Queue / Scheduler / Performance',
    zhLabel: '并发/队列/定时任务/性能',
    riskWeight: 2,
    requiresS2: true,
    requiresHumanApprovalAtS2: false,
    mandatoryChecks: [
      'L2:concurrency_and_race_condition_tests',
      'L3:latency_or_throughput_baseline',
    ],
    archRequirements: ['concurrency_and_locking_strategy'],
    patterns: [
      /\b(concurren|race\s+condition|mutex|lock|queue|worker|cron|scheduler|rate\s+limit|cache|redis|throughput|latency|p99|batch)\b/i,
      /(并发|竞态|锁|幂等|队列|异步任务|定时任务|限流|缓存|高吞吐|性能|压测|批量处理)/,
    ],
  },
  {
    id: 'data_privacy',
    label: 'PII / Secrets / Encryption / Compliance',
    zhLabel: '隐私数据/加密/合规安全',
    riskWeight: 2,
    requiresS2: true,
    requiresHumanApprovalAtS2: false,
    mandatoryChecks: [
      'L1:secret_and_pii_leak_scan',
      'L2:sanitization_and_redaction_tests',
    ],
    archRequirements: ['pii_redaction_and_encryption'],
    patterns: [
      /\b(pii|gdpr|encrypt|decrypt|kms|secret|credential|password|pii|masking|redact|audit\s+log|compliance)\b/i,
      /(隐私|脱敏|加密|解密|密码|密钥|凭证|合规|审计日志|敏感信息)/,
    ],
  },
  {
    id: 'cli_or_sdk',
    label: 'CLI Tool / Library / Public Contract',
    zhLabel: 'CLI工具/SDK/公开契约',
    riskWeight: 1,
    requiresS2: false,
    requiresHumanApprovalAtS2: false,
    mandatoryChecks: [
      'L2:cli_subprocess_blackbox_tests',
      'L2:exit_code_and_json_contract_tests',
    ],
    archRequirements: [],
    patterns: [
      /\b(cli|command[- ]?line|npx|npm\s+package|sdk|library|public\s+api|plugin|skill|subcommand|exit\s+code)\b/i,
      /(命令行|脚本工具|CLI|插件|包发布|退出码|对外接口|开源库)/,
    ],
  },
];

export const CHANGE_TYPE_RULES = [
  {
    type: 'hotfix',
    patterns: [/\b(hotfix|urgent|sev1|p0|production\s+down|outage)\b/i, /(紧急修复|线上故障|P0|热修|紧急止血)/],
  },
  {
    type: 'ui_tweak',
    patterns: [/\b(copy\s+change|typo|wording|spacing|color\s+tweak|css\s+fix|minor\s+ui)\b/i, /(改文案|错别字|微调样式|间距调整|颜色微调)/],
  },
  {
    type: 'bugfix',
    patterns: [/\b(bugfix|bug\s*fix|fix\s+bug|defect|regression|broken|crash|error\s+when)\b/i, /(修复|修\s*bug|缺陷|报错|崩溃|异常|回退|不生效|重复扣款)/],
  },
  {
    type: 'greenfield',
    patterns: [/\b(greenfield|from\s+scratch|0\s*to\s*1|mvp|initial\s+architecture|new\s+project)\b/i, /(从零|从0到1|立项|新项目|MVP|搭建骨架|初始架构)/],
  },
  {
    type: 'refactor',
    patterns: [/\b(refactor|rewrite|migrate\s+architecture|decouple|overhaul)\b/i, /(重构|重写|架构升级|解耦|拆模块)/],
  },
  {
    type: 'new_feature',
    patterns: [/\b(feature|implement|support|add\s+ability|requirement|prd|epic)\b/i, /(新功能|需求|新增|支持|实现|模块|迭代)/],
  },
];

export const RISK_ORDER = ['low', 'medium', 'high', 'critical'];

export function maxRisk(a, b) {
  return RISK_ORDER.indexOf(a) >= RISK_ORDER.indexOf(b) ? a : b;
}
