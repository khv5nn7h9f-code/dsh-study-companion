# dsh-study-companion

![version](https://img.shields.io/badge/version-0.2.0-blue) ![license](https://img.shields.io/badge/license-MIT-green) ![dsh](https://img.shields.io/badge/DSH-0.3.x-1B6B7A)

> ⚠️ npm 上已有他人注册的同名旧包（`dsh-study-companion@0.3.x`，与本项目无关）。本项目尚未发布 npm；未来发布时将改用不冲突的名称（如 `@scope/dsh-study-companion`）。**请勿从 npm 安装本插件**，请按 USAGE.md 使用分享包或本地路径安装。

一个 DeepSeek Harness（dsh）插件：把会话变成**学习/科研助手**。三个功能 = 插件详情页里的**三行**，每行一个独立开关（类似 dsh-plugin-wallpaper-engine 的多行结构）：

```
包含的组件  共 3 个
├─ 📚 学习模式（苏格拉底策略）   ● 运行中 [开关]
├─ 🗂 会话归档（Markdown 笔记）  ● 运行中 [开关]
└─ ⏱ 进度提醒                   ● 运行中 [开关]
```

**二开自 [dsh-progress-nudge](https://github.com/buaaflyaway/dsh-progress-nudge)**（MIT, © NedFlanders）——保留了它的事件挂钩骨架（`session/event` 观察 + `agent/pre-step` 注入 + `agent/turn-stopping` 收尾），拆成三行并换上了学习场景的能力。

## 三行功能

### 行 1 · 学习模式（苏格拉底策略）— `study-mode`

开启后，**每一轮的第一个模型请求**会前置一条教学策略消息：

- 先确认提问者的当前理解与真实目标；
- 用启发式问题和分步提示引导推导，不直接甩最终答案/完整代码；
- 只在关键卡点给最小示例；把关键一步留给学习者完成；
- 最后用一个简短的检验问题确认掌握。

每轮只注入一次（同轮的工具循环、续跑步骤不会重复）。策略文案可完全自定义；对话里说"直接给答案"即可临时跳出。

### 行 2 · 会话归档（Markdown 笔记）— `study-archive`

开启并配置目录后（例如 Obsidian vault 里的一个文件夹），**每轮结束时**把本轮的提问与回答要点归档。归档粒度可自选（`archiveMode`）：

- **每个会话一个文件**（默认，`session`）：同会话的所有轮次追加进同一个 md，文件内按 `## 轮次 N` 分节、提问编号跨轮延续；文件名 = `<会话id>.md`。每轮追加即落盘，尾部隐形标记保证 App 重启后不会重复追加；旧内容永不改写。
- **每轮一个文件**（`turn`）：一问一答一个 `YYYY-MM-DD-<会话>-turn<N>.md`，历史快照不可变；续跑补充以 `-rK` 修订文件追加。

两种模式共用：

- 纯记录、不额外调用模型；**可选 AI 摘要**：开启后每轮归档时额外调用一次模型，把本轮内容浓缩成 3-5 条学习要点，追加在笔记末尾（`### AI 摘要` 小节；消耗少量 token，失败只记日志）；
- **只记录真实用户输入**：Harness 注入的运行时上下文、时间采样以及本插件自己的策略/提醒消息都会被过滤（按会话日志的结构化 `source.kind === 'user'` 判断，旧日志按文本特征兜底）；
- 写入失败只记日志，永远不会打断正在进行的对话；
- 设置页的「测试写入」按钮通过本行的 `/study-archive/test-archive` 探测路由验证目录可用性；
- 切换粒度只影响之后的轮次，已有文件不会被改动或删除。

### 行 3 · 进度提醒 — `study-reminder`

模型连续多轮只调用工具、不输出任何文字时（默认阈值 20 轮），在下一次模型请求前注入一条提醒：只汇报**新增**进展、不重复上一次的汇报；如果汇报只有文字（会把本轮结束），还会补一条 steering 让任务继续跑一个 step。

## 安装

> 📖 **文档索引**：[USAGE.md](USAGE.md)（安装与排错）· [docs/用户手册.md](docs/用户手册.md)（面向使用者的完整手册）· [docs/PRD.md](docs/PRD.md)（产品需求文档）

```
dsh plugin add link:/path/to/dsh-study-companion
```

要求 DSH `>=0.3.0-rc.1 <0.4.0-0`、Node ≥ 20。安装后默认三行全部启用。

## 开关与配置

- **功能开关**：插件详情页（插件页 → 学习模式）"包含的组件"里每行一个开关，即关即生效（行卸载即回滚）；
- **参数配置**：详情页描述下方的配置面板（或 设置 → 学习模式），保存一次写入三行：
  - 学习行：策略文案；
  - 归档行：归档粒度（每会话一文件 / 每轮一文件）、AI 摘要开关（每轮额外一次模型调用，消耗少量 token）、归档目录（绝对路径，自动创建）、测试写入；
  - 提醒行：阈值、文案、重复提醒、汇报后续跑；
  - 共享：语言、作用范围（subagent / Agent Teams）。
- 也可以在 profile 的 `cordis.patch.yml` 里按行 id（`study-mode` / `study-archive` / `study-reminder`）覆盖。

**旧配置迁移**：从单行版升级上来的 profile，旧值还留在 `study-mode` 行的遗留字段里——配置面板会检测到并显示「一键迁移旧配置」按钮，点一下自动分发到三行。

## 归档笔记长什么样

**会话模式（默认）**——一个会话一个文件，轮次在文件内追加：

```markdown
# 学习笔记 · 2026-12-19

- 会话: `session-81b9`
- 创建时间: 2026-12-19T13:52:00

## 轮次 1

## 提问 1

解释一下 SSE 和 WebSocket 的取舍。

## 回答要点 1

要点一：单向推送用 SSE。要点二：双向交互用 WebSocket。

## 轮次 2

## 提问 2
……
```

**每轮模式**——一问一答一个文件（`2026-12-19-arch-demo1-turn1.md`），头部多一行 `归档时间`。

## 仓库结构

```
dsh-study-companion/
├─ index.js               行1：学习模式（策略注入）
├─ client.js              浏览器半边（详情页面板 + 设置页，编辑三行配置）
├─ cordis.patch.yml       insert 三行
└─ packages/
   ├─ archive/            行2：dsh-study-companion-archive（归档 + 探测路由）
   └─ reminder/           行3：dsh-study-companion-reminder（进度提醒）
```

三个子包各自带 `package.json + locale + icon`（详情页行标题/描述/图标的来源），且**零主包依赖**（subpackage purity，同 wallpaper-engine 纪律）。主包通过 `file:` 依赖引用子包；发布 npm 时改为版本号即可。

## 开发

```sh
npm install --no-save --registry=https://registry.npmmirror.com \
  @deepseek-ai/dsh-llm @deepseek-ai/schemastery   # peer 依赖（仅跑测试需要）
pnpm install                                        # 建立子包符号链接（行解析需要）
node scripts/pack-share.mjs                         # 打出可分享的 zip（解压即用）
node test/smoke.mjs                                 # 离线冒烟测试（三包全量）
```

测试通过 fake Context 驱动真实的事件监听器，无需运行 DSH。本地装载到 profile 开发用 `link:`（见 USAGE.md）。

## 致谢与许可

- 骨架与进度提醒功能来自 [dsh-progress-nudge](https://github.com/buaaflyaway/dsh-progress-nudge)，MIT License，Copyright (c) NedFlanders。
- 多行拆分结构参考 dsh-plugin-wallpaper-engine 的 BUNDLE-SPLIT 实践。
- 本项目的修改部分同样以 MIT 发布。

## 已知边界

- 归档是**确定性记录**而非摘要：想要摘要，让模型在会话里自己生成，或后续版本再挂一个可选的摘要步骤。
- 发布到 npm 需要同时发布三个包（主包 dependencies 指向子包版本）；本地 `link:` 开发不受影响。
- 任何注入型插件都会改变模型行为：学习模式下模型回答会更"绕"，需要快速拿答案时说"直接给答案"或关掉对应行开关。
