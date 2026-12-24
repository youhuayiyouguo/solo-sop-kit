# SoloSOP 架构与需求规格文档（PRD + SDD）

> **文档版本**：v1.1.0  
> **项目名称**：`solo-sop-kit`（SoloSOP Engineering Kit）  
> **核心定位**：面向个人独立开发的 **零依赖自适应传统项目周期（S0–S7 V 模型）+ 确定性测试验证门禁 + 故障双向溯源 + 多宿主技能/插件套件**  
> **分发形态**：GitHub 公开仓库（`https://github.com/youhuayiyouguo/solo-sop-kit`，`npx --yes github:youhuayiyouguo/solo-sop-kit` 一键安装，永久运行时落盘 `~/.solo-sop/runtime/`，macOS / Linux / Windows 通用）

---

## 一、背景与问题定义

### 1.1 AI 辅助开发沦为“玩具”的四大结构性根因
个人独立开发者在使用 AI 编程工具时，常见现象是“前两天推进飞快，一周后代码失控、修 A 坏 B、不敢上线”。本质根因并非模型能力不足，而是缺少确定性工程约束：

1. **需求与边界漂移（Spec Drift）**：需求停留在碎片化聊天记录里，跨会话或换工具后 AI 失忆、擅自扩写或遗漏边界条件；
2. **测试验证退化为“软约束”**：纯 Markdown Prompt 无法阻止 AI 在上下文变长后采取捷径——如加 `test.skip`、写 0 断言空测试、Mock 掉被测模块本身、净删除断言、加 `@ts-ignore`、或拿过期日志谎称“测试已通过”；
3. **缺少变更隔离与范围守卫**：直接在主分支修改，且 AI 习惯“顺手重构”无关文件，引发雪崩式回归；
4. **故障无法双向定责**：一旦出 Bug，AI 习惯直接猜着打补丁，缺乏 `REQ → ADR → TASK → Commit → Verify Snapshot` 追踪链，无法定位**缺陷引入阶段（Injected Stage）**与**测试漏检阶段（Escaped Stage）**，导致同类 Bug 反复出现。

### 1.2 产品目标与非目标（Out of Scope）
- **产品目标**：
  1. 完整对齐传统软件工程生命周期（SDLC `S1–S7` + V 模型左右验证映射），同时通过 `S0` 需求自动画像按风险动态裁剪，做到“高风险严防死守、小改动几分钟走完”；
  2. 将测试验证、防作弊检查、范围守卫、回归基线锁全部下沉为**零依赖确定性 CLI 硬门禁**（退出码非 0 强制阻断）；
  3. 保证**跨 AI 工具 100% 兼容**（Antigravity、Claude Code、Codex、Cursor、GitHub Copilot、Orca 等）并支持随时无缝切换接力；
  4. 支持多迭代长期演进与跨全历史归档的故障 1 分钟溯源。
- **明确非目标（Out of Scope）**：
  - 不重造多 Agent 桌面工作台或远程控制 App（调度层交给 Orca / IDE 本身）；
  - 不绑定特定大模型厂商或特定编程语言栈；
  - 不引入重型企业官僚审批流或第三方数据库/云服务依赖。

---

## 二、核心功能需求规格（REQ & AC 矩阵）

