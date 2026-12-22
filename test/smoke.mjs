/**
 * Offline smoke tests for the dsh-study-mode three-package structure.
 *
 * Three host rows, three entry points, exercised through the same public
 * entry points the Harness uses (`Config` to resolve defaults, `apply` to
 * register listeners) with a fake Context that records listeners and fake
 * Agent/Session objects. No Harness process, no session persistence; the
 * archive tests write into fresh temporary directories and read them back.
 *
 * Volatile fields are exercised in their real resolved shape: `Config(...)`
 * returns lazy wrappers, exactly what the Loader passes to `apply()`.
 *
 * Run: node test/smoke.mjs
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  DEFAULT_STUDY_TEXTS,
  Config as StudyConfig,
  apply as studyApply,
  readConfig as readStudyConfig,
  resolveStudyText,
} from '../index.js'

import {
  ARCHIVE_LABELS,
  Config as ArchiveConfig,
  apply as archiveApply,
  archiveFileName,
  buildArchiveMarkdown,
  buildSessionHead,
  buildTurnBlock,
  isInternalUserText,
  parseLastTurn,
  sanitizeIdPart,
  sessionFileName,
  sessionMarker,
  summarizeTurn,
  textOfMessage,
} from '../packages/archive/lib/index.js'

import {
  DEFAULT_CONTINUATIONS,
  DEFAULT_TEXTS,
  REPORT_EXCERPT_CHARS,
  Config as ReminderConfig,
  apply as reminderApply,
  classifyAssistantMessage,
  digestReport,
  hasToolCall,
  readConfig as readReminderConfig,
  renderReminderText,
  resolveReminderText,
  textOfAssistantMessage,
} from '../packages/reminder/lib/index.js'

const TEXT = (text) => ({ type: 'text', text })
const REASONING = (text) => ({ type: 'reasoning', text })
const TOOL = (name = 'bash') => ({ type: 'tool-call', id: `call-${name}`, name, arguments: '{}' })

/** Build a plugin instance over fake services for one host row module. */
function harness(rowApply, Config, overrides = {}, options = {}) {
  const listeners = new Map()
  const logs = { info: [], warn: [] }
  const membershipOf = options.membership ?? (() => undefined)

  const ctx = {
    on(name, listener) {
      const bucket = listeners.get(name) ?? []
      bucket.push(listener)
      listeners.set(name, bucket)
      return () => {}
    },
    get(name) {
      if (name === 'agentTeams') return { tryMembership: (agent) => membershipOf(agent) }
      return options.services?.[name]
    },
    effect(fn, name) {
      // Mirror Cordis: run the setup, keep the returned disposer.
      return fn()
    },
    logger: {
      info: (...args) => logs.info.push(args),
      warn: (...args) => logs.warn.push(args),
    },
  }
  // Injected services land as ctx properties (the real Loader waits for them
  // before calling apply, so they exist at mount time).
  Object.assign(ctx, options.services)

  const config = Config(overrides)
  rowApply(ctx, config)

  const session = (id = 'session-a', origin = undefined) => ({ id, header: { id, origin } })
  const agent = (id = 'session-a') => {
    const steered = []
    return {
      id,
      steered,
      steer(message) {
        steered.push(message)
      },
    }
  }

  const emit = (name, ...args) => {
    for (const listener of listeners.get(name) ?? []) listener(...args)
  }

  /** Run the agent/pre-step waterfall the way AgentLoop does. */
  const preStep = async (targetAgent, messages = []) => {
    let index = 0
    const base = { kind: 'enter', messages }
    const call = async () => {
      const chain = listeners.get('agent/pre-step') ?? []
      const listener = chain[index]
      if (listener === undefined) return base
      index += 1
      return listener({ agent: targetAgent, messages }, call)
    }
    return call()
  }

  const assistant = (content, extra = {}) => ({
    type: 'assistant/message',
    data: { turn: 1, step: 1, message: { role: 'assistant', content }, stream: [], ...extra },
  })

  return {
    ctx,
    config,
    logs,
    session,
    agent,
    emit,
    preStep,
    assistant,
    turnStart: (turn = 2) => ({ type: 'turn/start', data: { turn } }),
    turnStopping: (targetAgent, turn = 1) => ({
      agent: targetAgent,
      turn,
      signal: { aborted: false },
    }),
  }
}

const fakeRes = () => {
  const res = {
    code: 0,
    headers: null,
    body: undefined,
    writeHead(code, headers) {
      res.code = code
      res.headers = headers
    },
    end(body) {
      res.body = body
    },
  }
  return res
}

// ===========================================================================
// A. study-mode row (the main package)
// ===========================================================================

// --- config defaults and legacy shims --------------------------------------

