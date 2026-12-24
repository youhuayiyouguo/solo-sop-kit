# SoloSOP 使用文档（个人独立开发 SOP 与测试门禁手册）

> **版本**：v1.1.0  
> **适用对象**：使用 AI 编程助手（Antigravity、Claude Code、Codex、Cursor、GitHub Copilot、Orca 等）进行个人独立开发或小微项目迭代的开发者  
> **安装方式**：基于 GitHub 公开仓库一条命令安装（macOS / Linux / Windows 通用，零 npm 第三方依赖）  
> **核心理念**：你只用自然语言定需求和收结果，AI 自己跑流程和写代码，`solo-sop` CLI 当客观硬裁判——**没真过测、偷懒跳测、越界乱改代码一律拦停**。

---

## 一、环境要求与一键安装

### 1. 前置要求
- **Node.js >= 18**（自带 `npx`，零第三方依赖）
- **Git**（用于分支隔离、整分支 Diff 审计、Commit 追踪与 Worktree 指纹计算）

### 2. 一步全局安装（推荐，发给别人直接复制这条即可）
只需在目标电脑执行一次，即可自动完成：**探测本机已安装的 AI 工具 + 安装对应插件/技能 + 将运行时永久安装到 `~/.solo-sop/runtime/` + 安装跨平台全局 `solo-sop` 命令（含 Windows `.cmd`）**。

```bash
# 推荐：直接从 GitHub 一键安装（自动匹配本机已装工具，npx 缓存清理后仍永久有效）
npx --yes github:youhuayiyouguo/solo-sop-kit install --target auto --scope global --link-bin
```

> **可选参数说明**：
> - 先预览不写盘：在命令末尾追加 `--dry-run`
> - 指定工具安装：将 `--target auto` 换成 `--target antigravity,claude,cursor,codex,copilot` 或 `--target all`
> - 升级到最新版：直接重新执行上面同一条安装命令即可自动覆盖更新 `~/.solo-sop/runtime/` 与各宿主技能

#### 备用安装方式（无法访问 `npx` 或内网环境时）
```bash
git clone https://github.com/youhuayiyouguo/solo-sop-kit.git
cd solo-sop-kit
node ./bin/solo-sop.mjs install --target auto --scope global --link-bin
# 安装完成后即使删掉这个克隆目录，solo-sop 命令依然永久可用
```

### 3. 安装后自检
```bash
solo-sop doctor
```
正常输出示例：
```text
[solo-sop] Doctor -> HEALTHY
  Node=v22.20.0  Git=git version 2.54.0
  Skills=6 (6/6 valid)
  Manifests: antigravity=true, claudeCode=true
  CLI on PATH: ~/.local/bin/solo-sop
  Detected Hosts: antigravity, claude
```

如果安装结束时提示目录不在 `PATH` 中，按系统补一行即可：
- **macOS / Linux（zsh/bash）**：
  ```bash
  echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc && source ~/.zshrc
  ```
- **Windows（PowerShell）**：
  ```powershell
  [Environment]::SetEnvironmentVariable("Path", $env:Path + ";$HOME\.solo-sop\bin", "User")
  # 重开一个终端窗口即可直接使用 solo-sop
  ```

---

## 二、业务项目首次接入（每个项目只需做一次）

进入任意业务代码仓库根目录，执行初始化：

```bash
cd /path/to/your-project
solo-sop init --hooks
```

这条命令会自动完成 3 件事（幂等安全，不会破坏原有文件）：
1. 自动探测技术栈（`node` / `python` / `go` / `rust` / `generic`），生成 `.sop/config.json` 以及 `.sop/current/`、`.sop/runs/`、`.sop/incidents/` 目录；
2. 在仓库根目录创建或追加 `AGENTS.md`（写入 SoloSOP 通用硬规则，所有 AI 工具一打开仓库就会自动遵守）；
3. 写入 `.git/hooks/pre-push`：推送前自动跑 `solo-sop gate --stage S5`，没过测试门禁禁止 push。

### 检查并微调 `.sop/config.json`
`init` 会自动从 `package.json` 等文件推断命令，建议花 30 秒核对 L1/L2/L3 命令是否真实可执行：