| 需求 ID | 需求名称 | 核心验收标准（AC） | 实现模块 |
| :--- | :--- | :--- | :--- |
| **REQ-001** | **S0 需求文档自动画像与风险裁剪** | `AC-001.1` 解析中英文需求文档，识别 7 大风险域（鉴权/支付、数据库迁移、UI、外部 API、并发/幂等、隐私安全、CLI/SDK）并自动计算必选阶段与验证层级；<br>`AC-001.2` 低风险改文案/样式自动跳过 S2/S3；<br>`AC-001.3` Bugfix 强制开启失败先行证据与 S7，且风险等级只允许升级不允许静默降级；<br>`AC-001.4` 剥离 `Out of Scope/非目标` 章节及行内否定子句，避免误报；<br>`AC-001.5` 支持 `--extra-domains` 两段式语义升级；记录 `specSha256` 检测需求漂移。 | `src/profile-rules.mjs`<br>`src/profiler.mjs` |
| **REQ-002** | **S1–S6 传统生命周期阶段硬门禁** | `S1` 校验画像、防 Spec Drift、REQ/AC、非目标与无占位符；<br>`S2` 校验 ADR、回滚策略与各高风险域必填设计章节；<br>`S3` 校验 100% REQ→TASK 覆盖与 100% AC→V 模型测试矩阵覆盖；<br>`S4` 校验高风险分支隔离、Bugfix Red 证据、**Scope Guard（防越界改文件）**与反作弊审计；<br>`S5` 校验新鲜验证报告、100% AC 代码覆盖、历史基线完整与高风险 L4 UAT 签核；<br>`S6` 校验 S5 通过、干净树与高风险上线烟测。 | `src/gates.mjs` |
| **REQ-003** | **四层验证执行与防陈旧指纹绑定** | 真实执行 L1（静态/构建）、L2（单测/集成/领域负向测）、L3（运行态烟测/E2E）；<br>`record-red` 反向断言复现测试必须失败（退出码 0 直接拒绝）；<br>验证报告强绑定 `git HEAD SHA + 工作区 Diff + 未跟踪文件哈希`，验证后改动 1 字节即自动判为 `STALE REPORT`。 | `src/verifier.mjs`<br>`src/utils.mjs` |
| **REQ-004** | **反 AI 测试作弊审计** | Feature 分支默认基于 `git merge-base` 审计整条分支已提交改动 + 工作区 + 未跟踪文件；<br>拦截 8 类作弊模式：`.skip/.only`、假断言、0 断言 AC 空测、自 Mock 本地被测模块、净删断言、`@ts-ignore/eslint-disable`、空 `catch`、硬编码密钥；<br>文档文件免除代码规则但保留密钥扫描；支持显式 `sop-waiver: <原因>` 透明豁免。 | `src/diff-audit.mjs` |
| **REQ-005** | **V 模型双向追踪矩阵** | 自动解析 `01-req.md`、`02-arch.md`、`03-design.md`，扫描仓库测试文件中的 `[AC-xxx.y]` 标记与 `git log` 中的 `[TASK-xxx]/[REQ-xxx]` 提交，输出完整覆盖率与孤儿项。 | `src/tracer.mjs` |
| **REQ-006** | **多迭代归档与历史回归基线锁** | `archive` 将已通过验证的 `.sop/current/` 归档至 `.sop/archive/<时间戳-slug>/` 并附 `archive-manifest.json`，清空 `current/` 迎接下轮迭代；<br>自动锁定全部已验证 AC 到 `.sop/regression-baseline.json`，未来迭代若删除历史 AC 测试，`verify`/`S5`/`baseline check` 立即阻断。 | `src/archive.mjs` |
| **REQ-007** | **S7 跨历史故障双向溯源** | `triage` 联合搜索 `.sop/current/` 与全部 `.sop/archive/*`，重建 `REQ→AC→ADR→TASK→Commit→干净树验证快照` 证据链；<br>自动输出 **Primary Injected Stage（根因引入节点）** 与 **Primary Escaped Stage（测试漏检节点）**，并生成 `.sop/incidents/INC-xxx.md` 双修复闭环单。 | `src/triage.mjs` |
| **REQ-008** | **跨工具兼容分发与自检** | 6 个 `agentskills.io` 开放标准 `SKILL.md` + Antigravity 自包含插件包 + Claude Code 清单 + `--target auto` 自动宿主探测 + `--link-bin` 永久运行时安装（`~/.solo-sop/runtime/`，支持 POSIX + Windows `.cmd`，不依赖 `npx` 临时缓存）+ `doctor` 跨平台自检。 | `src/installer.mjs`<br>`src/doctor.mjs`<br>`src/init.mjs` |
| **REQ-009** | **SOP 自观测与复盘诊断（`retro`）** | 每次门禁/验证/审计/归档/溯源自动追加本地 `.sop/metrics/events.jsonl`（不污染代码指纹）；`solo-sop retro` 聚合卡点重试、规则误报豁免、AI 作弊拦截、故障逃逸阶段与强行跳过次数，直接输出按优先级排序的 SOP 修改目标文件。 | `src/retro.mjs` |

---

## 三、总体系统架构

