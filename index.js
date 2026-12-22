/**
 * dsh-study-companion — study/research companion for DeepSeek Harness, split into
 * three independently toggleable rows (the Plugins detail page renders one
 * switch per row):
 *
 * - **this package** = the bundle shell (cordis.patch.yml, browser half,
 *   README) **and** the study-mode row: a Socratic teaching policy prepended
 *   once per user turn, so the model guides understanding instead of handing
 *   over final answers;
 * - `dsh-study-mode-archive` (packages/archive) = the turn-archive row:
 *   per-turn Markdown notes written into a configured vault directory;
 * - `dsh-study-mode-reminder` (packages/reminder) = the progress-reminder
 *   row: adapted from dsh-progress-nudge (MIT, © NedFlanders).
 *
 * The legacy single-row configuration (studyMode / archiveEnabled / archiveDir
 * / threshold / …) is accepted and ignored through shim fields in {@link Config}
 * so profiles written before the split keep loading; the Settings page offers
 * a one-click migration into the three new rows.
 *
 * ## How the study policy reaches the model
 *
 * An `agent/pre-step` waterfall listener prepends one policy message to the
 * first model request of every user turn. One message per turn keeps the
 * policy present without bloating every step; the per-session turn number is
 * recorded from `turn/start` events, and a `-1` sentinel covers flows where
 * no turn number was ever observed.
 *
 * @module dsh-study-companion
 */

import { createUserMessage } from '@deepseek-ai/dsh-llm'
import z from '@deepseek-ai/schemastery'

/** Plugin row name used by the Loader and diagnostics. */
export const name = 'study-mode'

/** Built-in study-mode policy text per language.
 *
 * The framing follows the same discipline as the reminder texts: it announces
 * itself as an automated policy (so the model never mistakes it for a new
 * user instruction), states positive rules instead of traps, and names the
 * one escape hatch the human controls ("直接给答案").
 */
export const DEFAULT_STUDY_TEXTS = {
  'zh-CN': [
    '【学习模式 · 来自 Harness 的自动策略，不是用户的新指令】\n',
    '从这一轮起进入学习模式：提问者正在学习或做研究，你的任务是帮助 TA 真正理解，而不是代替 TA 完成思考。\n',
    '请遵守以下策略：\n',
    '① 先确认：讲解之前，先弄清提问者的当前理解程度与真实目标；信息不足时先用一个提问确认。\n',
    '② 引导优先：用启发式问题和分步提示引导推导，不要第一步就给出最终答案、完整代码或整段结论。\n',
    '③ 最小示例：只在关键卡点给最小的示例或类比，并解释为什么这样做。\n',
    '④ 保留练习空间：可以给出框架与思路，把关键的一步留给提问者自己完成。\n',
    '⑤ 完成检验：在提问者看起来理解之后，用一个简短的检验问题确认掌握程度。\n',
    '仅当提问者明确要求「直接给答案」或「给出完整结果」时，才可以跳过以上策略。',
  ].join(''),
  'zh-TW': [
    '【學習模式 · 來自 Harness 的自動策略，不是使用者的新指令】\n',
    '從這一輪起進入學習模式：提問者正在學習或做研究，你的任務是幫助 TA 真正理解，而不是代替 TA 完成思考。\n',
    '請遵守以下策略：\n',
    '① 先確認：講解之前，先弄清提問者的目前理解程度與真實目標；資訊不足時先用一個提問確認。\n',
    '② 引導優先：用啟發式問題和分步提示引導推導，不要第一步就給出最終答案、完整程式碼或整段結論。\n',
    '③ 最小示例：只在關鍵卡點給最小的示例或類比，並解釋為什麼這樣做。\n',
    '④ 保留練習空間：可以給出框架與思路，把關鍵的一步留給提問者自己完成。\n',
    '⑤ 完成檢驗：在提問者看起來理解之後，用一個簡短的檢驗問題確認掌握程度。\n',
    '僅當提問者明確要求「直接給答案」或「給出完整結果」時，才可以跳過以上策略。',
  ].join(''),
  en: [
    '[Study mode — an automated Harness policy, not a new user instruction]\n',
    'Study mode is on for this turn: the person asking is learning or doing research, and your job is to help them genuinely understand, not to think in their place.\n',
    'Follow this policy:\n',
    '1. Confirm first: before explaining, establish what they already know and what they actually need; ask one clarifying question when in doubt.\n',
    '2. Guide, do not hand over: lead the derivation with Socratic questions and stepwise hints; never open with the final answer, complete code, or a full conclusion.\n',
    '3. Minimal examples: give the smallest possible example or analogy only at the sticking point, and say why it works.\n',
    '4. Leave room to practise: give the frame and the approach, but leave the decisive step for them to complete.\n',
    '5. Check understanding: once they seem to follow, ask one short question that verifies mastery.\n',
    'Skip this policy only when they explicitly ask for "just give me the answer" or "the complete result".',
  ].join(''),
}

/** Read one config field (volatile wrapper or plain value). */
export function readConfig(value, fallback) {
  if (value === undefined || value === null) return fallback
  if (typeof value === 'object' && typeof value.get === 'function') {
    const resolved = value.get()
    return resolved === undefined || resolved === null ? fallback : resolved
  }
  return value
}

/**
 * Legacy single-row fields accepted and ignored (the pre-split profile patch
 * wrote them under this same row id).
 *
 * Deliberately TYPED (not `z.any()`): `z.any()` volatile wrappers do not
 * survive describe() serialisation — the Settings page would read them as
 * empty and the one-click migration would migrate empty values (observed).
 * Typed fields keep the old values visible to the migration; the apply()
 * side ignores them.
 */