{
  const config = StudyConfig({})
  assert.equal(readStudyConfig(config.studyText, 'x'), '', 'default study text is empty')
  assert.equal(readStudyConfig(config.language, 'x'), 'zh-CN')
  assert.equal(readStudyConfig(config.includeSubagents, true), false)
  assert.equal(readStudyConfig(config.teamScope, 'x'), 'lead')
  assert.equal(readStudyConfig(undefined, 'fallback'), 'fallback')
  assert.equal(readStudyConfig(7, 0), 7, 'plain values still read')
  assert.equal(typeof config.studyText.get, 'function', 'volatile fields resolve to lazy wrappers')
}
{
  // The legacy single-row fields must be accepted (pre-split profiles keep
  // loading) even though the values are ignored.
  const config = StudyConfig({
    studyMode: true,
    archiveEnabled: true,
    archiveDir: '/tmp/old-archive',
    threshold: 20,
    repeat: true,
    continueAfterReport: true,
    text: '',
  })
  assert.equal(readStudyConfig(config.studyText, ''), '')
  assert.ok(config.studyMode, 'legacy fields resolve without failing')
}

// --- built-in study policy text per language --------------------------------

assert.match(resolveStudyText({ language: 'zh-CN' }), /学习模式/)
assert.match(resolveStudyText({ language: 'zh-CN' }), /启发式问题/)
assert.match(resolveStudyText({ language: 'zh-CN' }), /直接给答案/)
assert.match(resolveStudyText({ language: 'zh-TW' }), /學習模式/)
assert.match(resolveStudyText({ language: 'en' }), /Study mode/)
assert.match(resolveStudyText({ language: 'en' }), /just give me the answer/)
assert.equal(resolveStudyText({ language: 'en', studyText: '自定义策略' }), '自定义策略')
assert.equal(resolveStudyText({ language: 'en', studyText: '  ' }), DEFAULT_STUDY_TEXTS.en)
for (const language of ['zh-CN', 'zh-TW', 'en']) {
  assert.ok(DEFAULT_STUDY_TEXTS[language].length > 100, `${language}: policy text is present`)
}

// --- one policy injection per turn ------------------------------------------

{
  const h = harness(studyApply, StudyConfig)
  const s = h.session()
  const a = h.agent()
  h.emit('session/event', s, h.turnStart())
  h.emit('session/event', s, {
    type: 'user/message',
    data: { role: 'user', source: { kind: 'user' }, content: [TEXT('什么是闭包？')] },
  })
  const decision = await h.preStep(a)
  const pick = (d) => (d.messages ?? []).filter((m) => m.source?.kind === 'study-mode')
  assert.equal(pick(decision).length, 1, 'the first step of the turn injects the policy once')
  const [policy] = pick(decision)
  assert.equal(policy.role, 'user')
  assert.equal(policy.source.kind, 'study-mode')
  assert.match(policy.content[0].text, /学习模式/)
  assert.ok(decision.messages[0] === policy, 'the policy is prepended first')
  assert.equal(pick(await h.preStep(a)).length, 0, 'no second injection within the same turn')
}

{
  // A new turn injects again.
  const h = harness(studyApply, StudyConfig)
  const s = h.session()
  const a = h.agent()
  h.emit('session/event', s, h.turnStart(1))
  h.emit('session/event', s, {
    type: 'user/message',
    data: { role: 'user', source: { kind: 'user' }, content: [TEXT('第一问')] },
  })
  const count = (decision) =>
    (decision.messages ?? []).filter((m) => m.source?.kind === 'study-mode').length
  assert.equal(count(await h.preStep(a)), 1)
  assert.equal(count(await h.preStep(a)), 0)
  h.emit('session/event', s, { type: 'turn/start', data: { turn: 3 } })
  h.emit('session/event', s, {
    type: 'user/message',
    data: { role: 'user', source: { kind: 'user' }, content: [TEXT('第二问')] },
  })
  assert.equal(count(await h.preStep(a)), 1, 'the new turn injects again')
  assert.equal(count(await h.preStep(a)), 0)
}

{
  // Custom study text wins over the built-in one.
  const h = harness(studyApply, StudyConfig, { studyText: '我的教学策略' })
  const s = h.session()
  const a = h.agent()
  h.emit('session/event', s, h.turnStart())
  const decision = await h.preStep(a)
  const policy = (decision.messages ?? []).find((m) => m.source?.kind === 'study-mode')
  assert.match(policy.content[0].text, /我的教学策略/)
}

{
  // Subagents and teammates stay out of scope.
  const h = harness(studyApply, StudyConfig, {}, {
    membership: (candidate) => (candidate.id === 'teammate' ? { role: 'teammate' } : { role: 'lead' }),
  })
  const child = h.session('child', 'subagent')
  h.emit('session/event', child, { type: 'turn/start', data: { turn: 1 } })
  assert.equal(
    (await h.preStep({ id: 'child' })).messages.filter((m) => m.source?.kind === 'study-mode').length,
    0,
    'subagents get no policy',
  )
  const mate = h.session('teammate')
  h.emit('session/event', mate, { type: 'turn/start', data: { turn: 1 } })
  assert.equal(
    (await h.preStep({ id: 'teammate' })).messages.filter((m) => m.source?.kind === 'study-mode').length,
    0,
    'teammates get no policy',
  )
}

// ===========================================================================
// B. study-reminder row
// ===========================================================================

// --- config defaults ---------------------------------------------------------