### 3.1 三层解耦架构（Core-as-Skills + CLI Gate, Packaged-as-Plugins）

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ 第 3 层：多宿主薄分发外壳（按工具渐进增强，不承载核心业务逻辑）                │
│  ├── plugin.json + rules/AGENTS.md + assets/logo.svg  (Antigravity 自包含插件)│
│  ├── .claude-plugin/plugin.json                       (Claude Code 插件+Hook)│
│  └── solo-sop install --target all --link-bin         (Cursor/Codex/Copilot) │
├────────────────────────────────────────────────────────────────────────────┤
│ 第 2 层：确定性硬门禁 CLI 引擎（零 npm 依赖 Node ESM，退出码 0/1/2 硬约束）    │
│  ├── S0 Profiler     (规则表 + 否定句剥离 + 语义并集升级 + Spec SHA-256)      │
│  ├── Stage Gates     (S1~S6 准出校验 + S4 Scope Guard + 陈旧指纹检测)         │
│  ├── Verifier        (L1~L3 执行 + Red-Proof 反向校验 + 不可变 runs 快照)     │
│  ├── Diff Auditor    (merge-base 整分支审计 + 8 类反 AI 作弊规则 + 豁免账本)  │
│  ├── Tracer & Archive(V 模型双向矩阵 + 多迭代归档 + 回归基线永久锁)            │
│  └── S7 Triage       (跨 current/archive 证据链重建 + 双维度根因定责)          │
├────────────────────────────────────────────────────────────────────────────┤
│ 第 1 层：开放标准技能协议 + 仓库内文件状态契约（100% 跨工具、跨会话共享）       │
│  ├── skills/sop-{intake,architect,build,verify,ship,triage}/SKILL.md        │
│  └── 业务仓库 .sop/ + AGENTS.md + Git 分支与 Commit ID 规范                   │
└────────────────────────────────────────────────────────────────────────────┘
```

### 3.2 传统 SDLC × V 模型流转与双向溯源映射

```text
     [S0 需求画像引擎: profile.json]  ── 动态决定必选阶段 & 领域必测项
                    │
     [S1 需求分析: 01-req.md (REQ/AC)] ◀───────────────▶ [S5-L4 独立上下文 UAT]
                    │                                              ▲
     [S2 架构契约: 02-arch.md (ADR)]   ◀───────────▶ [S5-L3 真实运行态 / E2E]
                    │                                              ▲
     [S3 详细设计: 03-design.md (TASK)]◀───────▶ [S5-L2 单元 + 集成 + 负向测试]
                    │                                              ▲
     [S4 隔离编码: Branch + Red→Green] ◀───▶ [S5-L1 静态构建 + 整分支反作弊审计]
                                                                   │
                                        [S6 发布门禁 & 归档锁基线] ◀┘
                                                   │
                                        [S7 跨历史双向溯源 & 双修复闭环]