#### 示例 A：Node / TypeScript 全栈项目
```json
{
  "schemaVersion": "1.0.0",
  "stack": "node",
  "mainBranches": ["main", "master"],
  "verification": {
    "L1": ["npm run typecheck", "npm run lint", "npm run build"],
    "L2": ["npm test"],
    "L3": ["npm run test:e2e"]
  },
  "diffAudit": {
    "strict": true,
    "ignorePaths": [".sop/"]
  }
}
```

#### 示例 B：Python 后端项目
```json
{
  "schemaVersion": "1.0.0",
  "stack": "python",
  "mainBranches": ["main", "master"],
  "verification": {
    "L1": ["ruff check .", "mypy src"],
    "L2": ["pytest -q"],
    "L3": ["pytest tests/e2e -q"]
  },
  "diffAudit": {
    "strict": true,
    "ignorePaths": [".sop/"]
  }
}
```

#### 示例 C：Go 项目
```json
{
  "schemaVersion": "1.0.0",
  "stack": "go",
  "mainBranches": ["main", "master"],
  "verification": {
    "L1": ["go vet ./..."],
    "L2": ["go test -race ./..."],
    "L3": ["go test -tags=e2e ./e2e/..."]
  },
  "diffAudit": {
    "strict": true,
    "ignorePaths": [".sop/"]
  }
}
```

---

## 三、日常开发交互指南（你只说人话，AI 跑流程）

日常使用时，**不需要你手动记忆和输入 CLI 命令**。你只需要在对话框里用自然语言沟通，AI 会按 `AGENTS.md` 和 6 个 Skill 自动执行流程并在关键节点向你汇报。

### 场景 1：开发新功能（标准轨 `S0 → S6`）

| 环节 | 你在聊天框里说什么 | AI 自动做什么 | 硬门禁卡住什么 |
| :--- | :--- | :--- | :--- |
| **1. 丢需求** | “按 SoloSOP 流程做一下 `docs/prd.md` 里的会员支付功能。” | 调 `sop-intake` → 运行 `solo-sop profile --from docs/prd.md` → 生成风险画像与 `.sop/current/01-req.md`（拆出 `REQ-001` 与 `AC-001.1/2`）→ 跑 `gate --stage S1` | 缺 AC、漏写“非目标”、残留模板占位符、后续私自改动需求产生 Spec Drift 一律拦截 |
| **2. 确认方案** | 你扫一眼 AC 和架构设计（约 1 分钟）：“没问题，开始做。” | 若画像要求 `S2/S3`，调 `sop-architect` 产出 `02-arch.md`（ADR + 回滚策略 + 领域必选设计）和 `03-design.md`（任务切片 + 允许改动文件清单 + V 模型测试矩阵）→ 过 `S2/S3` 门禁 | 高风险域（如支付/建表）漏写幂等或回滚策略、任何 REQ 没拆 Task、任何 AC 没配测试层一律拦截 |
| **3. 隔离实现** | （无需人工干预） | 调 `sop-build` → 切到 `feat/xxx` 分支 → 写带 `[AC-001.1]` 标签的测试 → 写最小实现代码 → 带 `[TASK-001][REQ-001]` 提交 → 过 `S4` 门禁 | 禁止直接在 `main` 乱改；`scope_guard` 拦住越界修改 `03-design.md` 之外的无关文件 |
| **4. 四层验证** | （无需人工干预；高风险时做 L4 独立视角复核） | 调 `sop-verify` → 跑 `solo-sop verify --strict`（真实执行 L1/L2/L3 + 整分支 `diff-audit` + AC 追踪率 + 历史基线锁）→ 过 `S5` 门禁 | 拦截 `.skip/.only`、0 断言空测、自 Mock 被测模块、`@ts-ignore`、空 `catch`、删断言、历史回归测试丢失；验证后再改一行代码报告立刻作废 |
| **5. 发版归档** | “检查通过了，合入并归档吧。” | 调 `sop-ship` → 完成 `06-release.md`（高风险必填 `SMOKE: PASS`）→ 过 `S6` → 运行 `solo-sop archive --slug xxx` 锁死回归基线并清空 `current/` | 工作区不干净、S5 报告过期、未做上线烟测一律拦截 |

---

### 场景 2：小修改与修 Bug（自动走快轨）