{
  const config = ReminderConfig({})
  assert.equal(readReminderConfig(config.threshold, 0), 20, 'default threshold is 20')
  assert.equal(readReminderConfig(config.repeat, false), true)
  assert.equal(readReminderConfig(config.continueAfterReport, false), true)
  assert.equal(readReminderConfig(config.includeSubagents, true), false)
  assert.equal(readReminderConfig(config.teamScope, 'x'), 'lead')
  assert.equal(readReminderConfig(config.language, 'x'), 'zh-CN')
  assert.equal(typeof config.threshold.get, 'function', 'volatile fields resolve to lazy wrappers')
}

// --- built-in reminder text per language -------------------------------------

assert.match(resolveReminderText({ language: 'zh-CN' }), /进度提醒/)
assert.match(resolveReminderText({ language: 'zh-CN' }), /新增进展/)
assert.match(resolveReminderText({ language: 'zh-CN' }), /不要重复/)
assert.match(resolveReminderText({ language: 'zh-CN' }), /继续完成当前任务/)
assert.match(resolveReminderText({ language: 'zh-TW' }), /進度提醒/)
assert.match(resolveReminderText({ language: 'zh-TW' }), /繼續完成目前任務/)
assert.match(resolveReminderText({ language: 'en' }), /Progress nudge/)
assert.match(resolveReminderText({ language: 'en' }), /continue completing the current task/)
assert.match(resolveReminderText({ language: 'en', text: '自定义 {n}' }), /自定义 \{n\}/)
assert.equal(resolveReminderText({ language: 'en', text: '   ' }), DEFAULT_TEXTS.en)

for (const language of ['zh-CN', 'zh-TW', 'en']) {
  const template = resolveReminderText({ language })
  assert.doesNotMatch(template, /汇报之后再继续调用工具/, `${language}: no tool-only continuation`)
  assert.doesNotMatch(template, /全部完成|final conclusion/, `${language}: no completion escape hatch`)
}

// --- classification -----------------------------------------------------------

assert.equal(classifyAssistantMessage({ content: [TOOL()] }), 'silent')
assert.equal(classifyAssistantMessage({ content: [TOOL(), TEXT('  ')] }), 'silent')
assert.equal(classifyAssistantMessage({ content: [TEXT('完成一半')] }), 'reported')
assert.equal(classifyAssistantMessage({ content: [TEXT('完成'), TOOL()] }), 'reported')
assert.equal(classifyAssistantMessage({ content: [REASONING('思考…'), TOOL()] }), 'silent')
assert.equal(classifyAssistantMessage({ content: [] }), 'neutral')
assert.equal(classifyAssistantMessage({}), 'neutral')

// --- text extraction and report excerpt ---------------------------------------

assert.equal(textOfAssistantMessage({ content: [REASONING('思考'), TOOL()] }), '', 'reasoning is not user-visible text')
assert.equal(textOfAssistantMessage({ content: [TEXT(' 完成 A '), TOOL()] }), '完成 A')
assert.equal(textOfAssistantMessage({ content: [TEXT('一'), TEXT('二')] }), '一\n二')
assert.equal(hasToolCall({ content: [TEXT('完成')] }), false)
assert.equal(hasToolCall({ content: [TEXT('完成'), TOOL()] }), true)

assert.equal(digestReport('  完成 A。\n\n\n正在做 B。  '), '完成 A。\n\n正在做 B。', 'whitespace is normalised')
assert.equal(digestReport(''), '')
const longReport = 'x'.repeat(REPORT_EXCERPT_CHARS + 50)
assert.equal(digestReport(longReport).length, REPORT_EXCERPT_CHARS + 1, 'the cap plus the ellipsis')
assert.ok(digestReport(longReport).endsWith('…'))

// --- template rendering --------------------------------------------------------

const TEMPLATE = '首行 {n}\n【上一次】{last}\n尾行'
assert.equal(renderReminderText(TEMPLATE, { count: 3 }), '首行 3\n尾行', 'the {last} line disappears without a report')
assert.equal(
  renderReminderText(TEMPLATE, { count: 3, previousReport: '已完成 A' }),
  '首行 3\n【上一次】已完成 A\n尾行',
)
assert.equal(
  renderReminderText('包含 {n} 的原文：{last}', { count: 5, previousReport: '进度是 {n} 轮' }),
  '包含 5 的原文：进度是 {n} 轮',
  'braces inside the report are never re-interpreted',
)

// --- the reminder row end-to-end -----------------------------------------------