```

### 3.3 源码模块清单（`solo-sop-kit/`）

```text
solo-sop-kit/
├── bin/solo-sop.mjs                # 统一 CLI 入口（13 子命令 + 人类/JSON 双输出）
├── src/
│   ├── index.mjs                   # 统一编程 API 导出
│   ├── utils.mjs                   # Git 状态、复合指纹、merge-base、子进程执行、参数解析
│   ├── init.mjs                    # 技术栈自动探测、.sop 初始化、AGENTS.md 注入、pre-push Hook
│   ├── profile-rules.mjs           # S1-S7 阶段目录、7 大风险域规则、变更类型优先级规则
│   ├── profiler.mjs                # 否定句/非目标剥离、确定性+语义混合画像、S1-S3 模板脚手架
│   ├── diff-audit.mjs              # 整分支/工作区/未跟踪文件反 AI 作弊扫描与豁免账本
│   ├── tracer.mjs                  # 文档/测试代码/Git Commit 解析与 V 模型追踪矩阵
│   ├── verifier.mjs                # L1-L3 命令运行器、Red-Proof 反向校验、快照落盘
│   ├── gates.mjs                   # S1-S6 确定性准出门禁（含 Scope Guard 与基线校验）
│   ├── archive.mjs                 # 迭代归档、全历史迭代加载、回归基线锁校验
│   ├── triage.mjs                  # 跨历史取证溯源与 Injected/Escaped 双维度诊断
│   ├── retro.mjs                   # 本地事件日志记录与 SOP 自检复盘诊断引擎
│   ├── installer.mjs               # 6 大 AI 宿主分发器 + 自包含插件打包 + 全局 bin shim
│   └── doctor.mjs                  # 套件完整性自检、Skill Frontmatter 校验、宿主探测
├── skills/                         # 6 个标准 SKILL.md
├── rules/AGENTS.md                 # 通用 Agent 入口规则
├── assets/logo.svg                 # 插件矢量图标
├── plugin.json                     # Antigravity 插件清单
├── .claude-plugin/plugin.json      # Claude Code 插件清单
├── docs/                           # 完整使用手册（USAGE.md）与架构需求文档（ARCHITECTURE.md）
└── tests/                          # 4 套 14 项单元、对抗与真实 Git 端到端测试
```

---

## 四、业务仓库数据协议（`.sop/` 状态机契约）

SoloSOP 在业务仓库中维护如下纯文本状态目录（除 `.sop/runs/` 可按需忽略外，其余建议纳入 Git 版本控制）：

```text
<business-repo>/
├── AGENTS.md                           # 统一入口规则（跨所有 AI 助手生效）
└── .sop/
    ├── config.json                     # 仓库级验证命令 (L1/L2/L3)、主分支名、审计忽略路径
    ├── regression-baseline.json        # 永久历史回归基线锁（记录所有历史已验收 AC 及所在测试文件）
    ├── current/                        # 当前活跃迭代工作区（归档后自动清空）
    │   ├── profile.json                # S0 风险画像快照（含 specSha256、ignoredNegations）
    │   ├── 01-req.md                   # S1 需求与 AC 验收契约
    │   ├── 02-arch.md                  # S2 架构决策 ADR、领域方案与回滚策略
    │   ├── 03-design.md                # S3 TASK 切片、Scope Guard 文件白名单、V 模型测试表
    │   ├── 05-verify-report.json       # S5 最新验证证据（强绑定 HEAD SHA + worktreeFingerprint）
    │   ├── 05-uat-signoff.md           # S5-L4 独立上下文签核（需匹配精确 runId + STATUS: APPROVED）
    │   └── 06-release.md               # S6 高风险发版核对单（含 SMOKE: PASS）
    ├── runs/                           # 不可变验证历史快照（red-proof.json + <ts>-<sha>.json）
    ├── metrics/                        # 本地自观测事件流（events.jsonl，不污染代码指纹）
    ├── archive/                        # 历史迭代永久归档（<YYYYMMDD-HHMMSS>-<slug>/ + manifest）
    └── incidents/                      # S7 故障根因复盘单（INC-001.md ...）
