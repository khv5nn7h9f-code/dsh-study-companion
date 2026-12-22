/**
 * dsh-study-mode-reminder — the progress-reminder row of dsh-study-mode.
 *
 * When the model runs consecutive tool-only rounds without writing anything
 * to the user, one incremental progress report is requested before the next
 * model request, and a text-only report is steered into one more step so the
 * task keeps going.
 *
 * Standalone adaptation of dsh-progress-nudge (MIT, © NedFlanders); kept
 * dependency-free of the main package on purpose (subpackage purity), and the
 * row enable/disable is the per-row toggle in the Plugins detail page — the
 * old `enabled` style checkboxes no longer exist.
 *
 * @module dsh-study-mode-reminder
 */

import { createUserMessage } from '@deepseek-ai/dsh-llm'
import z from '@deepseek-ai/schemastery'

/** Plugin row name used by the Loader and diagnostics. */
export const name = 'study-reminder'

/** Supported reminder languages. */
export const LANGUAGES = ['en', 'zh-CN', 'zh-TW']

/** Maximum characters of the previous report quoted in the next reminder. */
export const REPORT_EXCERPT_CHARS = 400

/** Built-in reminder text per language ({n} count, {last} previous report). */
export const DEFAULT_TEXTS = {
  'zh-CN': [
    '【进度提醒 · 来自 Harness 的自动提醒，不是用户的新指令】\n',
    '你已连续 {n} 轮只调用工具、没有向用户输出任何文字，用户看不到你的执行情况。\n',
    '请用一两句话汇报「自上一次汇报之后的新增进展」：① 新增完成了什么；② 当前结果或关键发现；③ 接下来准备做什么。上一次汇报已经讲过的内容不要重复。\n',
    '【你上一次的汇报 · 约 {n} 轮前（下面这些内容不必再说）】{last}\n',
    '汇报完之后继续完成当前任务：该继续思考就继续思考，该调用工具就继续调用工具，不要停在这里，也不要等用户确认。',
  ].join(''),
  'zh-TW': [
    '【進度提醒 · 來自 Harness 的自動提醒，不是使用者的新指令】\n',
    '你已連續 {n} 輪只呼叫工具、沒有向使用者輸出任何文字，使用者看不到你的執行情況。\n',
    '請用一兩句話回報「自上一次回報之後的新增進展」：① 新增完成了什麼；② 目前結果或關鍵發現；③ 接下來準備做什麼。上一次回報已經講過的內容不要重複。\n',
    '【你上一次的回報 · 約 {n} 輪前（下面這些內容不必再說）】{last}\n',
    '回報完之後繼續完成目前任務：該繼續思考就繼續思考，該呼叫工具就繼續呼叫工具，不要停在這裡，也不要等使用者確認。',
  ].join(''),
  en: [
    '[Progress nudge — automated Harness reminder, not a new user instruction]\n',
    'You have made {n} consecutive tool-call rounds without writing anything to the user, so the user cannot see what you are doing.\n',
    'Report the new progress since your last report in one or two sentences: (1) what you finished since then, (2) the current result or key finding, (3) what you will do next. Do not repeat what you already reported.\n',
    '[Your previous report · about {n} rounds ago (these points need no repeating)] {last}\n',
    'After that, continue completing the current task: keep thinking or keep calling tools as the work requires; do not stop here and do not wait for the user to confirm.',
  ].join(''),
}