- **改文案 / 错别字 / 样式微调**
  > 你：“修一下首页按钮的错别字，本次不涉及支付和数据库。”
  - `S0` 自动剥离否定句，识别为 `ui_tweak` + `low` 风险，**自动跳过 `S2` 架构和 `S3` 详细设计**，直接走 `S1(简) → S4 → S5 → S6`，几分钟交付。
- **修 Bug**
  > 你：“导出 CSV 传入空数组会报错崩溃，按 SoloSOP 修一下。”
  - `S0` 自动识别 `bugfix` 并强制激活 **`S4:failure_first_red_proof`**：
  - AI 必须先写一个复现该崩溃的测试用例，并运行 `solo-sop record-red --cmd "<测试命令>"`——**只有测试真实失败（退出码非 0）才算过关**，如果测试直接通过会被门禁拒绝，彻底杜绝“没复现就瞎改”。

---

### 场景 3：上线后或测试时出 Bug（`S7` 双向溯源，禁止盲修）

> 你：“用户反馈重复点击支付扣了两次款，按 sop-triage 定位根因。”

AI 会先执行：
```bash
solo-sop triage --ac AC-001.2 --symptom "高并发重试导致重复扣款" --create-incident
```

它会自动跨 `.sop/current/` 和所有历史归档 `.sop/archive/*` 重建完整证据链，并生成 `.sop/incidents/INC-001.md`，明确给出**两个坐标**：
1. **根因引入节点（Injected Stage）**：是 `S1` 需求没写、还是 `S2` 架构漏了幂等键、还是 `S4` 代码逻辑写反？
2. **测试漏检节点（Escaped Stage）**：是 `S0` 画像漏判了风险域、还是 `S5-L2/L3` 缺少并发测试、还是当时跳过了 `S5` 门禁？

随后强制执行**双修复闭环**：既修根因，也在漏检节点补一条“先红后绿”的永久回归用例。

---

## 四、跨工具使用与无缝接力指南

SoloSOP 的状态全部存在仓库内的 `.sop/` 和 `AGENTS.md` 中，不绑定任何单一编辑器，不同工具随时接力：

| AI 工具 | 安装目标 | 日常使用方式 |
| :--- | :--- | :--- |
| **Antigravity** | `--target antigravity` | 以独立插件生效（自带 `rules/AGENTS.md`、6 个 Skill 与内置 CLI），直接自然语言对话即可 |
| **Claude Code** | `--target claude` | 自动发现 `.claude/skills/` 下的 6 个技能，也可显式用 `/sop-intake`、`/sop-verify` 等触发 |
| **OpenAI Codex** | `--target codex` | 原生读取仓库 `AGENTS.md` 与 `.codex/skills/`，可用 `$sop-intake` / `$sop-verify` 或自然语言触发 |
| **Cursor** | `--target cursor` | 自动读取 `.cursor/skills/` 与 `AGENTS.md`，Agent 模式直接按 SOP 跑命令 |
| **GitHub Copilot** | `--target copilot` | 读取 `.github/skills/` 与 `AGENTS.md`，在 VS Code Chat / Copilot CLI 中执行 |
| **Orca / 其他任意 Agent** | `--target agents --link-bin` | 只要 Agent 能读仓库 `AGENTS.md` 且能跑终端里的 `solo-sop`，流程和硬门禁 100% 一致 |

**跨工具接力实战示例**：
- 上午在 **Claude Code** 里跑完 `S0 → S3`（生成 `01-req.md`、`02-arch.md`、`03-design.md`）；
- 下午切到 **Codex** 或 **Orca**，只说一句：“阅读 `.sop/current/` 继续执行 S4 开发并过 `solo-sop verify`”；
- 晚上在 **Antigravity** 里新开一个干净会话，说一句：“按 `sop-verify` 的 L4 独立视角验收 `.sop/current/01-req.md` 和 `05-verify-report.json`，写 `05-uat-signoff.md`”。

---

## 五、CLI 命令完整速查表

所有命令均支持 `--json`（给 AI 或脚本解析）与 `--cwd <目录>`（指定目标仓库）。  
退出码约定：`0` = 通过，`1` = 门禁拦截/失败，`2` = 参数或配置错误。