```

### 核心设计不变式（Invariants）
1. **易变验证产物自隔离**：计算 `worktreeFingerprint` 时，显式排除 `.sop/runs/`、`05-verify-report.json`、`05-uat-signoff.md`、`06-release.md` 与 `.sop/incidents/`，确保写入验证报告或签核文档本身不会反过来使该报告的指纹失效；而修改任意一行源码或测试代码则立即改变指纹。
2. **风险只升不降**：规则引擎算出的 `riskLevel` 与 `requiredStages` 为确定性底线，`--risk-level` 与 `--extra-domains` 只能取并集或升级，防止 AI 通过参数降级逃避测试。
3. **测试必须真实失败过**：`record-red` 仅在退出码非 0 时落盘 `red-proof.json`，防止先改代码再补假红证据。

---

## 五、关键架构决策记录（ADR）

### ADR-001：为什么采用「标准 Skill + CLI 内核 + 多宿主薄插件外壳」？
- **背景**：当前 AI 编程工具生态中，`SKILL.md` 和终端/文件访问是最大公约数，而各家 Plugin Manifest、Hooks 生命周期、Subagent API 仍不互通。
- **决策**：核心流程逻辑与门禁全部实现为零依赖 CLI + 标准 `SKILL.md`；Antigravity `plugin.json` 与 Claude Code `.claude-plugin/plugin.json` 仅作薄分发外壳。
- **结果**：一套源码原生兼容 6 大主流工具及任意支持终端的 Agent，零厂商锁定。

### ADR-002：为什么选择零 npm 依赖的纯 Node.js ESM？
- **背景**：独立开发者在多项目间频繁切换，依赖树臃肿会导致安装失败、版本冲突或跨机器不可用。
- **决策**：仅依赖 Node >= 18 内置标准库（`node:fs`、`node:crypto`、`node:child_process`、`node:test`、`node:url`）。
- **结果**：无需 `npm install`，插件目录直接复制即可独立运行，冷启动毫秒级。

### ADR-003：为什么采用「HEAD SHA + Diff + 未跟踪文件哈希」复合指纹？
- **背景**：仅绑定 `git HEAD` 无法检测验证后未提交的改动；仅检查 `isDirty` 又无法区分工作区改动前后的验证状态。
- **决策**：在 `src/utils.mjs` 中将 `HEAD`、`git diff`、`git diff --cached` 与所有非易变未跟踪文件的 SHA-256 合并生成 24 位复合指纹。
- **结果**：无论改动是否暂存或提交，任何验证后的代码变动都能 100% 触发 `STALE REPORT` 拦截。

### ADR-004：为什么 `diff-audit` 在 feature 分支默认采用 `merge-base` 整分支审计？
- **背景**：若仅审计 `git diff HEAD`，AI 可先将带 `.skip` 或空测试的代码 `commit`，再运行 `verify` 绕过审计。
- **决策**：在非主干分支上自动计算 `git merge-base <main> HEAD`，统一扫描整条分支相对主干的全部历史提交差异、当前工作区差异与未跟踪文件。
- **结果**：彻底堵死“先提交作弊再跑验证”的绕过路径。

### ADR-005：为什么采用「否定句预剥离 + 规则引擎底线 + 语义并集升级」混合画像？
- **背景**：纯正则容易因“本次不做支付”产生误报，纯 LLM 判断又容易因模型偷懒漏判高风险域。
- **决策**：`stripExcludedContent()` 先剥离非目标章节与否定子句，规则引擎给出确定性风险底线，再允许通过 `--extra-domains` 并集叠加 AI 语义识别出的隐性风险域。
- **结果**：兼顾低误报率与不可降级的安全底线。

---

## 六、已验证测试基线与后续演进路线图

### 6.1 当前验收基线（v1.1.0）
套件本身已通过全文件语法检查（`node --check`）、`solo-sop doctor` 自检、`npm pack --dry-run` 打包核验、零本机路径泄漏检查以及 4 组 14 项全真实自动化测试（`14/14 PASS, 0 skipped`）：
- `tests/profiler-and-audit.test.mjs`（6 项）：验证中文高风险 PRD 升级、低风险裁剪、Bugfix 不可降级、否定句/非目标防误报、语义并集升级、6 类未提交作弊拦截、`sop-waiver` 豁免、以及**已提交 feature 分支作弊 + 自 Mock + 0 断言空测拦截**；
- `tests/installer-and-doctor.test.mjs`（3 项）：验证 6 个 `SKILL.md` Frontmatter、双插件清单、6 大宿主分发、`--target auto` 自动探测、Windows `.cmd` 生成、以及**模拟 `npx` 临时目录彻底删除后 `~/.solo-sop/runtime/` 永久命令仍正常运行**；
- `tests/retro.test.mjs`（2 项）：验证 `.sop/metrics/events.jsonl` 聚合门禁卡点、豁免误报热点、故障逃逸阶段与强行跳过次数，并精确输出待更新目标文件；
- `tests/e2e-lifecycle.test.mjs`（全链路对抗 E2E）：在真实临时 Git 仓库中完整跑通 `init --hooks → S0 画像 → S1 占位符与 Spec Drift 拦截 → S2/S3 门禁 → S4 分支隔离 & Scope Guard 越界拦截 → record-red 正反向校验 → diff-audit 拦截作弊 → S5 新鲜验证 & 改 1 字节 Stale 拦截 & L4 UAT 签核 → S6 发版门禁 → archive 归档与基线锁 → 故意删历史 AC 触发基线报警 → S7 跨归档双维度根因溯源 → retro 自检复盘`。

### 6.2 后续演进规划（P2 / v1.2+）
1. **开箱即用 L3 烟测模板包**：在 `solo-sop init` 中按技术栈内置轻量 L3 模板（Web Playwright 无 Console/5xx 烟测、HTTP API 启服健康与契约烟测、CLI 黑盒退出码烟测）；
2. **云端 CI 双保险模板（`init --ci`）**：自动生成 `.github/workflows/solo-sop-gate.yml`，防止本地 `--no-verify` 绕过 Git Hook；
3. **宿主阻断型 Hooks 增强**：为 Antigravity（`hooks.json`）与 Claude Code 提供可选的强拦截 PreToolUse Hook；
4. **并行多槽位迭代（Worktree-Native）**：支持 `.sop/iterations/<branch-slug>/` 多活跃迭代隔离，进一步适配 Orca 等多 Agent 并行工作树开发模式。
