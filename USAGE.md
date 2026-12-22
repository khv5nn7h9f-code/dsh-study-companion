# dsh-study-companion 安装与使用指南

适用三种运行形态：**桌面 App**（DeepSeek Harness.app）、**Web 版**（浏览器访问）、**CLI**（命令行）。三者配置方法一致，安装入口不同。

> 当前插件尚未发布到 npm，三种形态都用**本地路径安装**（`link:` 方式，不改文件名、不复制，你在工作区改代码重启/重载即生效）。发布到 npm 后，把路径换成包名 `dsh-study-companion` 即可。

---

## 0. 前置条件

| 项目 | 要求 | 检查方法 |
|---|---|---|
| DSH 内核版本 | `>=0.3.0-rc.1 <0.4.0-0` | 桌面 App 关于页 / `dsh --version` |
| 插件目录 | `/Users/you/code/dsh-study-companion` | `ls package.json` 存在即可 |
| 归档目录（可选） | 任意绝对路径文件夹，如 Obsidian vault | 提前建好，也可以用插件设置里的路径直接让它自动创建 |

---

## 1. 桌面 App 安装（你截图的界面）

1. 打开 **DeepSeek Harness** → 左侧栏点 **插件**；
2. 点右上角 **「＋ 添加插件」**；
3. 在弹出的安装框里填入本地路径（选"本地目录/路径"来源）：

   ```
   /Users/you/code/dsh-study-companion
   ```

   （也支持 `link:` 前缀写法：`link:/Users/you/code/dsh-study-companion`）
4. 确认安装。App 会：预检版本兼容 → 用内置 pnpm 装入桌面 profile（`~/.dsh/profiles/desktop`）→ 校验 bundle 声明 → 默认启用；
5. **注意：桌面版与命令行版各自管理插件**。给桌面 App 装插件，必须走这个界面；不要用你自己装的 `dsh` CLI 去动桌面 profile（两边共享数据但插件包、激活状态独立）。
6. 如果提示 **「重启后生效」**（桌面 profile 默认无 HMR）：完全退出 App（⌘Q）再打开即可。

### 启用与配置（桌面 App 内）

> 自 0.2.0 三行拆分版起，**功能开关在插件详情页**（插件页 → 点「学习模式」→ "包含的组件"三行，每行一个开关），参数在配置面板里编辑。

1. 插件页看到 **学习模式**（带新图标）且开关为开；
2. 点进详情页，确认"包含的组件"里三行（学习模式 / 会话归档 / 进度提醒）开关都是开的；不需要的功能直接关那一行；
3. 详情页描述下方的**配置面板**（或 设置 → 学习模式）：填归档目录（如 `/Users/you/Documents/obsidian-vault/DSH 笔记`）、调阈值文案；
4. 点 **保存**（设置页改动保存后宿主热重载，一般无需重启）；
5. **验证目录**：点归档分组里的 **「测试写入」** 按钮——目录可用时显示绿色路径，Finder 里立刻能看到 `study-archive-probe.md` 测试笔记；失败会显示具体原因（权限/路径问题），改完记得**先保存再测试**。

**旧版升级**：如果之前装过单行版（0.1.x），配置面板会显示「一键迁移旧配置」按钮，点一下把旧值分发到三行。

---

## 2. Web 版安装

1. 启动 Web 版：

   ```sh
   npx @deepseek-ai/dsh web        # 浏览器自动打开 http://127.0.0.1:3080
   ```

   或从源码：`pnpm install && pnpm run build && pnpm dsh web`
2. 左侧边栏 → **插件** 页 → **添加插件** → 填同一个本地路径；
3. Web profile 默认开了 **HMR**：安装、启停、改配置大多即时生效，不需要重启；遇到 `restart-required` 提示时重启 `dsh web` 进程即可。
4. 配置方法与桌面版相同（设置 → 学习模式）。

> ℹ️ 版本提醒：本插件兼容 DSH 0.3.x（`>=0.3.0-rc.1 <0.4.0-0`），已在 0.3.0-rc.4 上真机验证。`npx` 若拉到 0.4.x 及更新的内核，会被版本准入拒绝——届时等插件适配新内核，或在 profile 的 `compatibility.json` 里显式豁免（插件页会引导，需自担风险确认）。

---

## 3. CLI 安装

```sh
# 列出已有插件
dsh plugin list

# 本地路径安装（装入指定 profile，如 web）
dsh plugin add --profile web /Users/you/code/dsh-study-companion

# 或 link 写法
dsh plugin add --profile web link:/Users/you/code/dsh-study-companion

# 启用 / 停用
dsh plugin enable  --profile web study-mode
dsh plugin disable --profile web study-mode

# 查看最终合成配置（确认三行都进了树）
dsh --profile web --dump-config | grep -B 2 -A 12 "study-mode\|study-archive\|study-reminder"

# 卸载
dsh plugin remove --profile web dsh-study-companion
```