{
  const h = harness(reminderApply, ReminderConfig)
  const s = h.session()
  const a = h.agent()
  const silentRounds = (count) => {
    for (let i = 0; i < count; i += 1) h.emit('session/event', s, h.assistant([TOOL()]))
  }
  const injected = (decision) =>
    (decision.messages ?? []).filter((m) => m.source?.kind === 'study-reminder')

  silentRounds(19)
  assert.equal(injected(await h.preStep(a)).length, 0, 'nineteen silent rounds stay below the default threshold')
  silentRounds(1)
  const decision = await h.preStep(a)
  assert.equal(injected(decision).length, 1, 'the twentieth silent round injects one reminder')
  const [reminder] = injected(decision)
  assert.equal(reminder.role, 'user')
  assert.equal(reminder.source.kind, 'study-reminder')
  assert.match(reminder.content[0].text, /连续 20 轮/)
  assert.ok(reminder.id)
  assert.equal(h.logs.info.length, 1)

  // A text-only report is steered into one more step.
  h.emit('session/event', s, h.assistant([TEXT('已完成 A，正在执行 B，继续完成 C。')]))
  h.emit('agent/turn-stopping', h.turnStopping(a))
  assert.equal(a.steered.length, 1, 'the turn-stopping listener steers one more step')
  assert.equal(a.steered[0].source.kind, 'study-reminder')
  assert.match(a.steered[0].content[0].text, /继续完成当前任务/)

  // The report that answers a reminder is quoted by the next one.
  const h2 = harness(reminderApply, ReminderConfig)
  const s2 = h2.session()
  const a2 = h2.agent()
  const silent2 = (count) => {
    for (let i = 0; i < count; i += 1) h2.emit('session/event', s2, h2.assistant([TOOL()]))
  }
  const injected2 = (d) => (d.messages ?? []).filter((m) => m.source?.kind === 'study-reminder')
  silent2(20)
  assert.equal(injected2(await h2.preStep(a2)).length, 1)
  h2.emit('session/event', s2, h2.assistant([TEXT('已完成 A；B 正在做。'), TOOL()]))
  silent2(20)
  const text = injected2(await h2.preStep(a2))[0].content[0].text
  assert.match(text, /你上一次的汇报/)
  assert.match(text, /已完成 A；B 正在做。/)
}

{
  // Repeat cadence (20 → 40) and text reset.
  const h = harness(reminderApply, ReminderConfig)
  const s = h.session()
  const a = h.agent()
  const silentRounds = (count) => {
    for (let i = 0; i < count; i += 1) h.emit('session/event', s, h.assistant([TOOL()]))
  }
  const injected = async () =>
    ((await h.preStep(a)).messages ?? []).filter((m) => m.source?.kind === 'study-reminder')
  silentRounds(20)
  assert.equal((await injected()).length, 1, 'the twentieth silent round injects one reminder')
  silentRounds(19)
  assert.equal((await injected()).length, 0, 'thirty-nine rounds have not reached the next threshold')
  silentRounds(1)
  assert.equal((await injected()).length, 1, 'the fortieth silent round reminds again')
  h.emit('session/event', s, h.assistant([TEXT('已处理 3 个文件。')]))
  silentRounds(19)
  assert.equal((await injected()).length, 0, 'the report cleared the streak')
}

{
  // A new user turn resets the counter; interrupted steps are not rounds.
  const h = harness(reminderApply, ReminderConfig)
  const s = h.session()
  const a = h.agent()
  const silentRounds = (count) => {
    for (let i = 0; i < count; i += 1) h.emit('session/event', s, h.assistant([TOOL()]))
  }
  const injected = async () =>
    ((await h.preStep(a)).messages ?? []).filter((m) => m.source?.kind === 'study-reminder')
  silentRounds(6)
  h.emit('session/event', s, h.turnStart())
  silentRounds(19)
  assert.equal((await injected()).length, 0)
  silentRounds(1)
  assert.equal((await injected()).length, 1)

  for (let i = 0; i < 20; i += 1) h.emit('session/event', s, h.assistant([TOOL()], { interrupted: true }))
  assert.equal((await injected()).length, 0, 'interrupted steps are not rounds')
}

{
  // Subagents and teammates stay out of scope unless configured.
  const h = harness(reminderApply, ReminderConfig, {}, {
    membership: (candidate) => (candidate.id === 'teammate' ? { role: 'teammate' } : { role: 'lead' }),
  })
  const child = h.session('child', 'subagent')
  for (let i = 0; i < 20; i += 1) h.emit('session/event', child, h.assistant([TOOL()]))
  assert.equal(
    (await h.preStep({ id: 'child' })).messages.filter((m) => m.source?.kind === 'study-reminder').length,
    0,
    'subagents are skipped',
  )
  const mate = h.session('teammate')
  for (let i = 0; i < 20; i += 1) h.emit('session/event', mate, h.assistant([TOOL()]))
  assert.equal(
    (await h.preStep({ id: 'teammate' })).messages.filter((m) => m.source?.kind === 'study-reminder').length,
    0,
    'teamScope=lead skips teammates',
  )
}

{
  // Custom threshold and text; repeat:false reminds once per streak.
  const h = harness(reminderApply, ReminderConfig, { threshold: 1, text: '第 {n} 轮了，说话！' })
  const s = h.session()
  const a = h.agent()
  for (let i = 0; i < 1; i += 1) h.emit('session/event', s, h.assistant([TOOL()]))
  const decision = await h.preStep(a)
  const reminder = decision.messages.find((m) => m.source?.kind === 'study-reminder')
  assert.equal(reminder.content[0].text, '第 1 轮了，说话！')
}

// ===========================================================================
// C. study-archive row
// ===========================================================================

// --- pure helpers ------------------------------------------------------------

