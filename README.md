# SoloSOP (`solo-sop-kit`)

> **Zero-dependency Adaptive S0–S7 V-Model SDLC, Anti-Cheat Verification Gate CLI, Root-Cause Triage Engine & Multi-Host Agent Skills / Plugin Kit for Solo Developers.**
>
> 专为个人独立开发打造的 **自适应传统项目周期（S0–S7 V 模型）+ 硬核四层测试门禁 + 故障根因双维度溯源** 套件。一套内核，跨工具原生兼容 Antigravity、Claude Code、Cursor、Codex、GitHub Copilot 与任意支持终端/文件的 AI Agent（含 Orca 调度下的多 Agent）。

---

## 为什么做 SoloSOP？

AI 写出来的项目容易沦为“玩具”，本质原因有三个：
1. **没有自适应 SOP 边界**：直接从模糊提示词开写代码，需求、架构、编码全混在一起；
2. **测试验证是“软约束”**：AI 经常用全 Mock 假测试、加 `.skip`/`@ts-ignore`、删断言、或贴旧日志来糊弄“已通过”；
3. **出事后盲修补丁**：没有 `REQ → ADR → TASK → Commit → Verify Snapshot` 追踪链，无法定位问题到底是在哪个阶段引入、又是在哪个测试层漏掉的。

SoloSOP 采用 **三层解耦架构** 解决以上问题：
- **第 1 层（通用大脑）**：6 个符合开放标准的 `SKILL.md`（全主流 AI 编程工具原生兼容）；
- **第 2 层（确定性硬门禁）**：零依赖 Node.js CLI（`solo-sop`），把需求画像、阶段准出、四层验证、反 AI 测试作弊审计、Commit 指纹防陈旧报告、故障溯源全部变成**退出码驱动的硬门禁**；
- **第 3 层（多宿主薄外壳）**：内置 Antigravity `plugin.json`、Claude Code `.claude-plugin/plugin.json`、`rules/AGENTS.md` 以及 `solo-sop install` 一键分发器。

---

## 传统周期对齐：S0 自适应画像 + S1–S7 V 模型

```text
  S0 需求文档自动画像 (profile.json: 识别风险域 -> 自动裁剪必选阶段与必跑测试)
                         │
  S1 需求分析 (REQ/AC) ───────────────────────────────▶ S5-L4 独立视角验收 (UAT)
         │                                                      ▲
  S2 架构契约 (ARCH/ADR) ─────────────────────────▶ S5-L3 真实运行态 / E2E
         │                                                      ▲
  S3 详细设计 (DESIGN/TASK) ──────────────────▶ S5-L2 单元 + 集成 + 领域负向测
         │                                                      ▲
  S4 隔离编码 (Branch + Red→Green) ───────▶ S5-L1 静态检查 + 构建 + 反作弊审计
                                                                │
                                        S6 发布门禁与烟测 ◀──────┘
                                                │
                                        S7 故障双维度溯源 (引入节点 + 漏检节点)
```

### S0 需求自动适配示例
- **改文案 / 小样式**（`ui_tweak`, `low`）→ 自动走快轨 `S1 → S4 → S5(L1+L3) → S6`；
- **修 Bug**（`bugfix`）→ 自动强制激活 `S4:failure_first_red_proof`（必须先用 `record-red` 证明测试真能复现失败）+ `S7` 回归固化；
- **涉及支付/鉴权/数据库迁移**（`auth_or_payment` + `db_schema`）→ 自动升格为 `high/critical`，强制开启 `S2` 架构与回滚设计、`L2` 权限负向与幂等测试、`L3` E2E、`L4` 独立上下文 UAT 签核。

---

## 快速开始（Node >= 18，零 npm 依赖，macOS / Linux / Windows 通用）

> 任何人只需一条命令即可从 GitHub 安装并使用（零 npm 依赖，macOS / Linux / Windows 通用）。