| 命令 | 常用示例 | 核心作用 |
| :--- | :--- | :--- |
| `init` | `solo-sop init --hooks` | 初始化 `.sop/`、`AGENTS.md` 与 Git `pre-push` 门禁 |
| `profile` | `solo-sop profile --from docs/prd.md --extra-domains concurrency_or_perf` | S0 解析需求文档（自动去否定句）、生成画像与 S1–S3 模板 |
| `gate` | `solo-sop gate --stage S1`（支持 `S1..S6` / `all`） | 执行指定阶段的确定性准出门禁 |
| `record-red` | `solo-sop record-red --cmd "npm test" --id BUG-001` | 录制失败先行证据（测试必须失败才通过，退出码 0 会被拒绝） |
| `verify` | `solo-sop verify --strict` | 跑 L1–L3 真实命令 + 整分支 `diff-audit` + 追踪率 + 历史基线锁 |
| `diff-audit` | `solo-sop diff-audit --strict` | 反 AI 测试作弊审计（默认审计 feature 分支 merge-base 全部改动） |
| `trace` | `solo-sop trace` | 输出 V 模型双向追踪矩阵（`REQ→AC→ADR→TASK→Commit→Test`） |
| `archive` | `solo-sop archive --slug checkout-v1` | 锁死历史回归基线、归档 `.sop/current/` 到 `.sop/archive/` 并重置 |
| `baseline` | `solo-sop baseline check` / `solo-sop baseline lock` | 校验或手动锁定历史已验证 AC 的回归测试基线 |
| `triage` | `solo-sop triage --ac AC-001.2 --symptom "..." --create-incident` | 跨历史归档重建证据链，定位引入阶段与漏检阶段 |
| `retro` | `solo-sop retro --days 30` | SOP 自身健康体检：汇总门禁卡点、规则豁免热点、故障逃逸分布并输出精确修改目标文件 |
| `install` | `solo-sop install --target all --scope global --link-bin` | 安装技能/插件到各大 AI 宿主并创建全局命令 |
| `doctor` | `solo-sop doctor` | 检查 Node/Git、6 个 Skill、双插件清单、PATH 与本机宿主 |

---

## 六、高频问题 FAQ

### Q1：某些特殊场景确实需要写空 `catch` 或 Mock 某个外部模块，被 `diff-audit` 拦了怎么办？
在对应代码行或上一行加上显式豁免注释即可：
```js
// sop-waiver: 浏览器卸载阶段清理回调抛出的非致命异常无需上报
try { cleanup(); } catch (e) {}
```
加上 `sop-waiver: <原因>` 后门禁会放行，同时把这条豁免记录到审计报告的 `waivers` 列表中，保持 100% 透明可追溯。

### Q2：为什么 `verify` 通过后我只改了一行注释，`gate --stage S5` 就报 `STALE REPORT`？
这是刻意设计的防作弊机制。AI 经常在“跑完测试”之后顺手再改两行“看似无害”的代码，结果引入语法错误或逻辑回退却还拿着旧日志报喜。只要代码变更导致 `HEAD` 或工作区指纹变化，旧报告立刻作废，重新跑一次 `solo-sop verify` 即可。

### Q3：高风险需求的 `L4` 独立视角验收（Fresh-Context UAT）具体怎么做？
当 `profile.json` 为 `high` 或 `critical` 风险时，`S5` 要求不能由写代码的同一个长上下文自卖自夸。新开一个干净会话（或派一个独立审查子 Agent），只让它看 `01-req.md`、`05-verify-report.json` 和 `git diff`，逐条核对 AC 后写入 `.sop/current/05-uat-signoff.md`，包含以下两行即可通过门禁：
```markdown
STATUS: APPROVED
Run ID: <05-verify-report.json 中的精确 runId>
```

### Q4：如果临时要改一个设计清单外的公共文件，被 `S4` 的 `scope_guard` 拦住了怎么办？
两个选择：
1. 如果是 AI 顺手乱改的，直接 `git checkout -- <文件>` 撤销；
2. 如果业务上确实需要改它，先把它补充进 `.sop/current/03-design.md` 的 `Files:` 列表并说明原因，再重跑 `solo-sop gate --stage S4`。