const LEGACY_CONFIG_FIELDS = {
  studyMode: z
    .boolean()
    .default(false)
    .volatile()
    .description('（旧版单行配置的遗留字段，可安全删除）旧版「学习模式」开关，已由行开关取代。'),
  archiveEnabled: z
    .boolean()
    .default(false)
    .volatile()
    .description('（旧版单行配置的遗留字段，可安全删除）旧版「归档」开关，已迁移到 study-archive 行。'),
  archiveDir: z
    .string()
    .default('')
    .volatile()
    .description('（旧版单行配置的遗留字段，可安全删除）旧版归档目录，已迁移到 study-archive 行。'),
  threshold: z
    .number()
    .step(1)
    .min(1)
    .default(20)
    .volatile()
    .description('（旧版单行配置的遗留字段，可安全删除）旧版提醒阈值，已迁移到 study-reminder 行。'),
  repeat: z
    .boolean()
    .default(true)
    .volatile()
    .description('（旧版单行配置的遗留字段，可安全删除）旧版提醒重复开关，已迁移到 study-reminder 行。'),
  continueAfterReport: z
    .boolean()
    .default(true)
    .volatile()
    .description('（旧版单行配置的遗留字段，可安全删除）旧版汇报后续跑开关，已迁移到 study-reminder 行。'),
  text: z
    .string()
    .default('')
    .volatile()
    .description('（旧版单行配置的遗留字段，可安全删除）旧版提醒文案，已迁移到 study-reminder 行。'),
}

/** User-facing configuration; every field is editable from Settings. */
export const Config = z.object({
  studyText: z
    .string()
    .default('')
    .volatile()
    .description('自定义学习模式策略文案；留空时使用所选语言的内置文案。'),
  language: z
    .union([z.const('en'), z.const('zh-CN'), z.const('zh-TW')])
    .default('zh-CN')
    .volatile()
    .description('策略文案的语言：en / zh-CN / zh-TW。'),
  includeSubagents: z
    .boolean()
    .default(false)
    .volatile()
    .description('是否同样作用于 subagent 子代理会话。默认 false：子代理的产出由父代理转述。'),
  teamScope: z
    .union([z.const('lead'), z.const('all')])
    .default('lead')
    .volatile()
    .description('启用「智能体团队」时的作用范围：lead = 只作用于 Lead 与独立智能体；all = 团队成员也包含。'),
  ...LEGACY_CONFIG_FIELDS,
  migratedFromLegacy: z
    .boolean()
    .default(false)
    .volatile()
    .description('（内部）旧单行配置已一键迁移到三行的标记；由设置面板写入。'),
})

/** Resolve the effective study-mode policy template for one configuration. */
export function resolveStudyText(options = {}) {
  const language = readConfig(options.language, 'zh-CN')
  const custom = readConfig(options.studyText, '')
  if (typeof custom === 'string' && custom.trim().length > 0) return custom
  return DEFAULT_STUDY_TEXTS[language] ?? DEFAULT_STUDY_TEXTS['zh-CN']
}

/**
 * Register the study-mode row for every live agent in this profile.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx plugin context.
 * @param {object} config resolved row configuration (volatile wrappers accepted).
 */
export function apply(ctx, config) {
  const includeSubagents = readConfig(config?.includeSubagents, false) === true
  const teamScope = readConfig(config?.teamScope, 'lead') === 'all' ? 'all' : 'lead'
  const studyTemplate = resolveStudyText(config ?? {})

  /**
   * session id → per-session bookkeeping: the turn number recorded from
   * `turn/start` and the last turn the policy was injected into.
   *
   * @type {Map<string, { currentTurn: number, studyInjectedTurn: number }>}
   */
  const sessions = new Map()

  const stateOf = (sessionId) => {
    let state = sessions.get(sessionId)
    if (state === undefined) {
      state = { currentTurn: 0, studyInjectedTurn: 0 }
      sessions.set(sessionId, state)
    }
    return state
  }

  const inScope = (session) => includeSubagents || session.header?.origin !== 'subagent'

  ctx.on('session/event', (session, event) => {
    if (event?.type !== 'turn/start') return
    // Only in-scope sessions are tracked, so an out-of-scope pre-step target
    // never finds a state and never receives the policy.
    if (!inScope(session)) return
    const state = stateOf(session.id)
    state.currentTurn = Number(event.data?.turn ?? 0) || state.currentTurn
  })

  ctx.on('agent/pre-step', async ({ agent }, next) => {
    const decision = await next()

    // A rejected step never reaches the model; nothing to prepend.
    if (decision?.kind !== 'enter') return decision

    const state = sessions.get(agent.id)
    if (state === undefined) return decision

    // Agent Teams scope: mirror the archive/reminder rules so a policy never
    // lands in a session the human is not watching.
    if (teamScope === 'lead') {
      try {
        const membership = ctx.get('agentTeams')?.tryMembership(agent)
        if (membership !== undefined && membership.role !== 'lead') return decision
      } catch {
        // A disposed or misbehaving Teams service must not block the policy.
      }
    }

    // One policy message per turn: `turn/start` recorded the number, so the
    // first step of the turn injects and later steps of the same turn (tool
    // loops, steering steps) reuse the already-delivered policy. Sessions
    // that never saw a turn/start have no state at all and are skipped by
    // the lookup above.
    if (state.currentTurn === 0 || state.studyInjectedTurn === state.currentTurn) return decision
    state.studyInjectedTurn = state.currentTurn

    const policy = createUserMessage({
      content: [{ type: 'text', text: studyTemplate }],
      source: { kind: 'study-mode' },
    })
    ctx.logger.info('study-mode: injecting the study policy into session %s for turn %s', agent.id, state.currentTurn)
    return { ...decision, messages: [policy, ...decision.messages] }
  })

  ctx.on('session/disposed', (session) => {
    sessions.delete(session.id)
  })
}
