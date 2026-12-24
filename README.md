# SoloSOP (`solo-sop-kit`)

![Node](https://img.shields.io/badge/Node-%3E%3D18-339933?logo=node.js&logoColor=white)
![Zero Dependencies](https://img.shields.io/badge/dependencies-0-2563EB)
![License](https://img.shields.io/badge/license-MIT-0F172A)
![Tests](https://img.shields.io/badge/tests-14%20passed-22C55E)
![Cross-Tool](https://img.shields.io/badge/hosts-Antigravity%20%7C%20Claude%20%7C%20Codex%20%7C%20Cursor%20%7C%20Copilot-7C3AED)

> **让 AI 按成熟软件工程 SOP 研发与测试，拒绝“玩具代码”。**
>
> Zero-dependency **Adaptive S0–S7 V-Model SDLC**, **Anti-Cheat Verification Gate CLI**, **Cross-History Root-Cause Triage**, and **Multi-Host Agent Skills / Plugin Kit** for solo developers.

[2 步上手](#-2-步上手你只需敲这-2-行) · [日常怎么用](#-日常怎么交互你只说人话ai-跑流水线) · [工具兼容矩阵](#-多工具兼容矩阵) · [S0–S7 架构](#-传统周期对齐s0-自适应裁剪--s1s7-v-模型) · [命令分类速查](#-cli-命令按场景分类速查) · [完整使用手册](docs/USAGE.md) · [架构与需求文档](docs/ARCHITECTURE.md)

---

## 一、为什么需要 SoloSOP？

| 常见问题（纯聊天 Vibe Coding） | SoloSOP 怎么解决（硬门禁 + 外置记忆） |
| :--- | :--- |
| 需求全在聊天里，聊长了 AI 就失忆、乱改需求 | **S0/S1 契约落盘**：自动从需求文档生成风险画像与可测验收标准（`REQ/AC`），锁定 `specSha256` 防止需求漂移 |
| AI 偷懒加 `.skip`、写 0 断言空测、自 Mock 假绿、贴旧日志谎称通过 | **S5 反作弊硬门禁**：整分支 `merge-base` 扫描 8 类作弊模式 + `HEAD/工作区` 复合指纹（改 1 字节旧报告立刻作废） |
| 改功能 B 悄悄改炸老功能 A，顺手乱重构无关文件 | **S4 范围守卫 + 回归基线锁**：越界改设计外文件直接拦截；历史已验收 AC 永久锁进 `.sop/regression-baseline.json` |
| 线上出 Bug 后 AI 盲猜打补丁，同类问题反复复发 | **S7 跨历史双向溯源**：1 条命令重建 `REQ→ADR→TASK→Commit→验证快照`，同时定位**根因引入阶段 + 测试漏检阶段** |
| 换个 AI 工具（如 Claude 切 Codex / Cursor）规范全失效 | **三层解耦跨工具内核**：`标准 SKILL.md` + `AGENTS.md` + 零依赖 CLI，换任何工具打开仓库无缝接力 |

---

## 二、2 步上手（你只需敲这 2 行）

> **前置要求**：Node.js >= 18、Git（零 npm 第三方依赖，支持 macOS / Linux / Windows）。

### 第 1 步：全局安装（每台电脑只装一次）
```bash
npx --yes github:youhuayiyouguo/solo-sop-kit install --target auto --scope global --link-bin
```
这条命令会自动完成 3 件事：
1. 自动探测你电脑上已安装的 AI 工具（Antigravity / Claude Code / Codex / Cursor / Copilot）并装好 6 个技能或插件；
2. 将自包含运行时永久复制到 `~/.solo-sop/runtime/`（**即使 `npx` 清空临时缓存也永久可用**）；
3. 生成跨平台全局 `solo-sop` 命令（同时生成 POSIX 脚本与 Windows `.cmd`）。

<details>
<summary>备用安装方式（git clone / 指定工具 / PATH 配置 / 升级方法）</summary>

```bash
# 指定工具或全量安装（支持 auto, all, antigravity, claude, cursor, codex, copilot, agents）
npx --yes github:youhuayiyouguo/solo-sop-kit install --target all --scope global --link-bin

# 备用：源码克隆安装（装完后即使删除克隆目录，solo-sop 依然永久有效）
git clone https://github.com/youhuayiyouguo/solo-sop-kit.git && cd solo-sop-kit
node ./bin/solo-sop.mjs install --target auto --scope global --link-bin

# 升级到最新版：直接重新执行第 1 步的 npx 命令即可覆盖更新
```

若安装提示目录不在 `PATH`：
- **macOS / Linux**：`echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc && source ~/.zshrc`
- **Windows (PowerShell)**：`[Environment]::SetEnvironmentVariable("Path", $env:Path + ";$HOME\.solo-sop\bin", "User")`

</details>

### 第 2 步：在你的业务项目里初始化（每个项目只做一次）
```bash
cd /path/to/your-project
solo-sop init --hooks
```
自动识别 Node / Python / Go / Rust 技术栈，生成 `.sop/config.json`、`AGENTS.md` 与 Git `pre-push` 硬门禁。

---

## 三、日常怎么交互？（你只说人话，AI 跑流水线）

装好之后，**日常开发不需要你手动敲那一堆 CLI 命令**——那些命令是给 AI 自动执行、并由退出码硬卡住 AI 不让它糊弄你的。

1. **丢需求（你只说第 1 句）**
   > “按 SoloSOP 流程做一下 `docs/prd.md` 里的会员支付功能。”
   - AI 自动运行 `solo-sop profile` → 拆出 `REQ / AC` 与高风险架构方案 → 你花 1 分钟确认边界无误即可开工。
2. **AI 隔离开发与自验（自动过门禁）**
   - AI 自动切独立分支 → 写带 `[AC-xxx.y]` 标签的测试 → 写代码 → 跑 `solo-sop verify --strict`。
   - 一旦出现 `.skip`、0 断言空测、越界乱改文件、或验证后又手贱改代码，门禁返回退出码 `1` 直接打回，AI 必须修到全绿才交给你。
3. **收货归档（你只说第 2 句）**
   > “验证报告没问题，合入并归档。”
   - AI 过 `S6` 并运行 `solo-sop archive`，自动把已验证 AC 永久锁进历史回归基线，清空 `current/` 迎接下一个迭代。
4. **出 Bug 溯源（你只说第 3 句）**
   > “线上支付重试扣了两次款，用 sop-triage 查一下。”
   - AI 禁止盲修，先跨历史归档跑 `solo-sop triage` 定位**根因引入阶段 + 测试漏检阶段**，再走 `record-red` 先红后绿双修复闭环。

---

## 四、多工具兼容矩阵

| AI 工具 | 安装目标参数 | 集成方式 | 跨工具无缝接力 |
| :--- | :--- | :--- | :--- |
| **Antigravity** | `antigravity` | 自包含完整插件包（`plugin.json` + 6 Skills + `AGENTS.md` + 内置 CLI） | ✅ 共享 `.sop/` 与 `AGENTS.md` |
| **Claude Code** | `claude` | 6 个标准 `SKILL.md`（同步至 `.claude/skills/`，附 `.claude-plugin` 清单） | ✅ 共享 `.sop/` 与 `AGENTS.md` |
| **OpenAI Codex** | `codex` | 6 个标准 `SKILL.md`（同步至 `.codex/skills/`，原生读 `AGENTS.md`） | ✅ 共享 `.sop/` 与 `AGENTS.md` |
| **Cursor** | `cursor` | 6 个标准 `SKILL.md`（同步至 `.cursor/skills/`） | ✅ 共享 `.sop/` 与 `AGENTS.md` |
| **GitHub Copilot** | `copilot` | 6 个标准 `SKILL.md`（同步至 `.github/skills/` 或 `~/.copilot/skills/`） | ✅ 共享 `.sop/` 与 `AGENTS.md` |
| **Orca / 其他 Agent** | `agents` | 通用 `.agents/skills/` + 仓库 `AGENTS.md` + 全局 `solo-sop` 命令 | ✅ 只要能读文件+跑终端即 100% 生效 |

---

## 五、传统周期对齐：S0 自适应裁剪 + S1–S7 V 模型

```text
  S0 需求文档自动画像 (自动剥离“非目标/不做”否定句 -> 动态决定必选阶段与测试层)
                         │
  S1 需求分析 (REQ/AC) ───────────────────────────────▶ S5-L4 独立视角验收 (UAT)
         │                                                      ▲
  S2 架构契约 (ARCH/ADR) ─────────────────────────▶ S5-L3 真实运行态 / E2E
         │                                                      ▲
  S3 详细设计 (DESIGN/TASK) ──────────────────▶ S5-L2 单元 + 集成 + 领域负向测
         │                                                      ▲
  S4 隔离编码 (Branch + Red→Green) ───────▶ S5-L1 静态构建 + 整分支反作弊审计
                                                                │
                                        S6 发布门禁与归档锁基线 ◀┘
                                                │
                                        S7 跨历史双向溯源 & SOP 自检复盘 (retro)
```

### S0 需求自动适配轨道示例
- **低风险快轨**（改文案 / 错别字 / 样式微调）：自动跳过 `S2/S3`，走 `S1 → S4 → S5 → S6`，几分钟交付；
- **修 Bug 轨道**（`bugfix`）：自动强制激活 `record-red` 失败先行证明 + `S7` 回归固化；
- **高风险全周期**（涉及鉴权/支付、数据库迁移、外部 API、并发、隐私安全）：自动升格 `high/critical`，强制开启 `S2` 架构与回滚设计、`L2` 领域负向/幂等测试、`L3` E2E、`L4` 独立上下文 UAT 签核。

---

## 六、6 个标准 Agent Skills（按生命周期分类）

| 阶段 | Skill 名称 | 核心职责 |
| :--- | :--- | :--- |
| **需求立项** (`S0`–`S1`) | [`sop-intake`](skills/sop-intake/SKILL.md) | 解析需求文档生成风险画像，沉淀 `REQ-xxx` / `AC-xxx.y` 与明确非目标 |
| **架构设计** (`S2`–`S3`) | [`sop-architect`](skills/sop-architect/SKILL.md) | 架构决策 `ADR-xxx`、高风险域设计、任务切片与 V 模型 AC↔测试矩阵 |
| **编码实现** (`S4`) | [`sop-build`](skills/sop-build/SKILL.md) | 分支/Worktree 隔离、`record-red` 失败先行、范围守卫与带 ID 提交 |
| **测试验证** (`S5`) | [`sop-verify`](skills/sop-verify/SKILL.md) | 四层验证执行、整分支反作弊审计、追踪矩阵与独立上下文 L4 UAT 签核 |
| **发布归档** (`S6`) | [`sop-ship`](skills/sop-ship/SKILL.md) | 干净树校验、高风险发版烟测单、归档并锁定永久回归基线 |
| **排障复盘** (`S7`) | [`sop-triage`](skills/sop-triage/SKILL.md) | 禁止盲修，跨历史归档重建证据链，定位引入/漏检阶段并强制双修复 |

---

## 七、CLI 命令按场景分类速查

> 所有命令均支持 `--json`（机器/Agent 友好）与 `--cwd <目录>`；退出码约定：`0` = 通过，`1` = 门禁拦截，`2` = 参数/配置错误。

### 1. 安装与项目接入（人执行，一次性）
| 命令 | 作用 |
| :--- | :--- |
| `solo-sop install` | 多宿主一键安装（`--target auto\|all\|... --scope global\|project --link-bin`） |
| `solo-sop doctor` | 套件自检（Node/Git、6 个 Skill、双插件清单、全局 PATH、本机宿主探测） |
| `solo-sop init` | 业务仓库初始化 `.sop/`、`AGENTS.md` 与 Git `pre-push` 硬门禁（`--hooks`） |

### 2. 日常研发与测试门禁（AI 自动执行，S0–S5）
| 命令 | 作用 | 硬约束保障 |
| :--- | :--- | :--- |
| `solo-sop profile` | S0 需求文档解析与风险定级 | 自动剔除否定句/非目标；`specSha256` 检测需求漂移；风险只升不降 |
| `solo-sop gate` | S1–S6 阶段准出门禁 | 缺 AC、缺 ADR、越界改文件（Scope Guard）、陈旧报告一律拦截 |
| `solo-sop record-red` | 录制失败先行（Failure-First）证据 | 测试若退出码为 `0`（没复现失败）直接 **REJECT** |
| `solo-sop verify` | 执行 L1–L3 命令 + `diff-audit` + `trace` + 基线校验 | 强绑定 `HEAD` + 工作区复合指纹，改 1 字节旧报告立刻作废 |
| `solo-sop diff-audit` | 反 AI 测试作弊审计（默认 `merge-base` 整分支） | 拦截 `.skip/.only`、0 断言 AC 空测、自 Mock、假/删断言、`@ts-ignore`、空 `catch`、密钥 |
| `solo-sop trace` | 构建 V 模型双向追踪矩阵 | 自动核对 `REQ → AC → ADR → TASK → Commit → [AC-xxx.y] 测试代码` |

### 3. 发版归档与历史回归锁（S6 & 多迭代）
| 命令 | 作用 |
| :--- | :--- |
| `solo-sop archive` | 归档 `.sop/current/` 到 `.sop/archive/`、锁定回归基线并清空 `current/` |
| `solo-sop baseline` | 手动校验或锁定历史回归基线（`baseline check` / `baseline lock`） |

### 4. 故障溯源与 SOP 自检进化（S7 & 元复盘）
| 命令 | 作用 |
| :--- | :--- |
| `solo-sop triage` | 跨 `current` + 全部 `archive/*` 重建证据链，输出引入节点 + 漏检节点 + `INC-xxx.md` |
| `solo-sop retro` | 汇总 `.sop/metrics/events.jsonl`、豁免热点与故障逃逸，直指 SoloSOP 哪一步需要更新 |

---

## 八、仓库结构与完整文档

```text
solo-sop-kit/
├── bin/solo-sop.mjs            # 零依赖 CLI 统一入口（13 个命令）
├── src/                        # 核心规则、门禁、反作弊、追踪、归档、溯源、自检引擎
├── skills/                     # 6 个符合开放标准的 Agent Skills (SKILL.md)
├── rules/AGENTS.md             # 通用 Agent 入口协议
├── plugin.json                 # Antigravity 插件清单
├── .claude-plugin/plugin.json  # Claude Code 插件清单
├── docs/                       # 完整使用手册 & 架构与需求规格文档
└── tests/                      # 14 项单元、对抗与真实 Git 全周期端到端测试
```

- 📖 **[完整使用文档（docs/USAGE.md）](docs/USAGE.md)**：Node / Python / Go 多栈配置模板、日常交互详解、跨工具接力与 FAQ
- 📐 **[架构与需求规格文档（docs/ARCHITECTURE.md）](docs/ARCHITECTURE.md)**：REQ-001~009 规格、`.sop/` 数据契约、ADR-001~005 决策与路线图

### 运行套件自测
```bash
npm test && npm run doctor
```

## License

[MIT](LICENSE)
