/**
 * dsh-study-mode-archive — the turn-archive row of dsh-study-mode.
 *
 * Two archive granularities, chosen by the `archiveMode` setting:
 *
 * - **`turn`** (一轮一文件): every turn becomes its own note
 *   `YYYY-MM-DD-<session>-turn<N>.md`; steering additions land as `-rK`
 *   revision notes. Immutable snapshots.
 * - **`session`** (一会话一文件, default): all turns of one session append
 *   into a single `<session>.md`, one `## 轮次 N` block per turn. The file
 *   is never rewritten — turns are appended at their own turn boundary, and
 *   a tail marker (`<!-- dsh-study-archive:last-turn=N … -->`) records how
 *   far appending has gone so an app restart cannot duplicate turns.
 *
 * Only genuine user input is archived: the session log marks every user
 * message with a structured `source.kind`, and only kind 'user' is the human
 * (runtime-context / time-context / skill-catalog snapshots and this plugin
 * family's own injected messages are machinery talking to the model). For
 * logs without a source, the text heuristics in {@link isInternalUserText}
 * are the fallback.
 *
 * **AI summary (opt-in, `aiSummary`)**: after the faithful note is on disk,
 * the row fires a single-attempt `ctx.llm.stream()` call that condenses the
 * turn into 3-5 study takeaways and appends them as an `AI 摘要` section.
 * The call is fire-and-forget (never delays the turn boundary) and every
 * failure lands in the log only. Runtime peers (`@deepseek-ai/dsh-llm`) are
 * provided by the kernel.
 *
 * Kept dependency-free of the main package on purpose (subpackage purity).
 *
 * @module dsh-study-mode-archive
 */

import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import z from '@deepseek-ai/schemastery'

/** Plugin row name used by the Loader and diagnostics. */
export const name = 'study-archive'

/**
 * Hard-depend on `webServer` so the Loader waits for the HTTP server before
 * `apply()` registers the probe route — a `ctx.get()` at mount time is racy
 * and would silently skip the route.
 */
export const inject = ['webServer']

const MARKER_PREFIX = '<!-- dsh-study-archive:last-turn='