无 HMR 的 profile，改完配置重启该 profile 进程生效。

---

## 4. 安装后验证（三步）

1. **插件页**：出现「学习模式」条目，图标 + 本地化描述正常显示；
2. **设置页**：出现「学习模式」分区，能打开两个开关；
3. **归档落盘**：开一个新会话，开启学习模式问一个问题（比如"什么是闭包？"），等本轮结束，检查归档目录里生成了形如 `2026-12-19-<会话id>-turn1.md` 的笔记，内容包含你的提问和回答要点。

三步都过 = 全链路（宿主加载 → 事件挂钩 → 注入 → 归档写盘 → 设置页通信）都通了。

## 5. 日常使用

> 💡 **归档目录可以直接在插件详情页设置**：插件页 → 点「学习模式」进详情页 → 描述下方的配置面板里就有归档开关、目录输入框、「测试写入」按钮和保存——不用去设置页找。设置 → 学习模式 页面保留同一份配置，两处入口等价。

- **学习模式开着**：提问会得到引导式教学（先确认理解、逐步提示、不直接给答案）。想要它直接给答案，在对话里说"直接给答案"，或在设置里临时关掉开关；
- **归档开着**：每轮结束自动写一条笔记到你的笔记库；同一个轮次若因"续跑"产生补充内容，会追加 `-r1` 修订笔记，不丢内容；
- **进度提醒**（继承自上游）：长任务模型闷头跑工具时自动要求它汇报进展，无需配置。

## 6. 更新与卸载

- **更新代码后**：插件是 `link:` 安装，工作区里的改动就是已安装的插件。桌面 App 重启 / Web 重启 / CLI 重启进程即加载新代码；
- **发布到 npm 后**：插件页会显示可更新版本，一键更新（先卸旧版再装新版）；
- **卸载**：插件页里「移除」/ CLI `dsh plugin remove`。归档出的笔记是普通文件，卸载插件不会删除它们。

## 7. 故障排查

| 现象 | 原因与处理 |
|---|---|
| 插件页里条目显示「未运行」或加载错误 | 看插件详情里的诊断信息；多数是 DSH 版本不兼容（见下条） |
| 安装被拒：版本不兼容 | 插件要求 `dsh >=0.2.0-rc.2 <0.3.0-0`。确认内核版本；确要强装走 `compatibility.json` 豁免（自担风险） |
| 改了设置没生效 | 无 HMR 的 profile 需要重启；桌面 App ⌘Q 后重开 |
| 设置页出现「插件未加载，无法配置」 | 宿主半边没起来，先解决插件页的加载错误 |
| 归档目录没生成笔记 | ① 设置页点「测试写入」看结果——这是最快的定位方式；② 确认详情页「会话归档」行开关已开且目录以 `/` 开头；③ 确认会话里本轮真的结束了（turn-stopping 才触发）；④ 看日志有无 `study-archive: archiving ... failed` 警告 |
| 学习模式感觉"回答变绕了" | 这是策略生效的正常表现；要快答就在对话里说"直接给答案"或关掉开关 |
| CLI 装了但桌面 App 里看不到 | 两边 profile 独立。桌面 App 的插件只认它自己界面装的（见 §1 第 5 条） |

---

## 附：分发给他人

**方式 A：分享包（最快，适合发给朋友）**

```sh
cd dsh-study-companion && node scripts/pack-share.mjs
# 产物：上级目录的 dsh-study-companion-<版本>.zip（约 126KB）
```

把 zip 发给对方，对方只需：**解压到固定位置 → DSH 插件页「添加插件」指向解压目录 → 重启**。零依赖零联网——两个子包以真实目录随包携带（`node_modules/` 内），收包人不需要 Node 或 pnpm。

**方式 B：Git 仓库 / npm 发布（适合公开分享）**

推到 GitHub 后，对方可在插件页添加 Git 地址安装；正式分发建议发布 npm（主包 dependencies 的 `file:` 改为子包版本号）。二者都需要时再做。

---

## 附：开发循环速查

```sh
cd /Users/you/code/dsh-study-companion
npm install --no-save --registry=https://registry.npmmirror.com \
  @deepseek-ai/dsh-llm @deepseek-ai/schemastery   # 仅跑测试需要
node test/smoke.mjs                                # 离线冒烟测试（30 组断言）
```

改代码 → 重启对应形态的 DSH → 观察 `--dump-config` 与日志中的 `study-mode:` 前缀行。