```bash
# 1. 一键从 GitHub 安装（自动识别本机已装的 AI 工具 + 复制永久运行时到 ~/.solo-sop/runtime + 安装全局 solo-sop 命令）
npx --yes github:youhuayiyouguo/solo-sop-kit install --target auto --scope global --link-bin

# 若不方便用 npx，也可用源码克隆方式安装（安装完成后即使删掉克隆目录，solo-sop 仍永久可用）：
# git clone https://github.com/youhuayiyouguo/solo-sop-kit.git && cd solo-sop-kit
# node ./bin/solo-sop.mjs install --target auto --scope global --link-bin

# 2. 自检套件完整性、全局命令与已探测的 AI 编程工具
solo-sop doctor

# 3. 在目标业务仓库初始化 .sop/ 工程骨架、AGENTS.md 协议与 pre-push 硬门禁
solo-sop init --hooks

# 4. 读取需求文档，自动生成 S0 风险画像与 S1-S3 模板（自动剔除“非目标/不做”否定句）
solo-sop profile --from docs/requirement.md

# 5. 逐阶段过门禁（不达标返回非 0 退出码；S4 自动执行 Scope Guard 防越界乱改文件）
solo-sop gate --stage S1
solo-sop gate --stage S2
solo-sop gate --stage S3

# 6. 修 Bug / 核心逻辑前，先录制“先红后绿”的失败证据（若测试直接通过会被拒绝！）
solo-sop record-red --cmd "node --test tests/checkout.test.mjs" --id BUG-001

# 7. 运行四层验证 + 整分支反 AI 作弊审计 + 历史回归基线锁校验（改一行代码报告即作废）
solo-sop verify --strict
solo-sop trace
solo-sop gate --stage S5

# 8. 发版归档并锁定历史回归基线（归档到 .sop/archive/，重置 .sop/current/ 迎接下个迭代）
solo-sop archive --slug idempotent-checkout

# 9. 哪怕几个迭代后出 Bug：跨全历史归档 1 分钟定位【根因引入节点】+【测试漏检节点】
solo-sop triage --ac AC-001.2 --symptom "重复点击导致重复扣款" --create-incident
```

---

## 核心命令速查

| 命令 | 作用 | 关键硬约束 |
| :--- | :--- | :--- |
| `solo-sop init` | 初始化 `.sop/`、`AGENTS.md` 与 Git Hook | 自动识别 Node / Python / Go / Rust 栈 |
| `solo-sop profile` | S0 需求文档解析、风险定级与动态阶段裁剪 | 计算 `specSha256`，后续需求漂移自动报警 |
| `solo-sop gate` | S1–S6 阶段准出门禁 | 缺 AC、缺 ADR、未映射测试、陈旧报告全部拦截 |
| `solo-sop record-red` | 录制失败先行（Failure-First）证据 | 测试若退出码为 `0`（没复现失败）直接 **REJECT** |
| `solo-sop verify` | 执行 L1–L3 命令 + `diff-audit` + `trace` | 绑定 `HEAD` SHA + 工作区指纹，改一行代码报告即作废 |
| `solo-sop diff-audit` | 反 AI 测试作弊扫描（默认审计整条 feature 分支相对主干 + 工作区） | 拦截已提交 `.skip/.only`、0 断言 AC 空测试、自 Mock 被测模块、假断言、删断言、`@ts-ignore`、空 `catch`、密钥 |
| `solo-sop trace` | 构建 V 模型双向追踪矩阵 | 自动核对 `REQ → AC → ADR → TASK → Commit → [AC-xxx.y] 测试代码` |
| `solo-sop archive` | 归档当前迭代到 `.sop/archive/` 并锁定回归基线 | 自动把已验证 AC 写入 `.sop/regression-baseline.json`，清空 `.sop/current/` |
| `solo-sop baseline` | 管理历史回归基线锁（`lock` / `check`） | 未来迭代若删掉历史 AC 测试直接红灯拦截 |
| `solo-sop triage` | S7 跨历史归档故障双向溯源与定责 | 联合搜索 `current` + 全部 `archive/*`，输出 **引入节点** + **漏检节点** + `INC-xxx.md` |
| `solo-sop retro` | SOP 自身健康体检与迭代优化诊断 | 汇总 `.sop/metrics/events.jsonl`、豁免热点与历史故障逃逸，直指要更新的具体文件 |
| `solo-sop install` | 多宿主一键安装（支持 `--link-bin` 跨仓直接调用） | Antigravity 插件内置 `bin/` + `src/` 自包含，6 大宿主一键同步 |
| `solo-sop doctor` | 套件自检与宿主探测 | 校验 Node/Git、6 个 `SKILL.md` Frontmatter、双插件清单 |

---

## 6 个标准 Agent Skills

| Skill | 覆盖阶段 | 职责 |
| :--- | :--- | :--- |
| `sop-intake` | `S0` + `S1` | 解析需求文档生成风险画像，沉淀 `REQ-xxx` / `AC-xxx.y` 与非目标 |
| `sop-architect` | `S2` + `S3` | 架构决策 `ADR-xxx`、高风险域设计、任务切片与 V 模型测试矩阵 |
| `sop-build` | `S4` | 分支/Worktree 隔离、`record-red` 失败先行、范围守卫与带 ID 提交 |
| `sop-verify` | `S5` | 四层验证执行、反作弊审计、追踪矩阵与独立上下文 L4 UAT 签核 |
| `sop-ship` | `S6` | 干净树校验、发版烟测检查单、回归基线锁定 |
| `sop-triage` | `S7` | 禁止盲修，重建全链路定位引入/漏检节点并强制双修复闭环 |