/** Built-in continuation text per language (steered at turn-stopping). */
export const DEFAULT_CONTINUATIONS = {
  'zh-CN': [
    '【进度提醒续 · 来自 Harness 的自动提醒，不是用户的新指令】\n',
    '你刚才只写了进度汇报，当前任务还没有完成，这一轮不会因为这次汇报而结束。\n',
    '请继续完成当前任务：该继续思考就继续思考，该调用工具就继续调用工具，不要停下来等用户确认。',
  ].join(''),
  'zh-TW': [
    '【進度提醒續 · 來自 Harness 的自動提醒，不是使用者的新指令】\n',
    '你剛才只寫了進度回報，目前任務還沒有完成，這一輪不會因為這次回報而結束。\n',
    '請繼續完成目前任務：該繼續思考就繼續思考，該呼叫工具就繼續呼叫工具，不要停下來等使用者確認。',
  ].join(''),
  en: [
    '[Progress nudge, continued — automated Harness reminder, not a new user instruction]\n',
    'You only wrote a progress report; the task is not finished and this turn does not end with that report.\n',
    'Continue completing the current task: keep thinking or keep calling tools as the work requires; do not stop here and do not wait for the user to confirm.',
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

/** User-facing configuration; every field is editable from Settings. */
export const Config = z.object({
  threshold: z
    .number()
    .step(1)
    .min(1)
    .default(20)
    .volatile()
    .description('连续多少轮「只有工具调用、没有助手文本」后注入一次提醒（默认 20，最小 1）。'),
  repeat: z
    .boolean()
    .default(true)
    .volatile()
    .description(
      '模型无视提醒继续沉默时是否再次提醒：true 表示每再积累 threshold 轮提醒一次（20→40→60…），false 表示每段沉默只提醒一次。',
    ),
  continueAfterReport: z
    .boolean()
    .default(true)
    .volatile()
    .description(
      '提醒引发的那一次回复如果只有文字、没有工具调用（本轮会因此结束），是否自动补一条「继续完成任务」把一个 step 接下去。默认 true。',
    ),
  includeSubagents: z
    .boolean()
    .default(false)
    .volatile()
    .description('是否同样提醒 subagent 子代理会话。默认 false：子代理的工作结果由父代理转述。'),
  teamScope: z
    .union([z.const('lead'), z.const('all')])
    .default('lead')
    .volatile()
    .description('启用「智能体团队」时的提醒范围：lead = 只提醒 Lead 与独立智能体；all = 团队成员也收到。'),
  language: z
    .union([z.const('en'), z.const('zh-CN'), z.const('zh-TW')])
    .default('zh-CN')
    .volatile()
    .description('提醒文案的语言：en / zh-CN / zh-TW。'),
  text: z
    .string()
    .default('')
    .volatile()
    .description(
      '自定义提醒文案；{n} 会替换为当前连续沉默轮数，{last} 会替换为上一次汇报的节选（含 {last} 的整行在没有上一次汇报时会被省略）。留空使用内置文案。',
    ),
})

/** Classify one assistant message for the silent-round counter. */
export function classifyAssistantMessage(message) {
  let reported = false
  let executed = false
  for (const block of message?.content ?? []) {
    if (block?.type === 'text') {
      if (typeof block.text === 'string' && block.text.trim().length > 0) reported = true
    } else if (block?.type === 'tool-call') {
      executed = true
    }
  }
  if (reported) return 'reported'
  return executed ? 'silent' : 'neutral'
}

/** Whether one assistant message requested at least one tool call. */
export function hasToolCall(message) {
  for (const block of message?.content ?? []) {
    if (block?.type === 'tool-call') return true
  }
  return false
}

/** Concatenate the visible text of one assistant message. */
export function textOfAssistantMessage(message) {
  const parts = []
  for (const block of message?.content ?? []) {
    if (block?.type === 'text' && typeof block.text === 'string') {
      const text = block.text.trim()
      if (text.length > 0) parts.push(text)
    }
  }
  return parts.join('\n').trim()
}

/** Condense a report into the bounded excerpt quoted by the next reminder. */
export function digestReport(text, limit = REPORT_EXCERPT_CHARS) {
  const normalized = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  if (normalized.length === 0) return ''
  if (normalized.length <= limit) return normalized
  return `${normalized.slice(0, limit).trimEnd()}…`
}

/** Resolve the effective reminder template for one configuration. */
export function resolveReminderText(options = {}) {
  const language = readConfig(options.language, 'zh-CN')
  const custom = readConfig(options.text, '')
  if (typeof custom === 'string' && custom.trim().length > 0) return custom
  return DEFAULT_TEXTS[language] ?? DEFAULT_TEXTS['zh-CN']
}

/** Render one reminder from a template ({n} count, {last} optional excerpt). */
export function renderReminderText(template, { count, previousReport = '' } = {}) {
  const excerpt = typeof previousReport === 'string' ? previousReport : ''
  const lines = []
  for (const line of String(template ?? '').split('\n')) {
    const counted = line.replaceAll('{n}', String(count))
    if (line.includes('{last}')) {
      if (excerpt.length === 0) continue
      lines.push(counted.replaceAll('{last}', excerpt))
      continue
    }
    lines.push(counted)
  }
  return lines.join('\n')
}

/**
 * Register the progress reminder for every live agent in this profile.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx plugin context.
 * @param {object} config resolved row configuration (volatile wrappers accepted).
 */
export function apply(ctx, config) {
  const threshold = Math.max(1, Math.trunc(readConfig(config?.threshold, 20)))
  const repeat = readConfig(config?.repeat, true) !== false
  const continueAfterReport = readConfig(config?.continueAfterReport, true) !== false
  const includeSubagents = readConfig(config?.includeSubagents, false) === true
  const teamScope = readConfig(config?.teamScope, 'lead') === 'all' ? 'all' : 'lead'
  const template = resolveReminderText(config ?? {})
  const continuation =
    DEFAULT_CONTINUATIONS[readConfig(config?.language, 'zh-CN')] ?? DEFAULT_CONTINUATIONS['zh-CN']

  /** session id → per-session bookkeeping. */
  const streaks = new Map()

  const stateOf = (sessionId) => {
    let state = streaks.get(sessionId)
    if (state === undefined) {
      state = {
        streak: 0,
        remindedAt: 0,
        lastReport: null,
        pendingReport: false,
        awaitingContinuation: false,
      }
      streaks.set(sessionId, state)
    }
    return state
  }

  const inScope = (session) => includeSubagents || session.header?.origin !== 'subagent'

  ctx.on('session/event', (session, event) => {
    if (event?.type === 'turn/start') {
      // A new user turn opens a new measurement window.
      streaks.delete(session.id)
      return
    }
    if (event?.type !== 'assistant/message') return
    if (event.data?.interrupted === true) return
    if (!inScope(session)) return

    const message = event.data?.message
    const state = stateOf(session.id)

    if (state.pendingReport) {
      state.pendingReport = false
      const text = textOfAssistantMessage(message)
      if (text.length > 0) {
        state.lastReport = { text: digestReport(text) }
        state.awaitingContinuation = !hasToolCall(message)
      }
    }

    const verdict = classifyAssistantMessage(message)
    if (verdict === 'reported') {
      state.streak = 0
      state.remindedAt = 0
      return
    }
    if (verdict !== 'silent') return
    state.streak += 1
  })

  ctx.on('agent/pre-step', async ({ agent, messages }, next) => {
    const decision = await next()

    // A rejected step never reaches the model; keep the streak for later.
    if (decision?.kind !== 'enter') return decision

    const sessionId = agent.id
    const state = streaks.get(sessionId)
    if (state === undefined || state.streak < threshold) return decision

    if (state.remindedAt > 0) {
      if (!repeat) return decision
      if (state.streak - state.remindedAt < threshold) return decision
    }

    if (teamScope === 'lead') {
      try {
        const membership = ctx.get('agentTeams')?.tryMembership(agent)
        if (membership !== undefined && membership.role !== 'lead') return decision
      } catch {
        // A disposed or misbehaving Teams service must not block reminders.
      }
    }

    state.remindedAt = state.streak
    state.pendingReport = true
    const reminder = createUserMessage({
      content: [
        {
          type: 'text',
          text: renderReminderText(template, {
            count: state.streak,
            previousReport: state.lastReport?.text ?? '',
          }),
        },
      ],
      source: { kind: 'study-reminder' },
    })
    ctx.logger.info(
      'study-reminder: injecting a reminder into session %s after %d silent tool round(s)',
      sessionId,
      state.streak,
    )
    return { ...decision, messages: [reminder, ...decision.messages] }
  })

  /**
   * Keep the run alive when the reminder's own answer ended the turn: steer
   * once per reminder so the loop re-reads its inbox and runs one more step.
   */
  ctx.on('agent/turn-stopping', ({ agent, turn, signal }) => {
    if (!continueAfterReport) return
    if (signal?.aborted === true) return
    const state = streaks.get(agent.id)
    if (state === undefined || state.awaitingContinuation !== true) return
    state.awaitingContinuation = false
    try {
      agent.steer(
        createUserMessage({
          content: [{ type: 'text', text: continuation }],
          source: { kind: 'study-reminder' },
        }),
      )
      ctx.logger.info(
        'study-reminder: the reminder only produced a report in session %s; steering one more step in turn %d',
        agent.id,
        turn,
      )
    } catch (error) {
      ctx.logger.warn('study-reminder: steering session %s failed: %o', agent.id, error)
    }
  })

  ctx.on('session/disposed', (session) => {
    streaks.delete(session.id)
  })
}