/** Archive note section labels per language. */
export const ARCHIVE_LABELS = {
  'zh-CN': {
    title: '学习笔记',
    question: '提问',
    answer: '回答要点',
    session: '会话',
    turn: '轮次',
    archived: '归档时间',
    created: '创建时间',
    updated: '更新时间',
    supplement: '补充',
    aiSummary: 'AI 摘要',
  },
  'zh-TW': {
    title: '學習筆記',
    question: '提問',
    answer: '回答要點',
    session: '會話',
    turn: '輪次',
    archived: '歸檔時間',
    created: '建立時間',
    updated: '更新時間',
    supplement: '補充',
    aiSummary: 'AI 摘要',
  },
  en: {
    title: 'Study notes',
    question: 'Question',
    answer: 'Answer points',
    session: 'Session',
    turn: 'Turn',
    archived: 'Archived at',
    created: 'Created',
    updated: 'Updated',
    supplement: 'Addendum',
    aiSummary: 'AI summary',
  },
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

/** Built-in AI summary prompts per language. */
export const SUMMARY_PROMPTS = {
  'zh-CN': '你是学习笔记助手。请把下面的对话内容浓缩为 3-5 条「学习要点」，只输出要点列表本身，不要寒暄或复述原文：',
  'zh-TW': '你是學習筆記助手。請把下面的對話內容濃縮為 3-5 條「學習要點」，只輸出要點列表本身，不要寒暄或複述原文：',
  en: 'You are a study-notes assistant. Condense the following conversation into 3-5 study takeaways. Output only the list itself, no preamble:',
}

/** Upper bound for the transcript fed to the summarization call (token guard). */
export const SUMMARY_MAX_INPUT_CHARS = 6000

/** Minimum transcript size before a summary call is worth spending tokens. */
export const SUMMARY_MIN_INPUT_CHARS = 80

/**
 * One-shot model call: summarize a turn transcript via `ctx.llm.stream()`.
 * Single-attempt (direct callers are single-attempt by contract); folds only
 * `block-end` chunks carrying TEXT blocks — reasoning blocks are skipped.
 * Throws bubble to the caller, which logs them.
 */
export async function summarizeTurn(llm, { entries, language = 'zh-CN', maxInputChars = SUMMARY_MAX_INPUT_CHARS } = {}) {
  const prompt = SUMMARY_PROMPTS[language] ?? SUMMARY_PROMPTS['zh-CN']
  const transcript = (entries ?? [])
    .map((e) => `${e?.role === 'user' ? '问' : '答'}：${String(e?.text ?? '').trim()}`)
    .filter((s) => s.length > 2)
    .join('\n\n')
  if (transcript.length === 0) return ''
  const bounded = transcript.length > maxInputChars
    ? transcript.slice(0, maxInputChars) + '\n…（超长部分已截断）'
    : transcript
  const stream = llm.stream({
    messages: [createUserMessage({
      content: [{ type: 'text', text: `${prompt}\n\n${bounded}` }],
    })],
  })
  const parts = []
  for await (const chunk of stream) {
    if (chunk?.type === 'block-end' && chunk.block?.type === 'text' && typeof chunk.block.text === 'string') {
      const t = chunk.block.text.trim()
      if (t.length > 0) parts.push(t)
    }
  }
  return parts.join('\n').trim()
}

/** User-facing configuration; every field is editable from Settings. */
export const Config = z.object({
  aiSummary: z
    .boolean()
    .default(false)
    .volatile()
    .description(
      'AI 摘要：每轮归档时额外调用一次模型生成本轮学习要点，追加在笔记末尾。会消耗少量 token；调用失败只记日志，不影响笔记本身。默认关闭。',
    ),
  archiveMode: z
    .union([z.const('session'), z.const('turn')])
    .default('session')
    .volatile()
    .description(
      '归档粒度：session = 一个会话一个 md（所有轮次追加进同一文件，推荐）；turn = 一轮问答一个 md（文件名带轮次号）。随时可切换，切换只影响之后的轮次。',
    ),
  archiveDir: z
    .string()
    .default('')
    .volatile()
    .description('归档目录的绝对路径，例如 Obsidian vault 里的一个文件夹。留空时不归档。'),
  includeSubagents: z
    .boolean()
    .default(false)
    .volatile()
    .description('是否同样归档 subagent 子代理会话。默认 false。'),
  teamScope: z
    .union([z.const('lead'), z.const('all')])
    .default('lead')
    .volatile()
    .description('启用「智能体团队」时的归档范围：lead = 只归档 Lead 与独立智能体；all = 团队成员也归档。'),
  language: z
    .union([z.const('en'), z.const('zh-CN'), z.const('zh-TW')])
    .default('zh-CN')
    .volatile()
    .description('归档笔记标签的语言：en / zh-CN / zh-TW。'),
})

/**
 * Whether one user-role text is a harness-internal notice, not something the
 * human typed. Fallback for logs whose user/message events carry no
 * structured `source.kind`; the structured check (`source.kind === 'user'`)
 * is the primary rule in `apply()`.
 */
export function isInternalUserText(text) {
  const t = String(text ?? '')
  if (t.length === 0) return false
  if (t.includes('<system-reminder>')) return true
  const prefixes = [
    'The following information describes your current session',
    'Time sampled while preparing turn',
    '【学习模式 ·',
    '【進度提醒 ·',
    '【进度提醒 ·',
    '【進度提醒續 ·',
    '【进度提醒续 ·',
    '[Study mode —',
    '[Progress nudge',
  ]
  return prefixes.some((p) => t.startsWith(p))
}

/** Extract the visible text of any surface message (user or assistant). */
export function textOfMessage(message) {
  const parts = []
  for (const block of message?.content ?? []) {
    if (block?.type === 'text' && typeof block.text === 'string') {
      const text = block.text.trim()
      if (text.length > 0) parts.push(text)
    }
  }
  return parts.join('\n').trim()
}

/** Make one filesystem- and human-safe id part for an archive filename. */
export function sanitizeIdPart(id, max = 12) {
  const safe = String(id ?? 'session')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return (safe.length > 0 ? safe : 'session').slice(0, max)
}

/** Build one per-turn archive filename (`YYYY-MM-DD-<session>-turn<N>[-rK].md`). */
export function archiveFileName({ sessionId, turn, when = new Date(), revision = 0 }) {
  const y = when.getFullYear()
  const m = String(when.getMonth() + 1).padStart(2, '0')
  const d = String(when.getDate()).padStart(2, '0')
  const suffix = revision > 0 ? `-r${revision}` : ''
  return `${y}-${m}-${d}-${sanitizeIdPart(sessionId)}-turn${turn}${suffix}.md`
}

/** Build the session-mode filename (`<session>.md`; stable across restarts —
 * no date, because the "first date" is not recoverable after a restart while
 * the session id is the only stable key of a conversation). */
export function sessionFileName({ sessionId }) {
  return `${sanitizeIdPart(sessionId)}.md`
}

/** Local `YYYY-MM-DDTHH:MM:SS` stamp. */
function stampOf(when) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}T${pad(when.getHours())}:${pad(when.getMinutes())}:${pad(when.getSeconds())}`
}

/** Session-mode file head, written once at file creation. */
export function buildSessionHead({ sessionId, when = new Date(), language = 'zh-CN' }) {
  const labels = ARCHIVE_LABELS[language] ?? ARCHIVE_LABELS['zh-CN']
  return [
    `# ${labels.title} · ${stampOf(when).slice(0, 10)}`,
    '',
    `- ${labels.session}: \`${sanitizeIdPart(sessionId, 36)}\``,
    `- ${labels.created}: ${stampOf(when)}`,
    '',
  ].join('\n')
}