assert.equal(textOfMessage({ content: [TEXT('  你好 ')] }), '你好', 'textOfMessage reads user-shaped messages')
assert.equal(sanitizeIdPart('abc12345-6789-uuid'), 'abc12345-678')
assert.equal(sanitizeIdPart('../evil path/中文字符'), '..-evil-path', 'dots are allowed chars; separators collapse to hyphens')
assert.equal(sanitizeIdPart(''), 'session')

const when = new Date(2026, 11, 19, 14, 30, 5) // 2026-12-19 local time
assert.equal(archiveFileName({ sessionId: 'sess-1', turn: 3, when }), '2026-12-19-sess-1-turn3.md')
assert.equal(archiveFileName({ sessionId: 'sess-1', turn: 3, when, revision: 2 }), '2026-12-19-sess-1-turn3-r2.md')

{
  const markdown = buildArchiveMarkdown({
    sessionId: 'abc12345-6789',
    turn: 2,
    when,
    entries: [
      { role: 'user', text: '什么是闭包？' },
      { role: 'assistant', text: '先说你的理解：函数把变量带出了定义的作用域。' },
      { role: 'user', text: '那应用场景呢？' },
    ],
    language: 'zh-CN',
  })
  assert.match(markdown, /^# 学习笔记 · 2026-12-19/)
  assert.match(markdown, /会话: `abc12345-6789`/)
  assert.match(markdown, /轮次: 2/)
  assert.match(markdown, /归档时间: 2026-12-19T14:30:05/)
  assert.match(markdown, /## 提问 1\n\n什么是闭包？/)
  assert.match(markdown, /## 回答要点 1\n\n先说你的理解/)
  assert.match(markdown, /## 提问 2\n\n那应用场景呢？/)
  assert.ok(markdown.endsWith('\n'))
  const en = buildArchiveMarkdown({ sessionId: 's', turn: 1, when, entries: [{ role: 'user', text: 'hi' }], language: 'en' })
  assert.match(en, /## Question 1/)
  assert.ok(ARCHIVE_LABELS['zh-CN'] && ARCHIVE_LABELS.en)
}

// --- internal user messages are not archived as questions --------------------

{
  const contextRefresh = [
    'The following information describes your current session. It replaces earlier versions of this context,',
    'including any retained in conversation summaries.',
    '',
    'Current working directory: "/Users/demo/project/study".',
    '</system-reminder>',
  ].join('\n')
  assert.equal(isInternalUserText(contextRefresh), true, 'session-context refreshes are internal')
  assert.equal(isInternalUserText('Time sampled while preparing turn 5, step 1: 2026-12-19T14:42:18+08:00'), true)
  assert.equal(isInternalUserText('帮我介绍一下 doris 建表的一些语法'), false, 'real questions are kept')
  assert.equal(isInternalUserText(DEFAULT_STUDY_TEXTS['zh-CN']), true, 'our study policy is internal')
  assert.equal(isInternalUserText(DEFAULT_TEXTS['zh-CN']), true, 'our progress reminder is internal')
  assert.equal(isInternalUserText(''), false)
  assert.equal(isInternalUserText(undefined), false)
}

// --- session mode: helpers ---------------------------------------------------

assert.equal(sessionFileName({ sessionId: 'session-81b94d58' }), 'session-81b9.md')
const headWhen = new Date(2026, 11, 19, 9, 0, 0)
const head = buildSessionHead({ sessionId: 's1', when: headWhen, language: 'zh-CN' })
assert.match(head, /^# 学习笔记 · 2026-12-19/)
assert.match(head, /创建时间: 2026-12-19T09:00:00/)
assert.equal(sessionMarker(5, headWhen), '<!-- dsh-study-archive:last-turn=5 updated=2026-12-19T01:00:00.000Z -->')
assert.equal(parseLastTurn('前言\n<!-- dsh-study-archive:last-turn=3 updated=x -->\n尾'), 3)
assert.equal(parseLastTurn('没有标记'), 0)
{
  const block = buildTurnBlock({ turn: 1, entries: [{ role: 'user', text: '问' }], language: 'zh-CN' })
  assert.match(block, /^## 轮次 1/)
  assert.match(block, /## 提问 1/)
  const block2 = buildTurnBlock({
    turn: 2,
    entries: [{ role: 'user', text: '问二' }],
    language: 'zh-CN',
    questionOffset: 1,
    answerOffset: 1,
  })
  assert.match(block2, /## 提问 2\n\n问二/, 'numbering continues across turns of one file')
}

// --- session mode end-to-end: append, marker dedupe, restart continuation ----

{
  const dir = mkdtempSync(join(tmpdir(), 'dsh-study-companion-'))
  try {
    const file = join(dir, 'flt01.md')
    // Turn 1.
    let h = harness(archiveApply, ArchiveConfig, { archiveDir: dir, archiveMode: 'session' })
    let s = h.session('flt01')
    let a = h.agent('flt01')
    h.emit('session/event', s, { type: 'turn/start', data: { turn: 1 } })
    h.emit('session/event', s, {
      type: 'user/message',
      data: { role: 'user', source: { kind: 'user' }, content: [TEXT('第一问')] },
    })
    h.emit('session/event', s, h.assistant([TEXT('第一答')]))
    h.emit('agent/turn-stopping', h.turnStopping(a, 1))

    assert.equal(readdirSync(dir).length, 1, 'one file for the whole conversation')
    let text = readFileSync(file, 'utf8')
    assert.match(text, /^# 学习笔记 · \d{4}-\d\d-\d\d/)
    assert.match(text, /## 轮次 1\n\n## 提问 1\n\n第一问/)
    assert.equal(parseLastTurn(text), 1)

    // Same-turn steering addition lands as a 补充 sub-block, marker stays 1.
    h.emit('session/event', s, h.assistant([TEXT('补充一点。')]))
    h.emit('agent/turn-stopping', h.turnStopping(a, 1))
    text = readFileSync(file, 'utf8')
    assert.match(text, /### 补充 · .*\n\n- \*\*回答要点\*\*: 补充一点。/)
    assert.equal(parseLastTurn(text), 1, 'the marker still records turn 1')

    // Turn 2 appends as a new block; numbering continues (提问 2).
    h.emit('session/event', s, { type: 'turn/start', data: { turn: 2 } })
    h.emit('session/event', s, {
      type: 'user/message',
      data: { role: 'user', source: { kind: 'user' }, content: [TEXT('第二问')] },
    })
    h.emit('session/event', s, h.assistant([TEXT('第二答')]))
    h.emit('agent/turn-stopping', h.turnStopping(a, 2))
    text = readFileSync(file, 'utf8')
    assert.match(text, /## 轮次 2/)
    assert.match(text, /## 提问 2\n\n第二问/, 'question numbering continues across turns')
    assert.equal(parseLastTurn(text), 2)
    assert.equal(readdirSync(dir).length, 1, 'still exactly one file')

    // "Restart": a fresh plugin instance (empty memory) continues the same
    // session — the tail marker prevents duplicates.
    h = harness(archiveApply, ArchiveConfig, { archiveDir: dir, archiveMode: 'session' })
    s = h.session('flt01')
    a = h.agent('flt01')
    h.emit('session/event', s, { type: 'turn/start', data: { turn: 3 } })
    h.emit('session/event', s, {
      type: 'user/message',
      data: { role: 'user', source: { kind: 'user' }, content: [TEXT('第三问')] },
    })
    h.emit('session/event', s, h.assistant([TEXT('第三答')]))
    h.emit('agent/turn-stopping', h.turnStopping(a, 3))
    text = readFileSync(file, 'utf8')
    assert.match(text, /## 轮次 3\n\n## 提问 3\n\n第三问/)
    assert.equal(parseLastTurn(text), 3)
    assert.equal(text.match(/## 轮次 /g).length, 3, 'exactly three turn blocks — no duplicates')
    assert.equal(readdirSync(dir).length, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// --- turn mode end-to-end: internal messages stay out, real ones stay in -----

{
  const dir = mkdtempSync(join(tmpdir(), 'dsh-study-companion-'))
  try {
    const h = harness(archiveApply, ArchiveConfig, { archiveMode: 'turn', archiveDir: dir })
    const s = h.session('flt01')
    const a = h.agent('flt01')
    h.emit('session/event', s, { type: 'turn/start', data: { turn: 1 } })
    h.emit('session/event', s, {
      type: 'user/message',
      data: {
        role: 'user',
        source: { kind: 'user', rpcId: 'r1', clientTimeZone: 'Asia/Shanghai' },
        content: [TEXT('帮我介绍一下 doris 建表的一些语法')],
      },
    })
    h.emit('session/event', s, {
      type: 'user/message',
      data: {
        role: 'user',
        source: { kind: 'runtime-context', form: 'snapshot', sections: [] },
        content: [TEXT('<system-reminder>\nThe following information describes your current session…\n</system-reminder>')],
      },
    })
    h.emit('session/event', s, {
      type: 'user/message',
      data: {
        role: 'user',
        source: { kind: 'time-context', form: 'snapshot', sections: [] },
        content: [TEXT('Time sampled while preparing turn 5, step 1: 2026-12-19T14:42:18+08:00[Asia/Shanghai].')],
      },
    })
    h.emit('session/event', s, {
      type: 'user/message',
      data: { role: 'user', source: { kind: 'study-mode' }, content: [TEXT(DEFAULT_STUDY_TEXTS['zh-CN'])] },
    })
    h.emit('session/event', s, {
      type: 'user/message',
      data: { role: 'user', content: [TEXT('Time sampled while preparing turn 9, step 1: …')] },
    })
    h.emit('session/event', s, h.assistant([TOOL()]))
    h.emit('session/event', s, h.assistant([TEXT('Doris 建表用 CREATE TABLE，分桶用 DISTRIBUTED BY HASH。')]))
    h.emit('agent/turn-stopping', h.turnStopping(a, 1))

    const files = readdirSync(dir)
    assert.equal(files.length, 1, 'one note per archived turn')
    assert.match(files[0], /^\d{4}-\d\d-\d\d-flt01-turn1\.md$/, 'date prefix + session id + turn number')
    const note = readFileSync(join(dir, files[0]), 'utf8')
    assert.match(note, /帮我介绍一下 doris 建表的一些语法/, 'the real question is archived')
    assert.doesNotMatch(note, /学习模式 ·/, 'the injected policy is not archived')
    assert.doesNotMatch(note, /describes your current session/, 'runtime-context is not archived')
    assert.doesNotMatch(note, /Time sampled/, 'time-context is not archived, by kind or by fallback')
    assert.match(note, /## 提问 1\n\n帮我介绍一下/, 'the real question is 提问 1')
    assert.match(note, /Doris 建表用 CREATE TABLE/)

    // A second boundary over the same unchanged turn writes nothing more.
    h.emit('agent/turn-stopping', h.turnStopping(a, 1))
    assert.equal(readdirSync(dir).length, 1, 'no duplicate note for an unchanged turn')

    // Steering appended one more assistant text; the revision lands as -r1.
    h.emit('session/event', s, h.assistant([TEXT('补充：代理层可能缓冲 SSE。')]))
    h.emit('agent/turn-stopping', h.turnStopping(a, 1))
    const after = readdirSync(dir).sort()
    assert.equal(after.length, 2, 'the revision is a separate note')
    const revisionNote = after.find((name) => name.includes('turn1-r1'))
    assert.ok(revisionNote, 'the revision file exists')
    assert.match(readFileSync(join(dir, revisionNote), 'utf8'), /补充：代理层可能缓冲 SSE。/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

{
  // Empty directory: the row runs but writes nothing.
  const dir = mkdtempSync(join(tmpdir(), 'dsh-study-companion-'))
  try {
    const h = harness(archiveApply, ArchiveConfig, { archiveDir: dir })
    const s = h.session()
    const a = h.agent()
    h.emit('session/event', s, { type: 'turn/start', data: { turn: 1 } })
    h.emit('agent/turn-stopping', h.turnStopping(a, 1))
    assert.equal(readdirSync(dir).length, 0, 'an empty transcript writes nothing')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

{
  // Subagents and teammates are not archived unless configured.
  const dir = mkdtempSync(join(tmpdir(), 'dsh-study-companion-'))
  try {
    const h = harness(archiveApply, ArchiveConfig, { archiveDir: dir }, {
      membership: (candidate) => (candidate.id === 'teammate' ? { role: 'teammate' } : { role: 'lead' }),
    })
    const child = h.session('child', 'subagent')
    h.emit('session/event', child, { type: 'user/message', data: { role: 'user', content: [TEXT('子代理问题')] } })
    h.emit('agent/turn-stopping', { agent: { id: 'child' }, turn: 1, signal: { aborted: false } })
    assert.equal(readdirSync(dir).length, 0, 'subagent sessions are not archived')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// --- probe route: "test write" from the Settings page ------------------------

{
  const dir = mkdtempSync(join(tmpdir(), 'dsh-study-companion-'))
  try {
    const registered = []
    harness(archiveApply, ArchiveConfig, { archiveDir: dir }, {
      services: { webServer: { register: (spec) => (registered.push(spec), () => {}) } },
    })
    assert.equal(registered.length, 1, 'the probe route registers once')
    assert.equal(registered[0].kind, 'exact')
    assert.equal(registered[0].path, '/study-archive/test-archive')

    const res = fakeRes()
    registered[0].handler({}, res)
    assert.equal(res.code, 200)
    assert.equal(res.headers['Content-Type'], 'application/json')
    const payload = JSON.parse(res.body)
    assert.equal(payload.ok, true)
    assert.match(payload.file, /study-archive-probe\.md$/)
    assert.ok(readdirSync(dir).includes('study-archive-probe.md'), 'the probe note lands in the vault')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
{
  // Not configured: 400 with a structured reason.
  let handler
  harness(archiveApply, ArchiveConfig, {}, {
    services: { webServer: { register: (spec) => ((handler = spec.handler), () => {}) } },
  })
  const res = fakeRes()
  handler({}, res)
  assert.equal(res.code, 400)
  const payload = JSON.parse(res.body)
  assert.equal(payload.ok, false)
  assert.equal(payload.reason, 'not-configured')
}
{
  // Unwritable directory: 500 with the OS error, no throw.
  let handler
  const h = harness(archiveApply, ArchiveConfig, { archiveDir: '/proc/definitely-not-writable' }, {
    services: { webServer: { register: (spec) => ((handler = spec.handler), () => {}) } },
  })
  const res = fakeRes()
  handler({}, res)
  assert.equal(res.code, 500)
  const payload = JSON.parse(res.body)
  assert.equal(payload.ok, false)
  assert.ok(payload.error.length > 0)
  assert.ok(h.logs.warn.length >= 1, 'the failure is logged, not thrown')
}

// --- AI summary: summarizeTurn + opt-in e2e ---------------------------------

{
  const calls = []
  const llm = {
    stream({ messages } = {}) {
      calls.push(messages)
      return (async function* () {
        yield { type: 'block-end', index: 0, block: { type: 'text', text: '要点 1：理解闭包的作用域。' } }
        yield { type: 'block-end', index: 1, block: { type: 'text', text: '要点 2：注意循环引用。' } }
        yield { type: 'finish', index: 1 }
      })()
    },
  }
  const summary = await summarizeTurn(llm, {
    entries: [
      { role: 'user', text: '解释一下闭包' },
      { role: 'assistant', text: '闭包是函数与其词法作用域的组合。' },
    ],
    language: 'zh-CN',
  })
  assert.match(summary, /要点 1/)
  assert.match(summary, /要点 2/)
  assert.equal(calls.length, 1, 'exactly one model call')
  const promptText = calls[0][0].content[0].text
  assert.match(promptText, /学习笔记助手/)
  assert.match(promptText, /解释一下闭包/)
}
{
  // stream() throwing propagates to the caller (which logs it).
  const llm = { stream() { throw new Error('boom') } }
  await assert.rejects(
    () => summarizeTurn(llm, { entries: [{ role: 'user', text: 'x' }] }),
    /boom/,
  )
}
{
  // aiSummary off by default: the model is never called.
  const dir = mkdtempSync(join(tmpdir(), 'dsh-study-companion-'))
  try {
    const calls = []
    const h = harness(archiveApply, ArchiveConfig, { archiveDir: dir, archiveMode: 'session' }, {
      services: { llm: { stream(...a) { calls.push(a); return (async function* () { yield { type: 'finish', index: 0 } })() } } },
    })
    const s = h.session('sum01')
    const a = h.agent('sum01')
    h.emit('session/event', s, { type: 'turn/start', data: { turn: 1 } })
    h.emit('session/event', s, { type: 'user/message', data: { role: 'user', source: { kind: 'user' }, content: [TEXT('问')] } })
    h.emit('session/event', s, h.assistant([TEXT('答')]))
    h.emit('agent/turn-stopping', h.turnStopping(a, 1))
    await new Promise((r) => setTimeout(r, 10))
    assert.equal(calls.length, 0, 'aiSummary defaults to off → no model call')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
{
  // aiSummary on: an AI 摘要 section is appended into the session file,
  // before the tail marker.
  const dir = mkdtempSync(join(tmpdir(), 'dsh-study-companion-'))
  try {
    const h = harness(archiveApply, ArchiveConfig, { aiSummary: true, archiveDir: dir, archiveMode: 'session' }, {
      services: {
        llm: { stream() {
          return (async function* () {
            yield { type: 'block-end', index: 0, block: { type: 'text', text: '要点：SSE 单向推送、WebSocket 全双工，选型取决于交互方向。' } }
            yield { type: 'finish', index: 0 }
          })()
        } },
      },
    })
    const s = h.session('sum02')
    const a = h.agent('sum02')
    h.emit('session/event', s, { type: 'turn/start', data: { turn: 1 } })
    const longQ = '详细解释一下 SSE 和 WebSocket 的适用场景、协议层面的差异与实际选型依据，并说明反向代理层对两者的影响。'
    h.emit('session/event', s, { type: 'user/message', data: { role: 'user', source: { kind: 'user' }, content: [TEXT(longQ)] } })
    h.emit('session/event', s, h.assistant([TEXT('SSE 是单向服务器推送协议，基于 HTTP 长连接；WebSocket 是全双工协议，需要协议升级。二者选型取决于交互方向与代理层支持。')]))
    h.emit('agent/turn-stopping', h.turnStopping(a, 1))
    await new Promise((r) => setTimeout(r, 20))
    const note = readFileSync(join(dir, 'sum02.md'), 'utf8')
    assert.match(note, /### AI 摘要 · 轮次 1/)
    assert.match(note, /要点：SSE 单向推送/)
    assert.ok(
      note.lastIndexOf('dsh-study-archive:last-turn') > note.indexOf('AI 摘要'),
      'the tail marker stays last',
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
{
  // Failure path: llm.stream throws → warn only, faithful note still exists.
  const dir = mkdtempSync(join(tmpdir(), 'dsh-study-companion-'))
  try {
    const h = harness(archiveApply, ArchiveConfig, { aiSummary: true, archiveDir: dir, archiveMode: 'session' }, {
      services: { llm: { stream() { throw new Error('provider down') } } },
    })
    const s = h.session('sum03')
    const a = h.agent('sum03')
    h.emit('session/event', s, { type: 'turn/start', data: { turn: 1 } })
    h.emit('session/event', s, { type: 'user/message', data: { role: 'user', source: { kind: 'user' }, content: [TEXT('这个问题足够长，能够通过最小说入字符门槛的检查逻辑，从而真正触发一次模型调用的调度路径。补充足够的背景信息与上下文细节，确保归档行的守卫条件被满足，进而走到模型调用的分支并在此处按预期失败。')] } })
    h.emit('agent/turn-stopping', h.turnStopping(a, 1))
    await new Promise((r) => setTimeout(r, 10))
    assert.ok(h.logs.warn.length >= 1, 'the failure is logged')
    assert.equal(readdirSync(dir).length, 1, 'the faithful note still exists')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

console.log('dsh-study-companion smoke test: all assertions passed')
