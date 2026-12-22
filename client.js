/**
 * dsh-study-companion — browser half.
 *
 * One panel, three configuration rows. Since the split, the host side is
 * three independently toggleable plugin rows (study-mode / study-archive /
 * study-reminder), each with its own configuration namespace; the feature
 * enable/disable lives in the per-row switches on the Plugins detail page,
 * while this panel edits only parameters (texts, archive directory,
 * thresholds) and the shared scope/language settings — written to all three
 * rows on save.
 *
 * The panel registers twice: as a Settings → 学习模式 section and as the
 * bundle configuration on the plugin detail page (`plugins.bundle.config`,
 * keyed by the bundle's package name) — the page renders it between the
 * description and the component rows.
 *
 * A one-click migration moves values written by the pre-split single-row
 * configuration (they still sit as legacy fields in the study-mode row) into
 * the three new rows.
 *
 * Everything here is plain JavaScript: the bundle self-registers through
 * `window.__ModuleLoader__.load`, requires only `react` (a platform seed),
 * and styles itself with `--dsw-alias-*` theme tokens so light/dark switch
 * with the host.
 *
 * Structure adapted from dsh-progress-nudge (MIT, © NedFlanders).
 *
 * @module dsh-study-companion/client
 */
window.__ModuleLoader__.load({
  id: 'dsh-study-companion',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const h = React.createElement

    /** Copy for the settings page, keyed by the shared `language` setting. */
    const DICTIONARIES = {
      en: {
        title: 'Study mode',
        description:
          'Three toggleable rows: the Socratic study policy, per-turn Markdown archiving, and the progress reminder. The row switches live on the Plugins detail page; this panel edits parameters.',
        migrateBanner:
          'Legacy single-row settings detected (from before the three-row split). One click moves your saved values into the three rows.',
        migrate: 'Migrate legacy settings',
        migrating: 'Migrating…',
        migrated: 'Migrated. The legacy fields stay harmlessly in the old row; switches now live on the detail page.',
        migrateFailed: 'Migration failed: ',
        studyText: 'Study policy text',
        studyTextHint:
          'Leave empty to use the built-in policy of the selected language (shown as the placeholder).',
        archiveEnabledHint:
          'Enable the study-archive row on the plugin detail page; archiving runs whenever that row is on and a directory is set.',
        archiveMode: 'Archive granularity',
        modeSession: 'One file per conversation',
        modeTurn: 'One file per turn',
        archiveModeHint:
          'session: every turn appends into the conversation\'s single md (a tail marker makes restarts safe). turn: one immutable md per turn with the turn number. Switching only affects future turns; existing files are never touched.',
        aiSummary: 'AI summary (per turn, uses tokens)',
        aiSummaryHint:
          'After each turn is archived, one extra model call condenses it into 3-5 study takeaways appended to the note. Costs a few tokens per turn; failures are logged and never affect the note itself.',
        archiveDir: 'Archive directory',
        archiveDirHint:
          'Absolute path of the target folder, e.g. a folder inside your Obsidian vault. Notes are skipped while empty.',
        threshold: 'Reminder threshold',
        thresholdHint:
          'How many consecutive tool-only rounds (no assistant text) trigger one progress reminder. Default 20.',
        text: 'Reminder text',
        textHint:
          'Use {n} for the current silent-round count and {last} for the excerpt of the previous report; a line containing {last} is dropped while no report exists. Leave empty to use the built-in text of the selected language (shown as the placeholder).',
        language: 'Language',
        languageHint: 'Applies to all three rows: the injected texts, the archive labels, and this page.',
        repeat: 'Repeat while the model stays silent',
        repeatHint: 'Remind again after every further threshold of silent rounds.',
        continueAfterReport: 'Continue the task after the report',
        continueAfterReportHint:
          'A report with no tool call would end the turn. When on, the reminder row steers one more step so the task keeps going.',
        includeSubagents: 'Apply to subagent sessions',
        includeSubagentsHint: 'Subagent output is reported by its parent; writing to all three rows on save.',
        teamScope: 'Agent Teams scope',
        teamScopeHint:
          'Takes effect only when Agent Teams is enabled: Lead applies policy, archives and reminders only for the Lead and standalone agents; All includes team members.',
        teamLead: 'Lead only',
        teamAll: 'All agents',
        save: 'Save',
        saving: 'Saving…',
        reset: 'Restore defaults',
        saved: 'Saved. Desktop applies it after the app restarts (⌘Q and reopen) if switches do not take effect at once.',
        saveFailed: 'The deployment rejected the values; nothing was changed.',
        loading: 'Loading…',
        unavailable: 'The study-mode rows are not loaded, so they cannot be configured right now. Missing: ',
        readOnly: 'This deployment stores settings read-only.',
        invalidThreshold: 'Enter a whole number of at least 1.',
        invalidArchiveDir: 'The archive directory should be an absolute path starting with / (or leave it empty).',
        testWrite: 'Test write',
        testing: 'Testing…',
        testOk: 'Directory works, probe note written: ',
        testFail: 'Write failed: ',
        testNotConfigured: 'Fill in and save the archive directory first.',
        testUnavailable: 'The host did not expose the probe route — is the study-archive row enabled on the detail page?',
        testSaveFirst: 'The probe tests the saved directory — click Save first if you just changed it.',
      },
      'zh-CN': {
        title: '学习模式',
        description:
          '三个独立开关的行：学习模式（苏格拉底策略）、会话归档（Markdown 笔记）、进度提醒。行开关在插件详情页上；本面板只编辑参数。',
        migrateBanner: '检测到拆分前的旧版单行配置（还存在学习模式行里）。点一下即可把已保存的值分发到三个新行。',
        migrate: '一键迁移旧配置',
        migrating: '迁移中…',
        migrated: '迁移完成。旧字段无害地留在原行；功能开关现在在详情页每行的开关上。',
        migrateFailed: '迁移失败：',
        studyText: '学习策略文案',
        studyTextHint: '留空时使用所选语言的内置策略（输入框里以占位提示展示）。',
        archiveEnabledHint:
          '在插件详情页启用「会话归档」行即可；该行开着且目录已填时归档自动运行。',
        archiveMode: '归档粒度',
        modeSession: '每个会话一个文件',
        modeTurn: '每轮一个文件',
        archiveModeHint:
          'session：一个会话的所有轮次追加进同一个 md（尾部标记保证重启不重复）；turn：一问一答一个 md，文件名带轮次号。切换只影响之后的轮次，已有文件不会被改动。',
        aiSummary: 'AI 摘要（每轮，消耗 token）',
        aiSummaryHint:
          '开启后每轮归档时额外调用一次模型生成本轮学习要点，追加在笔记末尾。会消耗少量 token；调用失败只记日志，不影响笔记本身。默认关闭。',
        archiveDir: '归档目录',
        archiveDirHint: '目标文件夹的绝对路径，例如 Obsidian vault 里的一个文件夹。留空时不归档。',
        threshold: '提醒间隔阈值',
        thresholdHint: '连续多少轮「只有工具调用、没有助手文本」后提醒一次。默认 20。',
        text: '提醒文案',
        textHint:
          '用 {n} 表示当前连续沉默轮数，{last} 表示上一次汇报的节选；含 {last} 的整行在没有上一次汇报时会被省略。留空时使用所选语言的内置文案（输入框里以占位提示展示）。',
        language: '语言',
        languageHint: '作用于全部三行：注入文案、归档笔记标签与这个设置页。',
        repeat: '模型继续沉默时重复提醒',
        repeatHint: '每再积累一个阈值轮数就再次提醒。',
        continueAfterReport: '汇报后接着完成任务',
        continueAfterReportHint:
          '只有文字、没有工具调用的汇报会让本轮结束。开启后提醒行会补一条提醒、把一个 step 接下去。',
        includeSubagents: '作用于子代理（subagent）会话',
        includeSubagentsHint: '子代理的产出由父代理转述；保存时会一并写入三行。',
        teamScope: '智能体团队范围',
        teamScopeHint:
          '仅在启用「智能体团队」时生效：仅 Lead 表示策略、归档与提醒只作用于 Lead 与独立智能体；所有智能体表示团队成员也包含在内。',
        teamLead: '仅 Lead',
        teamAll: '所有智能体',
        save: '保存',
        saving: '保存中…',
        reset: '恢复默认',
        saved: '已保存。桌面版若未立即生效，⌘Q 重启 App 即可。',
        saveFailed: '本部署拒绝了这些值，配置没有改变。',
        loading: '加载中…',
        unavailable: '学习模式的行未加载，暂时无法配置。缺少：',
        readOnly: '本部署的设置为只读。',
        invalidThreshold: '请填写不小于 1 的整数。',
        invalidArchiveDir: '归档目录应是以 / 开头的绝对路径（或留空）。',
        testWrite: '测试写入',
        testing: '测试中…',
        testOk: '目录可用，测试笔记已写入：',
        testFail: '写入失败：',
        testNotConfigured: '请先填写归档目录并保存。',
        testUnavailable: '宿主未提供探测路由——详情页的「会话归档」行是否已启用？',
        testSaveFirst: '探测的是已保存的目录——刚改过的话先点保存。',
      },
      'zh-TW': {
        title: '學習模式',
        description:
          '三個獨立開關的行：學習模式（蘇格拉底策略）、會話歸檔（Markdown 筆記）、進度提醒。行開關在插件詳情頁上；本面板只編輯參數。',
        migrateBanner: '偵測到拆分前的舊版單行設定（還存在學習模式行裡）。點一下即可把已儲存的值分發到三個新行。',
        migrate: '一鍵遷移舊設定',
        migrating: '遷移中…',
        migrated: '遷移完成。舊欄位無害地留在原行；功能開關現在在詳情頁每行的開關上。',
        migrateFailed: '遷移失敗：',
        studyText: '學習策略文案',
        studyTextHint: '留空時使用所選語言的內建策略（輸入框中以佔位提示展示）。',
        archiveEnabledHint: '在插件詳情頁啟用「會話歸檔」行即可；該行開著且目錄已填時歸檔自動執行。',
        archiveMode: '歸檔粒度',
        modeSession: '每個會話一個檔案',
        modeTurn: '每輪一個檔案',
        archiveModeHint:
          'session：一個會話的所有輪次追加進同一個 md（尾部標記保證重啟不重複）；turn：一問一答一個 md，檔名帶輪次號。切換只影響之後的輪次，已有檔案不會被改動。',
        aiSummary: 'AI 摘要（每輪，消耗 token）',
        aiSummaryHint:
          '開啟後每輪歸檔時額外呼叫一次模型生成本輪學習要點，附加在筆記末尾。會消耗少量 token；呼叫失敗只記日誌，不影響筆記本身。預設關閉。',
        archiveDir: '歸檔目錄',
        archiveDirHint: '目標資料夾的絕對路徑，例如 Obsidian vault 裡的一個資料夾。留空時不歸檔。',
        threshold: '提醒間隔閾值',
        thresholdHint: '連續多少輪「只有工具呼叫、沒有助手文字」後提醒一次。預設 20。',
        text: '提醒文案',
        textHint:
          '用 {n} 表示目前連續沉默輪數，{last} 表示上一次回報的節選；含 {last} 的整行在沒有上一次回報時會被省略。留空時使用所選語言的內建文案（輸入框中以佔位提示展示）。',
        language: '語言',
        languageHint: '作用於全部三行：注入文案、歸檔筆記標籤與這個設定頁。',
        repeat: '模型繼續沉默時重複提醒',
        repeatHint: '每再累積一個閾值輪數就再次提醒。',
        continueAfterReport: '回報後接著完成任務',
        continueAfterReportHint: '只有文字、沒有工具呼叫的回報會讓本輪結束。開啟後提醒行會補一條提醒、把一個 step 接下去。',
        includeSubagents: '作用於子代理（subagent）工作階段',
        includeSubagentsHint: '子代理的產出由父代理轉述；儲存時會一併寫入三行。',
        teamScope: '智慧體團隊範圍',
        teamScopeHint: '僅在啟用「智慧體團隊」時生效：僅 Lead 表示策略、歸檔與提醒只作用於 Lead 與獨立智慧體；所有智慧體表示團隊成員也包含在內。',
        teamLead: '僅 Lead',
        teamAll: '所有智慧體',
        save: '儲存',
        saving: '儲存中…',
        reset: '恢復預設',
        saved: '已儲存。桌面版若未立即生效，⌘Q 重啟 App 即可。',
        saveFailed: '本部署拒絕了這些值，設定沒有改變。',
        loading: '載入中…',
        unavailable: '學習模式的行未載入，暫時無法設定。缺少：',
        readOnly: '本部署的設定為唯讀。',
        invalidThreshold: '請填寫不小於 1 的整數。',
        invalidArchiveDir: '歸檔目錄應是以 / 開頭的絕對路徑（或留空）。',
        testWrite: '測試寫入',
        testing: '測試中…',
        testOk: '目錄可用，測試筆記已寫入：',
        testFail: '寫入失敗：',
        testNotConfigured: '請先填寫歸檔目錄並儲存。',
        testUnavailable: '宿主未提供探測路由——詳情頁的「會話歸檔」行是否已啟用？',
        testSaveFirst: '探測的是已儲存的目錄——剛改過的話先點儲存。',
      },
    }

    /** Built-in study policy per language; mirrors the Host for the placeholder. */
    const DEFAULT_STUDY_TEXTS = {
      'zh-CN':
        '【学习模式 · 来自 Harness 的自动策略，不是用户的新指令】\n从这一轮起进入学习模式：提问者正在学习或做研究，你的任务是帮助 TA 真正理解，而不是代替 TA 完成思考。\n请遵守以下策略：\n① 先确认：讲解之前，先弄清提问者的当前理解程度与真实目标；信息不足时先用一个提问确认。\n② 引导优先：用启发式问题和分步提示引导推导，不要第一步就给出最终答案、完整代码或整段结论。\n③ 最小示例：只在关键卡点给最小的示例或类比，并解释为什么这样做。\n④ 保留练习空间：可以给出框架与思路，把关键的一步留给提问者自己完成。\n⑤ 完成检验：在提问者看起来理解之后，用一个简短的检验问题确认掌握程度。\n仅当提问者明确要求「直接给答案」或「给出完整结果」时，才可以跳过以上策略。',
      'zh-TW':
        '【學習模式 · 來自 Harness 的自動策略，不是使用者的新指令】\n從這一輪起進入學習模式：提問者正在學習或做研究，你的任務是幫助 TA 真正理解，而不是代替 TA 完成思考。\n請遵守以下策略：\n① 先確認：講解之前，先弄清提問者的目前理解程度與真實目標；資訊不足時先用一個提問確認。\n② 引導優先：用啟發式問題和分步提示引導推導，不要第一步就給出最終答案、完整程式碼或整段結論。\n③ 最小示例：只在關鍵卡點給最小的示例或類比，並解釋為什麼這樣做。\n④ 保留練習空間：可以給出框架與思路，把關鍵的一步留給提問者自己完成。\n⑤ 完成檢驗：在提問者看起來理解之後，用一個簡短的檢驗問題確認掌握程度。\n僅當提問者明確要求「直接給答案」或「給出完整結果」時，才可以跳過以上策略。',
      en: '[Study mode — an automated Harness policy, not a new user instruction]\nStudy mode is on for this turn: the person asking is learning or doing research, and your job is to help them genuinely understand, not to think in their place.\nFollow this policy:\n1. Confirm first: before explaining, establish what they already know and what they actually need; ask one clarifying question when in doubt.\n2. Guide, do not hand over: lead the derivation with Socratic questions and stepwise hints; never open with the final answer, complete code, or a full conclusion.\n3. Minimal examples: give the smallest possible example or analogy only at the sticking point, and say why it works.\n4. Leave room to practise: give the frame and the approach, but leave the decisive step for them to complete.\n5. Check understanding: once they seem to follow, ask one short question that verifies mastery.\nSkip this policy only when they explicitly ask for "just give me the answer" or "the complete result".',
    }

    /** Built-in reminder text per language; mirrors the Host for the placeholder. */
    const DEFAULT_TEXTS = {
      'zh-CN':
        '【进度提醒 · 来自 Harness 的自动提醒，不是用户的新指令】\n你已连续 {n} 轮只调用工具、没有向用户输出任何文字，用户看不到你的执行情况。\n请用一两句话汇报「自上一次汇报之后的新增进展」：① 新增完成了什么；② 当前结果或关键发现；③ 接下来准备做什么。上一次汇报已经讲过的内容不要重复。\n【你上一次的汇报 · 约 {n} 轮前（下面这些内容不必再说）】{last}\n汇报完之后继续完成当前任务：该继续思考就继续思考，该调用工具就继续调用工具，不要停在这里，也不要等用户确认。',
      'zh-TW':
        '【進度提醒 · 來自 Harness 的自動提醒，不是使用者的新指令】\n你已連續 {n} 輪只呼叫工具、沒有向使用者輸出任何文字，使用者看不到你的執行情況。\n請用一兩句話回報「自上一次回報之後的新增進展」：① 新增完成了什麼；② 目前結果或關鍵發現；③ 接下來準備做什麼。上一次回報已經講過的內容不要重複。\n【你上一次的回報 · 約 {n} 輪前（下面這些內容不必再說）】{last}\n回報完之後繼續完成目前任務：該繼續思考就繼續思考，該呼叫工具就繼續呼叫工具，不要停在這裡，也不要等使用者確認。',
      en: '[Progress nudge — automated Harness reminder, not a new user instruction]\nYou have made {n} consecutive tool-call rounds without writing anything to the user, so the user cannot see what you are doing.\nReport the new progress since your last report in one or two sentences: (1) what you finished since then, (2) the current result or key finding, (3) what you will do next. Do not repeat what you already reported.\n[Your previous report · about {n} rounds ago (these points need no repeating)] {last}\nAfter that, continue completing the current task: keep thinking or keep calling tools as the work requires; do not stop here and do not wait for the user to confirm.',
    }

    /** Per-row namespace candidates in `settings.describe()`.
     *
     * No schema-based fallback on purpose: the study row's legacy shim fields
     * (archiveDir, threshold, …) would cross-match the other rows' fallback
     * fields and route updates to the wrong namespace. Row ids are stable.
     */
    const ROWS = {
      study: {
        candidates: ['study-mode', 'include:study-mode', 'dsh-study-companion'],
      },
      archive: {
        candidates: ['study-archive', 'include:study-archive', 'dsh-study-companion-archive'],
      },
      reminder: {
        candidates: ['study-reminder', 'include:study-reminder', 'dsh-study-companion-reminder'],
      },
    }

    /** Defaults the page shows before the first config is stored. */
    const DEFAULTS = {
      studyText: '',
      archiveMode: 'session',
      aiSummary: false,
      archiveDir: '',
      threshold: 20,
      repeat: true,
      continueAfterReport: true,
      includeSubagents: false,
      teamScope: 'lead',
      language: 'zh-CN',
      text: '',
    }

    /** Styles for the page; one scoped tag, removed with the plugin. */
    const CSS = [
      '.sm-section{display:flex;flex-direction:column;gap:14px;max-width:620px;padding:0 0 12px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px}',
      '.sm-head{display:flex;flex-direction:column;gap:6px}',
      '.sm-title{margin:0;font-size:16px;font-weight:600;line-height:24px}',
      '.sm-desc{margin:0;color:var(--dsw-alias-label-secondary)}',
      '.sm-banner{padding:10px 14px;border:1px solid var(--dsw-alias-state-warning-primary, var(--dsw-alias-border-l1));border-radius:10px;color:var(--dsw-alias-label-secondary);display:flex;flex-direction:column;gap:8px}',
      '.sm-group{font-size:12px;font-weight:600;letter-spacing:.04em;color:var(--dsw-alias-label-secondary);text-transform:uppercase}',
      '.sm-field{display:flex;flex-direction:column;gap:6px}',
      '.sm-label{font-weight:500}',
      '.sm-hint{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}',
      '.sm-input,.sm-select,.sm-textarea{box-sizing:border-box;width:100%;padding:7px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;outline:none}',
      '.sm-input:focus,.sm-select:focus,.sm-textarea:focus{border-color:var(--dsw-alias-brand-primary)}',
      '.sm-input:disabled,.sm-select:disabled,.sm-textarea:disabled{opacity:.6;cursor:not-allowed}',
      '.sm-textarea{min-height:72px;resize:vertical;line-height:20px}',
      '.sm-check{display:flex;align-items:center;gap:8px;font-weight:500}',
      '.sm-check input{width:15px;height:15px;accent-color:var(--dsw-alias-brand-primary)}',
      '.sm-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap}',
      '.sm-button{appearance:none;border:none;border-radius:8px;padding:6px 14px;font:inherit;font-weight:500;cursor:pointer;background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base)}',
      '.sm-button:disabled{opacity:.5;cursor:not-allowed}',
      '.sm-button.ghost{background:transparent;color:var(--dsw-alias-label-secondary);border:1px solid var(--dsw-alias-border-l1)}',
      '.sm-status{font-size:12px;color:var(--dsw-alias-label-secondary)}',
      '.sm-status.ok{color:var(--dsw-alias-state-success-primary)}',
      '.sm-status.error{color:var(--dsw-alias-state-error-primary)}',
      '.sm-note{padding:12px 14px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;color:var(--dsw-alias-label-secondary)}',
    ].join('\n')

    /** URL prefix of this plugin's probe route (owned by the archive row). */
    const BASE = '/study-archive'

    /** Build a prefixed same-origin URL for one host route path. */
    function apiUrl(path) {
      const p = String(path == null ? '' : path)
      if (p.startsWith(BASE)) return p
      return BASE + (p.startsWith('/') ? p : '/' + p)
    }

    /**
     * One same-origin host call. Resolves to `{ ok, status, data }`; `ok` is
     * HTTP 2xx, `data` the parsed JSON body (host answers are always JSON).
     */
    async function apiGet(path) {
      try {
        const response = await fetch(apiUrl(path), { cache: 'no-store' })
        let data = null
        try {
          data = await response.json()
        } catch {
          data = null
        }
        return { ok: response.ok, status: response.status, data }
      } catch (error) {
        return { ok: false, status: 0, data: null, error: String(error?.message ?? error) }
      }
    }

    /** Title shown in the Settings navigation; refreshed whenever the page loads or saves. */
    let navTitle = DICTIONARIES['zh-CN'].title

    /** Install the page's stylesheet once per page lifetime. */
    function installStyles() {
      const tagId = 'dsh-study-companion/settings.css'
      if (typeof document === 'undefined') return
      if (document.querySelector(`style[data-plugin-css=${JSON.stringify(tagId)}]`) !== null) return
      const tag = document.createElement('style')
      tag.dataset.plugin = 'dsh-study-companion'
      tag.dataset.pluginCss = tagId
      tag.textContent = CSS
      document.head.appendChild(tag)
    }

    /** Locate one row's namespace view in one `settings.describe()` result. */
    function findRowView(namespaces, row) {
      const list = Array.isArray(namespaces) ? namespaces : []
      for (const candidate of row.candidates) {
        const hit = list.find((view) => view && view.ns === candidate)
        if (hit !== undefined) return hit
      }
      // Suffix match for loader-side id renames (`include:<id>` shapes are
      // already listed as candidates; this covers other prefixes).
      return list.find(
        (view) =>
          typeof view?.ns === 'string' &&
          row.candidates.some((candidate) => view.ns.endsWith(candidate) || view.ns.endsWith(`:${candidate}`)),
      )
    }

    /** Locate all three row views; returns `{ study, archive, reminder, missing[] }`. */
    function findRowViews(namespaces) {
      const study = findRowView(namespaces, ROWS.study)
      const archive = findRowView(namespaces, ROWS.archive)
      const reminder = findRowView(namespaces, ROWS.reminder)
      const missing = []
      if (study === undefined) missing.push('study-mode')
      if (archive === undefined) missing.push('study-archive')
      if (reminder === undefined) missing.push('study-reminder')
      return { study, archive, reminder, missing }
    }

    /** Read one row's value into the shared draft shape, filling defaults. */
    function readRow(row, view, draft) {
      const source = view !== null && typeof view === 'object' ? (view.value ?? {}) : {}
      const str = (v) => (typeof v === 'string' ? v : undefined)
      if (row === 'study') {
        draft.studyText = str(source.studyText) ?? draft.studyText
      } else if (row === 'archive') {
        draft.archiveDir = str(source.archiveDir) ?? draft.archiveDir
        draft.archiveMode =
          source.archiveMode === 'turn' || source.archiveMode === 'session' ? source.archiveMode : draft.archiveMode
        draft.aiSummary = typeof source.aiSummary === 'boolean' ? source.aiSummary : draft.aiSummary
      } else {
        draft.threshold = Number.isInteger(source.threshold) ? source.threshold : draft.threshold
        draft.repeat = source.repeat !== undefined ? source.repeat !== false : draft.repeat
        draft.continueAfterReport =
          source.continueAfterReport !== undefined ? source.continueAfterReport !== false : draft.continueAfterReport
        draft.text = str(source.text) ?? draft.text
      }
      // Shared fields: last row wins (all three carry the same values).
      draft.includeSubagents = source.includeSubagents === true ? true : draft.includeSubagents
      draft.teamScope = source.teamScope === 'all' ? 'all' : source.teamScope === 'lead' ? 'lead' : draft.teamScope
      if (typeof source.language === 'string' && DICTIONARIES[source.language] !== undefined) {
        draft.language = source.language
      }
    }

    /** Build the page draft from the three row values. */
    function draftOf({ study, archive, reminder }) {
      const draft = { ...DEFAULTS }
      readRow('reminder', reminder, draft)
      readRow('archive', archive, draft)
      readRow('study', study, draft)
      return draft
    }

    /** Detect legacy single-row values sitting in the study row. */
    function legacyOf(studyView) {
      const source = studyView !== null && typeof studyView === 'object' ? (studyView.value ?? {}) : {}
      const legacy = {}
      if (typeof source.archiveDir === 'string' && source.archiveDir.length > 0) legacy.archiveDir = source.archiveDir
      if (typeof source.studyText === 'string') legacy.studyText = source.studyText
      if (Number.isInteger(source.threshold)) legacy.threshold = source.threshold
      if (source.repeat !== undefined) legacy.repeat = source.repeat !== false
      if (source.continueAfterReport !== undefined) legacy.continueAfterReport = source.continueAfterReport !== false
      if (typeof source.text === 'string') legacy.text = source.text
      if (source.teamScope === 'all' || source.teamScope === 'lead') legacy.teamScope = source.teamScope
      if (source.includeSubagents !== undefined) legacy.includeSubagents = source.includeSubagents === true
      if (typeof source.language === 'string' && DICTIONARIES[source.language] !== undefined) {
        legacy.language = source.language
      }
      // "Legacy detected" = at least one old-only field with content, and the
      // migration marker not yet written (merge-updates cannot delete the old
      // keys, so the marker is what makes the banner stay gone).
      const hasLegacy = legacy.archiveDir !== undefined || legacy.threshold !== undefined
      const migrated = studyView !== null && typeof studyView === 'object' && studyView.value?.migratedFromLegacy === true
      return { legacy, hasLegacy: hasLegacy && !migrated }
    }

    /** Read a RemoteError's message without depending on its class identity. */
    function messageOf(error) {
      if (error !== null && typeof error === 'object' && typeof error.message === 'string') return error.message
      return String(error)
    }

    /** Read one dictionary for a language, falling back to Simplified Chinese. */
    function dictionaryOf(language) {
      return DICTIONARIES[language] ?? DICTIONARIES['zh-CN']
    }

    /**
     * Render the settings panel (Settings section and bundle page both).
     *
     * @param {object} props slot props: `remote` face, and `view` from the
     *   bundle page slot ('page' full form / 'summary' compact line).
     */
    function StudyModeSection(props) {
      const remote = props.remote
      // 'page' = the bundle detail page (full form); 'summary' = compact line.
      // Named slotView to stay clear of the `views` describe state below.
      const slotView = props.view
      const [phase, setPhase] = React.useState('loading')
      const [failure, setFailure] = React.useState('')
      const [views, setViews] = React.useState(null)
      const [writable, setWritable] = React.useState(true)
      const [draft, setDraft] = React.useState(null)
      const [saving, setSaving] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const [testState, setTestState] = React.useState(null)
      const [migrateState, setMigrateState] = React.useState(null)

      React.useEffect(() => {
        let alive = true
        remote
          .describe()
          .then((response) => {
            if (!alive) return
            if (response === null || response === undefined || response.ok !== true) {
              throw new Error(response?.error?.message ?? 'settings.describe failed')
            }
            const result = response.value
            const found = findRowViews(result?.namespaces)
            if (found.missing.length > 0) {
              setFailure(found.missing.join(', '))
              setPhase('missing')
              return
            }
            const next = draftOf(found)
            navTitle = dictionaryOf(next.language).title
            setViews(found)
            setWritable(result.writable !== false)
            setDraft(next)
            setPhase('ready')
          })
          .catch((error) => {
            if (!alive) return
            setFailure(messageOf(error))
            setPhase('error')
          })
        return () => {
          alive = false
        }
      }, [remote])

      const language = draft?.language ?? DEFAULTS.language
      const t = dictionaryOf(language)

      React.useEffect(() => {
        navTitle = t.title
      }, [t])

      if (phase === 'loading') return h('div', { className: 'sm-section' }, h('div', { className: 'sm-note' }, t.loading))
      if (phase === 'missing') {
        return h('div', { className: 'sm-section' }, h('div', { className: 'sm-note' }, `${t.unavailable}${failure}`))
      }
      if (phase === 'error') {
        return h(
          'div',
          { className: 'sm-section' },
          h('div', { className: 'sm-note' }, `${t.unavailable}${failure}`),
        )
      }

      const disabled = writable !== true || saving === true
      const update = (patch) => setDraft({ ...draft, ...patch })

      // Summary view (plugin cards): one compact line showing the current
      // archive directory instead of the whole form.
      if (slotView === 'summary') {
        return h(
          'div',
          { className: 'sm-section' },
          h('p', { className: 'sm-note' }, `${t.archiveDir}: ${draft?.archiveDir || '—'}`),
        )
      }

      const legacy = legacyOf(views.study)
      const showMigration = legacy.hasLegacy && migrateState?.kind !== 'done'

      const runMigration = async () => {
        setMigrateState({ kind: 'busy' })
        try {
          const shared = {
            language: legacy.language ?? draft.language,
            teamScope: legacy.teamScope ?? draft.teamScope,
            includeSubagents: legacy.includeSubagents ?? draft.includeSubagents,
          }
          const steps = [
            {
              view: views.study,
              patch: { studyText: legacy.studyText ?? '', migratedFromLegacy: true, ...shared },
            },
            {
              view: views.archive,
              patch: { archiveDir: legacy.archiveDir ?? '', ...shared },
            },
            {
              view: views.reminder,
              patch: {
                threshold: legacy.threshold ?? draft.threshold,
                text: legacy.text ?? '',
                repeat: legacy.repeat ?? true,
                continueAfterReport: legacy.continueAfterReport ?? true,
                ...shared,
              },
            },
          ]
          const updated = {}
          for (const step of steps) {
            const response = await remote.update(step.view.ns, step.patch, step.view.revision)
            if (response === null || response === undefined || response.ok !== true) {
              throw new Error(response?.error?.message ?? 'settings.update failed')
            }
            updated[step.view.ns] = response.value
          }
          const refreshed = {
            study: updated[views.study.ns] ?? views.study,
            archive: updated[views.archive.ns] ?? views.archive,
            reminder: updated[views.reminder.ns] ?? views.reminder,
          }
          const next = draftOf(refreshed)
          setViews(refreshed)
          setDraft(next)
          setMigrateState({ kind: 'done' })
          setNotice({ kind: 'ok', text: t.saved })
        } catch (error) {
          setMigrateState({ kind: 'error', text: `${t.migrateFailed}${messageOf(error)}` })
        }
      }

      const save = async () => {
        const threshold = Number(draft.threshold)
        if (!Number.isInteger(threshold) || threshold < 1) {
          setNotice({ kind: 'error', text: t.invalidThreshold })
          return
        }
        if (draft.archiveDir.trim().length > 0 && !draft.archiveDir.trim().startsWith('/')) {
          setNotice({ kind: 'error', text: t.invalidArchiveDir })
          return
        }
        setSaving(true)
        setNotice(null)
        try {
          const shared = {
            language: draft.language,
            teamScope: draft.teamScope,
            includeSubagents: draft.includeSubagents,
          }
          const steps = [
            { view: views.study, patch: { studyText: draft.studyText, ...shared } },
            { view: views.archive, patch: { archiveMode: draft.archiveMode, aiSummary: draft.aiSummary, archiveDir: draft.archiveDir.trim(), ...shared } },
            {
              view: views.reminder,
              patch: {
                threshold,
                text: draft.text,
                repeat: draft.repeat,
                continueAfterReport: draft.continueAfterReport,
                ...shared,
              },
            },
          ]
          const updated = {}
          for (const step of steps) {
            const response = await remote.update(step.view.ns, step.patch, step.view.revision)
            if (response === null || response === undefined || response.ok !== true) {
              throw new Error(response?.error?.message ?? 'settings.update failed')
            }
            updated[step.view.ns] = response.value
          }
          const refreshed = {
            study: updated[views.study.ns] ?? views.study,
            archive: updated[views.archive.ns] ?? views.archive,
            reminder: updated[views.reminder.ns] ?? views.reminder,
          }
          const next = draftOf(refreshed)
          navTitle = dictionaryOf(next.language).title
          setViews(refreshed)
          setDraft(next)
          setSaving(false)
          setNotice({ kind: 'ok', text: t.saved })
        } catch (error) {
          setSaving(false)
          setNotice({ kind: 'error', text: `${t.saveFailed} ${messageOf(error)}` })
        }
      }

      const restore = () => {
        setDraft({ ...DEFAULTS })
        setNotice(null)
        setTestState(null)
      }

      /**
       * Probe the *saved* archive directory through the host route: proves
       * the path exists/writes and shows the concrete note path. The probe
       * never reads the draft — hence the "save first" hint next to it.
       */
      const runTestWrite = () => {
        if (disabled) return
        setTestState({ kind: 'busy' })
        apiGet('/test-archive').then(({ ok, status, data, error }) => {
          if (ok && data?.ok === true) {
            setTestState({ kind: 'ok', text: `${t.testOk}${data.file ?? ''}` })
          } else if (data?.reason === 'not-configured') {
            setTestState({ kind: 'error', text: t.testNotConfigured })
          } else if (status === 404) {
            setTestState({ kind: 'error', text: t.testUnavailable })
          } else {
            const reason = data?.error ?? data?.reason ?? error ?? `HTTP ${status}`
            setTestState({ kind: 'error', text: `${t.testFail}${reason}` })
          }
        })
      }

      const group = (label) => h('div', { className: 'sm-group' }, label)

      const migrationBanner =
        showMigration === true
          ? h(
              'div',
              { className: 'sm-banner' },
              h('p', { className: 'sm-hint' }, t.migrateBanner),
              h(
                'div',
                { className: 'sm-actions' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'sm-button ghost',
                    disabled,
                    onClick: runMigration,
                  },
                  migrateState?.kind === 'busy' ? t.migrating : t.migrate,
                ),
                migrateState === null
                  ? null
                  : h(
                      'span',
                      {
                        className: `sm-status ${
                          migrateState.kind === 'done' ? 'ok' : migrateState.kind === 'error' ? 'error' : ''
                        }`,
                      },
                      migrateState.kind === 'done' ? t.migrated : migrateState.kind === 'error' ? migrateState.text : '',
                    ),
              ),
            )
          : null

      const studyTextField = h(
        'div',
        { className: 'sm-field' },
        h('label', { className: 'sm-label', htmlFor: 'sm-study-text' }, t.studyText),
        h('textarea', {
          id: 'sm-study-text',
          className: 'sm-textarea',
          rows: 6,
          value: draft.studyText,
          placeholder: DEFAULT_STUDY_TEXTS[language] ?? DEFAULT_STUDY_TEXTS['zh-CN'],
          disabled,
          onChange: (event) => update({ studyText: event.target.value }),
        }),
        h('p', { className: 'sm-hint' }, t.studyTextHint),
      )

      const archiveModeField = h(
        'div',
        { className: 'sm-field' },
        h('label', { className: 'sm-label', htmlFor: 'sm-archive-mode' }, t.archiveMode),
        h(
          'select',
          {
            id: 'sm-archive-mode',
            className: 'sm-select',
            value: draft.archiveMode,
            disabled,
            onChange: (event) => update({ archiveMode: event.target.value }),
          },
          h('option', { value: 'session' }, t.modeSession),
          h('option', { value: 'turn' }, t.modeTurn),
        ),
        h('p', { className: 'sm-hint' }, t.archiveModeHint),
      )

      const aiSummaryField = h(
        'div',
        { className: 'sm-field' },
        h(
          'label',
          { className: 'sm-check' },
          h('input', {
            type: 'checkbox',
            checked: draft.aiSummary,
            disabled,
            onChange: (event) => update({ aiSummary: event.target.checked }),
          }),
          t.aiSummary,
        ),
        h('p', { className: 'sm-hint' }, t.aiSummaryHint),
      )

      const archiveDirField = h(
        'div',
        { className: 'sm-field' },
        h('label', { className: 'sm-label', htmlFor: 'sm-archive-dir' }, t.archiveDir),
        h('input', {
          id: 'sm-archive-dir',
          className: 'sm-input',
          type: 'text',
          value: draft.archiveDir,
          placeholder: '/Users/you/Documents/obsidian-vault/DSH 笔记',
          disabled,
          onChange: (event) => update({ archiveDir: event.target.value }),
        }),
        h('p', { className: 'sm-hint' }, t.archiveDirHint),
        h('p', { className: 'sm-hint' }, t.archiveEnabledHint),
      )

      const thresholdField = h(
        'div',
        { className: 'sm-field' },
        h('label', { className: 'sm-label', htmlFor: 'sm-threshold' }, t.threshold),
        h('input', {
          id: 'sm-threshold',
          className: 'sm-input',
          type: 'number',
          min: 1,
          step: 1,
          value: String(draft.threshold),
          disabled,
          onChange: (event) => update({ threshold: event.target.value === '' ? '' : Number(event.target.value) }),
        }),
        h('p', { className: 'sm-hint' }, t.thresholdHint),
      )

      const textField = h(
        'div',
        { className: 'sm-field' },
        h('label', { className: 'sm-label', htmlFor: 'sm-text' }, t.text),
        h('textarea', {
          id: 'sm-text',
          className: 'sm-textarea',
          rows: 4,
          value: draft.text,
          placeholder: DEFAULT_TEXTS[language] ?? DEFAULT_TEXTS['zh-CN'],
          disabled,
          onChange: (event) => update({ text: event.target.value }),
        }),
        h('p', { className: 'sm-hint' }, t.textHint),
      )

      const languageField = h(
        'div',
        { className: 'sm-field' },
        h('label', { className: 'sm-label', htmlFor: 'sm-language' }, t.language),
        h(
          'select',
          {
            id: 'sm-language',
            className: 'sm-select',
            value: draft.language,
            disabled,
            onChange: (event) => update({ language: event.target.value }),
          },
          h('option', { value: 'zh-CN' }, '简体中文'),
          h('option', { value: 'zh-TW' }, '繁體中文'),
          h('option', { value: 'en' }, 'English'),
        ),
        h('p', { className: 'sm-hint' }, t.languageHint),
      )

      const repeatField = h(
        'div',
        { className: 'sm-field' },
        h(
          'label',
          { className: 'sm-check' },
          h('input', {
            type: 'checkbox',
            checked: draft.repeat,
            disabled,
            onChange: (event) => update({ repeat: event.target.checked }),
          }),
          t.repeat,
        ),
        h('p', { className: 'sm-hint' }, t.repeatHint),
      )

      const continueField = h(
        'div',
        { className: 'sm-field' },
        h(
          'label',
          { className: 'sm-check' },
          h('input', {
            type: 'checkbox',
            checked: draft.continueAfterReport,
            disabled,
            onChange: (event) => update({ continueAfterReport: event.target.checked }),
          }),
          t.continueAfterReport,
        ),
        h('p', { className: 'sm-hint' }, t.continueAfterReportHint),
      )

      const subagentField = h(
        'div',
        { className: 'sm-field' },
        h(
          'label',
          { className: 'sm-check' },
          h('input', {
            type: 'checkbox',
            checked: draft.includeSubagents,
            disabled,
            onChange: (event) => update({ includeSubagents: event.target.checked }),
          }),
          t.includeSubagents,
        ),
        h('p', { className: 'sm-hint' }, t.includeSubagentsHint),
      )

      const teamField = h(
        'div',
        { className: 'sm-field' },
        h('label', { className: 'sm-label', htmlFor: 'sm-team-scope' }, t.teamScope),
        h(
          'select',
          {
            id: 'sm-team-scope',
            className: 'sm-select',
            value: draft.teamScope,
            disabled,
            onChange: (event) => update({ teamScope: event.target.value }),
          },
          h('option', { value: 'lead' }, t.teamLead),
          h('option', { value: 'all' }, t.teamAll),
        ),
        h('p', { className: 'sm-hint' }, t.teamScopeHint),
      )

      const actions = h(
        'div',
        { className: 'sm-actions' },
        h('button', { type: 'button', className: 'sm-button', disabled, onClick: save }, saving ? t.saving : t.save),
        h('button', { type: 'button', className: 'sm-button ghost', disabled, onClick: restore }, t.reset),
        notice === null
          ? null
          : h('span', { className: `sm-status ${notice.kind === 'ok' ? 'ok' : 'error'}` }, notice.text),
        writable === true ? null : h('span', { className: 'sm-status' }, t.readOnly),
      )

      const archiveActions = h(
        'div',
        { className: 'sm-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'sm-button ghost',
            disabled,
            onClick: runTestWrite,
          },
          testState?.kind === 'busy' ? t.testing : t.testWrite,
        ),
        testState === null || testState.kind === 'busy'
          ? null
          : h('span', { className: `sm-status ${testState.kind === 'ok' ? 'ok' : 'error'}` }, testState.text),
        h('p', { className: 'sm-hint' }, t.testSaveFirst),
      )

      return h(
        'div',
        { className: 'sm-section' },
        h(
          'div',
          { className: 'sm-head' },
          h('h2', { className: 'sm-title' }, t.title),
          h('p', { className: 'sm-desc' }, t.description),
        ),
        migrationBanner,
        group('Study / 学习'),
        studyTextField,
        group('Archive / 归档'),
        archiveModeField,
        aiSummaryField,
        archiveDirField,
        archiveActions,
        group('Progress reminder / 进度提醒'),
        thresholdField,
        textField,
        repeatField,
        continueField,
        group('Shared / 共享设置'),
        languageField,
        subagentField,
        teamField,
        actions,
      )
    }

    /** Required client services (Cordis fiber inject). */
    const inject = ['slots', 'remote', 'remote.settings']

    /**
     * Mount the settings section and the bundle-page config panel.
     *
     * @param {object} ctx browser plugin context.
     */
    function apply(ctx) {
      ctx.effect(() => {
        installStyles()
        return () => {}
      }, 'study-mode: styles')
      ctx.effect(
        () =>
          ctx.slots.inject('settings.section', () =>
            ctx.slots.register(
              {
                name: 'settings.section',
                id: 'study-mode',
                order: 30,
                label: () => navTitle,
                inject: () => ({ remote: ctx.remote.settings }),
              },
              StudyModeSection,
            ),
          ),
        'study-mode: settings page',
      )
      // The bundle page (Plugins → 学习模式 detail) renders the same panel
      // between the description and the component rows, keyed by package name.
      ctx.effect(
        () =>
          ctx.slots.inject('plugins.bundle.config', () =>
            ctx.slots.register(
              {
                name: 'plugins.bundle.config',
                key: 'dsh-study-companion',
                inject: () => ({ remote: ctx.remote.settings }),
              },
              StudyModeSection,
            ),
          ),
        'study-mode: bundle page config panel',
      )
    }

    exports.apply = apply
    exports.inject = inject
    exports.StudyModeSection = StudyModeSection
    return module.exports
  },
})