/** The invisible tail marker recording how far appending has gone. */
export function sessionMarker(turn, when = new Date()) {
  return `${MARKER_PREFIX}${turn} updated=${when.toISOString()} -->`
}

/** Parse the last-turn number from a session file's text (0 when absent). */
export function parseLastTurn(text) {
  const matches = String(text ?? '').matchAll(/<!-- dsh-study-archive:last-turn=(\d+)[^>]*-->/g)
  let last = 0
  for (const match of matches) last = Number(match[1])
  return last
}

/**
 * Build one turn block for session mode (`## 轮次 N` + question/answer
 * sections). `questionOffset`/`answerOffset` continue the numbering across
 * turns of the same file.
 */
export function buildTurnBlock({
  turn,
  entries,
  language = 'zh-CN',
  questionOffset = 0,
  answerOffset = 0,
}) {
  const labels = ARCHIVE_LABELS[language] ?? ARCHIVE_LABELS['zh-CN']
  const lines = [`## ${labels.turn} ${turn}`, '']
  let question = questionOffset
  let answer = answerOffset
  for (const entry of entries ?? []) {
    const text = typeof entry?.text === 'string' ? entry.text.trim() : ''
    if (text.length === 0) continue
    if (entry.role === 'user') {
      question += 1
      lines.push(`## ${labels.question} ${question}`)
    } else {
      answer += 1
      lines.push(`## ${labels.answer} ${answer}`)
    }
    lines.push('')
    lines.push(text)
    lines.push('')
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()
}

/** Count the question/answer headings already present in a session file. */
function countHeadings(text, language) {
  const labels = ARCHIVE_LABELS[language] ?? ARCHIVE_LABELS['zh-CN']
  const questions = [...String(text ?? '').matchAll(new RegExp(`^## ${labels.question} \\d+$`, 'gm'))].length
  const answers = [...String(text ?? '').matchAll(new RegExp(`^## ${labels.answer} \\d+$`, 'gm'))].length
  return { questionOffset: questions, answerOffset: answers }
}

/** Render one whole per-turn note (turn mode). */
export function buildArchiveMarkdown({ sessionId, turn, when = new Date(), entries, language = 'zh-CN' }) {
  const labels = ARCHIVE_LABELS[language] ?? ARCHIVE_LABELS['zh-CN']
  const lines = []
  lines.push(`# ${labels.title} · ${stampOf(when).slice(0, 10)}`)
  lines.push('')
  lines.push(`- ${labels.session}: \`${sanitizeIdPart(sessionId, 36)}\``)
  lines.push(`- ${labels.turn}: ${turn}`)
  lines.push(`- ${labels.archived}: ${stampOf(when)}`)
  lines.push('')
  lines.push(buildTurnBlock({ turn, entries, language }))
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
}

/**
 * Register the archive row: fold committed session events into per-turn
 * transcripts and archive at the turn boundary, in the configured
 * granularity.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx plugin context.
 * @param {object} config resolved row configuration (volatile wrappers accepted).
 */
export function apply(ctx, config) {
  const archiveDir = typeof readConfig(config?.archiveDir, '') === 'string' ? readConfig(config?.archiveDir, '').trim() : ''
  const archiveMode = readConfig(config?.archiveMode, 'session') === 'turn' ? 'turn' : 'session'
  const includeSubagents = readConfig(config?.includeSubagents, false) === true
  const teamScope = readConfig(config?.teamScope, 'lead') === 'all' ? 'all' : 'lead'
  const language = readConfig(config?.language, 'zh-CN')
  const aiSummary = readConfig(config?.aiSummary, false) === true

  /** session id → per-session bookkeeping. */
  const sessions = new Map()

  const stateOf = (sessionId) => {
    let state = sessions.get(sessionId)
    if (state === undefined) {
      state = {
        currentTurn: 0,
        transcript: [],
        // turn mode
        archivedTurn: 0,
        archivedCount: 0,
        archivedRevision: 0,
        archivedFile: null,
        // session mode
        appendedTurn: 0,
        appendedCount: 0,
        // AI summary (once per turn)
        summarizedTurn: 0,
      }
      sessions.set(sessionId, state)
    }
    return state
  }

  const inScope = (session) => includeSubagents || session.header?.origin !== 'subagent'

  ctx.on('session/event', (session, event) => {
    if (event?.type === 'turn/start') {
      // A new user turn opens a fresh transcript; only in-scope sessions are
      // tracked at all, so out-of-scope pre-step targets stay undefined.
      if (!inScope(session)) return
      const state = stateOf(session.id)
      state.currentTurn = Number(event.data?.turn ?? 0) || state.currentTurn
      state.transcript = []
      return
    }
    if (event?.type !== 'assistant/message' && event?.type !== 'user/message') return

    // A cut-off attempt is not a completed message; the interrupted flag
    // marks the durable message written when the stream was aborted.
    if (event.type === 'assistant/message' && event.data?.interrupted === true) return
    if (!inScope(session)) return

    const state = stateOf(session.id)

    // The user/message payload is the message itself; assistant/message wraps
    // it in `message`.
    const raw = event.type === 'user/message' ? event.data : event.data?.message
    const message = event.type === 'user/message' ? (raw?.content !== undefined ? raw : { content: raw }) : raw
    const text = textOfMessage(message)

    // User side: only the human is archived. The structured source.kind is
    // the primary rule ('user' = the human); the text heuristics cover logs
    // without a source.
    const sourceKind = event.type === 'user/message' ? event.data?.source?.kind : undefined
    const internal =
      event.type === 'user/message' &&
      (sourceKind !== undefined ? sourceKind !== 'user' : isInternalUserText(text))
    if (text.length > 0 && !internal) {
      state.transcript.push({ role: event.type === 'user/message' ? 'user' : 'assistant', text })
    }
  })

  /**
   * Archive at the turn boundary — the last moment the whole turn is
   * guaranteed visible in one buffer. A write failure must never break the
   * turn, so every filesystem error lands in the log only.
   */
  ctx.on('agent/turn-stopping', ({ agent, turn, signal }) => {
    if (archiveDir.length === 0 || signal?.aborted === true) return
    const state = sessions.get(agent.id)
    if (state === undefined || state.transcript.length === 0) return

    if (archiveMode === 'turn') {
      archiveTurnFile(agent.id, turn, state)
    } else {
      appendToSessionFile(agent.id, turn, state)
    }

    // AI summary: fired AFTER the faithful note is on disk, and NOT awaited —
    // the model call takes seconds and must never delay the turn boundary.
    scheduleSummary(agent.id, turn, state)
  })

  /**
   * Fire-and-forget per-turn AI summary. Once per turn (steering additions
   * are visible in the transcript section, so they are not re-summarized);
   * skipped for tiny transcripts (not worth tokens); every failure lands in
   * the log only.
   */
  const pendingSummaries = new Set()

  function scheduleSummary(sessionId, turn, state) {
    if (!aiSummary) return
    if (state.summarizedTurn === turn) return
    const totalChars = state.transcript.reduce((n, e) => n + (e?.text?.length ?? 0), 0)
    if (totalChars < SUMMARY_MIN_INPUT_CHARS) return
    const llm = ctx.llm
    if (!llm || typeof llm.stream !== 'function') return
    state.summarizedTurn = turn
    const entries = state.transcript.slice()
    const task = summarizeTurn(llm, { entries, language })
      .then((summary) => {
        if (!summary) return
        writeSummarySection(sessionId, state, turn, summary)
        ctx.logger.info('study-archive: AI summary appended for turn %d of session %s', turn, sessionId)
      })
      .catch((error) => {
        ctx.logger.warn('study-archive: AI summary for session %s failed: %o', sessionId, error)
      })
    pendingSummaries.add(task)
    task.finally(() => pendingSummaries.delete(task)).catch(() => {})
  }

  /** Append the AI summary section to the already-archived note. */
  function writeSummarySection(sessionId, state, turn, summary) {
    const labels = ARCHIVE_LABELS[language] ?? ARCHIVE_LABELS['zh-CN']
    mkdirSync(archiveDir, { recursive: true })
    if (archiveMode === 'turn') {
      if (!state.archivedFile) return
      const path = join(archiveDir, state.archivedFile)
      if (!existsSync(path)) return
      const existing = readFileSync(path, 'utf8')
      writeFileSync(
        path,
        existing.replace(/\n*$/, '\n\n') + `## ${labels.aiSummary}\n\n${summary}\n`,
        'utf8',
      )
      return
    }
    // session mode: insert before the tail marker so the marker stays last
    const path = join(archiveDir, sessionFileName({ sessionId }))
    if (!existsSync(path)) return
    const existing = readFileSync(path, 'utf8')
    const section = `### ${labels.aiSummary} · ${labels.turn} ${turn}\n\n${summary}\n`
    const markerStart = existing.lastIndexOf(MARKER_PREFIX)
    if (markerStart >= 0) {
      const head = existing.slice(0, markerStart).replace(/\n+$/, '')
      writeFileSync(path, `${head}\n\n${section}\n\n${existing.slice(markerStart)}`, 'utf8')
    } else {
      writeFileSync(path, existing.replace(/\n*$/, '\n\n') + section, 'utf8')
    }
  }

  /** Turn mode: one immutable file per turn, `-rK` for steering additions. */
  function archiveTurnFile(sessionId, turn, state) {
    const unchanged = state.archivedTurn === turn && state.archivedCount === state.transcript.length
    if (unchanged) return
    try {
      const revision = state.archivedTurn === turn ? Math.trunc((state.archivedRevision ?? 0) + 1) : 0
      const when = new Date()
      const file = archiveFileName({ sessionId, turn, when, revision })
      const markdown = buildArchiveMarkdown({
        sessionId,
        turn,
        when,
        entries: state.transcript,
        language,
      })
      mkdirSync(archiveDir, { recursive: true })
      writeFileSync(join(archiveDir, file), markdown, 'utf8')
      state.archivedFile = file
      state.archivedTurn = turn
      state.archivedCount = state.transcript.length
      state.archivedRevision = revision
      ctx.logger.info('study-archive: archived turn %d of session %s to %s', turn, sessionId, file)
    } catch (error) {
      ctx.logger.warn('study-archive: archiving session %s failed: %o', sessionId, error)
    }
  }

  /**
   * Session mode: append this turn as one block into the session's single
   * file. Never rewrites existing content:
   *
   * - new turn (N > marker)      → append `## 轮次 N` block + new marker;
   * - same turn additions         → append a `### 补充` sub-block before the
   *   marker (steering steps that landed after the turn was archived);
   * - marker behind/absent        → conservative append with a warning (a
   *   hand-edited file can lose its marker; duplicates are then possible).
   */
  function appendToSessionFile(sessionId, turn, state) {
    const supplementOnly =
      state.appendedTurn === turn && state.transcript.length > state.appendedCount
    if (state.appendedTurn === turn && state.transcript.length <= state.appendedCount) return

    try {
      mkdirSync(archiveDir, { recursive: true })
      const file = sessionFileName({ sessionId })
      const path = join(archiveDir, file)
      const when = new Date()
      const labels = ARCHIVE_LABELS[language] ?? ARCHIVE_LABELS['zh-CN']
      const exists = existsSync(path)
      const existing = exists ? readFileSync(path, 'utf8') : ''
      const lastTurn = parseLastTurn(existing)

      if (exists && lastTurn === 0) {
        ctx.logger.warn(
          'study-archive: session file %s has no tail marker; appending turn %d may duplicate archived turns',
          file,
          turn,
        )
      }

      const parts = []
      if (!exists) {
        parts.push(buildSessionHead({ sessionId, when, language }))
      }

      if (supplementOnly) {
        // Additions to the just-appended turn: a `### 补充` sub-block.
        const additions = state.transcript.slice(state.appendedCount)
        const lines = [`### ${labels.supplement} · ${stampOf(when)}`, '']
        for (const entry of additions) {
          const text = typeof entry?.text === 'string' ? entry.text.trim() : ''
          if (text.length === 0) continue
          lines.push(`- **${entry.role === 'user' ? labels.question : labels.answer}**: ${text}`)
          lines.push('')
        }
        parts.push(lines.join('\n').trimEnd())
      } else {
        // New turn: number the section's questions/answers continuing from
        // what the file already holds.
        const offsets = countHeadings(existing, language)
        parts.push(
          buildTurnBlock({
            turn,
            entries: state.transcript,
            language,
            questionOffset: offsets.questionOffset,
            answerOffset: offsets.answerOffset,
          }),
        )
      }

      parts.push(sessionMarker(turn, when))
      const addition = (exists ? '\n\n' : '') + parts.map((p) => p.trimEnd()).join('\n\n') + '\n'

      if (exists) {
        // Insert before the old marker line so the marker always stays last.
        const markerStart = existing.lastIndexOf(MARKER_PREFIX)
        if (markerStart >= 0) {
          const head = existing.slice(0, markerStart).replace(/\n+$/, '')
          const tail = '\n\n' + addition.trimStart()
          writeFileSync(path, head + tail, 'utf8')
        } else {
          writeFileSync(path, existing.replace(/\n*$/, '\n\n') + addition, 'utf8')
        }
      } else {
        writeFileSync(path, addition, 'utf8')
      }

      state.appendedTurn = turn
      state.appendedCount = state.transcript.length
      ctx.logger.info(
        'study-archive: appended turn %d of session %s to %s%s',
        turn,
        sessionId,
        file,
        supplementOnly ? ' (supplement)' : '',
      )
    } catch (error) {
      ctx.logger.warn('study-archive: appending session %s failed: %o', sessionId, error)
    }
  }

  ctx.on('session/disposed', (session) => {
    sessions.delete(session.id)
  })

  // Probe route for the Settings page: "test write" proves the configured
  // directory exists, is writable, and shows the user the exact file path.
  // Deliberately parameter-free — it tests only the *configured* archiveDir,
  // so a stray web page in the browser can at worst drop one harmless probe
  // note into the vault the user themselves configured (no arbitrary-path
  // write, the usual local-CSRF risk of plugin routes).
  const webServer = ctx.webServer
  if (webServer && typeof webServer.register === 'function') {
    ctx.effect(
      () =>
        webServer.register({
          kind: 'exact',
          path: '/study-archive/test-archive',
          handler: (req, res) => {
            const json = (status, payload) => {
              try {
                res.writeHead(status, { 'Content-Type': 'application/json' })
                res.end(JSON.stringify(payload))
              } catch {
                // A client that vanished mid-response must not crash the server.
              }
            }
            if (archiveDir.length === 0) {
              json(400, { ok: false, reason: 'not-configured' })
              return
            }
            try {
              const when = new Date()
              const file = 'study-archive-probe.md'
              mkdirSync(archiveDir, { recursive: true })
              writeFileSync(
                join(archiveDir, file),
                [
                  '# 会话归档 · 测试写入',
                  '',
                  `- 时间: ${when.toISOString()}`,
                  '- 目录: 这个目录可用，真正的学习笔记会按归档粒度写在这里。',
                  '',
                ].join('\n'),
                'utf8',
              )
              ctx.logger.info('study-archive: probe note written to %s', join(archiveDir, file))
              json(200, { ok: true, file: join(archiveDir, file) })
            } catch (error) {
              ctx.logger.warn('study-archive: probe write into %s failed: %o', archiveDir, error)
              json(500, { ok: false, error: String(error?.message ?? error) })
            }
          },
        }),
      'study-archive: test-archive route',
    )
  }
}
