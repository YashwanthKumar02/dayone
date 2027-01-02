// One way to run any AI over a project. Claude Code brings its own tools; every other model gets the three read-only ones here.
const { execFile } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const core = require('./core')

const { obj, STR, INT } = core
const TOOLS = [
  { name: 'Glob', description: 'List project files whose path matches a pattern such as "**/*.ts" or "src/**".', schema: obj({ pattern: STR }) },
  { name: 'Grep', description: 'Search the project with an extended regular expression. Returns path:line:text.', schema: obj({ pattern: STR }) },
  { name: 'Read', description: 'Read up to 500 lines of a file, with line numbers, starting at line `from` (1 for the start).', schema: obj({ path: STR, from: INT }) },
]
const HIDE = ['.env*', '*.pem', '*.key'].flatMap(n => [`:(exclude,icase,glob)**/${n}`])
const git = (root, args) => new Promise((resolve, reject) => execFile('git', ['-C', root, '-c', 'core.quotepath=off', ...args],
  { cwd: os.homedir(), maxBuffer: 2 ** 26, timeout: 30000, windowsHide: true }, (e, out) => e && !(e.code === 1 && !out) ? reject(e) : resolve(out)))

async function useTool(root, name, input) {
  const clip = (s, more) => s.length > 30000 ? `${s.slice(0, 30000)}\n... cut here. ${more}` : s
  if (name === 'Read') {
    const full = path.resolve(root, String(input.path ?? ''))
    const real = fs.realpathSync(full), rel = path.relative(fs.realpathSync(root), real) // a link must not lead outside
    if (rel.startsWith('..') || path.isAbsolute(rel)) return 'Refused: that is outside the project.'
    if (core.isSecret(real) || core.isSecret(full)) return 'Refused: this file usually holds secrets.'
    const lines = fs.readFileSync(real, 'utf8').split(/\r?\n/), from = Math.max(1, input.from | 0)
    const part = lines.slice(from - 1, from + 499).map((l, i) => `${from + i}\t${l.slice(0, 1000)}`).join('\n')
    return clip(part, 'Read a later part.') + (lines.length > from + 499 ? `\n... ${lines.length} lines in all.` : '')
  }
  const pattern = String(input.pattern ?? '')
  if (name === 'Glob') {
    const spec = `:(glob)${pattern.replace(/^(\.?\/)+/, '')}`
    const out = await git(root, ['ls-files', '-co', '--exclude-standard', '--', spec, ...HIDE]).catch(() => walk(root, pattern))
    if (out.length <= 30000) return out || 'No files match.'
    // A list cut off in the middle would hide whole folders, so show where the files are instead.
    const folders = new Map(), names = out.split('\n').filter(Boolean), fixed = pattern.replace(/^(\.?\/)+/, '').split('/').findIndex(p => /[*?[]/.test(p))
    for (const f of names) { const d = f.split('/').slice(0, Math.max(0, fixed) + 2).slice(0, f.split('/').length - 1).join('/') || '(top level)'; folders.set(d, (folders.get(d) ?? 0) + 1) }
    return clip(`${names.length} files match, too many to list. How many in each folder:\n${[...folders].map(([d, n]) => `${d}: ${n}`).join('\n')}\nAsk again for one of these folders.`, 'Use a narrower pattern.')
  }
  if (name === 'Grep') {
    const args = ['-nIE', '-m', '40', '--exclude-standard', '-e', pattern, '--', '.', ...HIDE]
    return clip(await git(root, ['grep', '--untracked', ...args]).catch(() => git(root, ['grep', '--no-index', ...args])), 'Use a narrower pattern.') || 'Nothing matches.'
  }
  return `There is no tool called ${name}.`
}

// For a folder that is not in git.
function walk(root, pattern) {
  const like = new RegExp(`^${pattern.replace(/^(\.?\/)+/, '').split(/(\*\*\/|\*\*|\*|\?)/).map(p => ({ '**/': '(.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' })[p] ?? p.replace(/[.+^${}()|[\]\\]/g, '\\$&')).join('')}$`)
  const found = [], look = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name), rel = path.relative(root, full).replaceAll('\\', '/')
      if (found.length > 5000 || ['.git', 'node_modules'].includes(e.name)) continue
      if (e.isDirectory()) look(full)
      else if (like.test(rel) && !core.isSecret(rel)) found.push(rel)
    }
  }
  look(root)
  return found.join('\n')
}

/** Run a job with a plain chat model. `chat(messages, tools, signal)` yields {text} and {call: {id, name, input}}.
 *  Yields the same events as `core.runClaude`; the session is the message list. */
async function* runChat(root, { prompt, schema, system, session, quick }, chat, { signal, room = 32000 } = {}) {
  const messages = session ? [...session] : system ? [{ role: 'system', text: system }] : []
  messages.push({ role: 'user', text: prompt + (schema ? '\n\nWhen you are ready, call the tool `finish` once with the whole answer.' : '') })
  const finish = schema && { name: 'finish', description: 'Hand in the finished answer.', schema }
  let refused = 0
  for (let round = 1; round <= 80; round++) {
    // shortcut: 3 characters per token is a guess, use the model's own counter if replies fail for length
    let size = messages.reduce((n, m) => n + m.text.length + JSON.stringify(m.calls ?? '').length, 0)
    for (const m of messages.slice(0, -1)) if (size > room * 3 && m.role === 'tool' && m.text.length > 200) {
      size -= m.text.length
      m.text = '(Left out to save room. Read it again if you need it.)'
    }
    const last = round > 70 // enough reading
    const reply = { role: 'assistant', text: '', calls: [] }
    for await (const part of chat(messages, quick ? [] : [...(last && finish ? [] : TOOLS), ...(finish ? [finish] : [])], signal)) {
      if (signal?.aborted) return
      if (part.text) { reply.text += part.text; if (!schema) yield { text: part.text } }
      if (part.call) reply.calls.push(part.call)
    }
    if (signal?.aborted) return
    messages.push(reply)
    const check = value => { const wrong = core.mismatch(schema, value); return wrong && `That was not accepted: ${wrong}. Call \`finish\` again with the whole answer.` }
    let wrong
    if (!reply.calls.length) {
      if (!schema) return void (yield { result: undefined, session: messages })
      let value // some models write the answer out instead of calling the tool
      try { value = JSON.parse(reply.text.slice(reply.text.indexOf('{'), reply.text.lastIndexOf('}') + 1)) } catch { /* not JSON */ }
      wrong = value ? check(value) : 'Call the tool `finish` with your answer, or a reading tool if you need to see more.'
      if (!wrong) return void (yield { result: value, session: messages })
      messages.push({ role: 'user', text: wrong })
    }
    for (const call of reply.calls) {
      let text
      if (call.name === 'finish' && schema) {
        text = wrong = check(call.input)
        if (!wrong) {
          // Every call needs a reply, or the conversation can't be carried on.
          for (const c of reply.calls.slice(reply.calls.indexOf(call))) messages.push({ role: 'tool', id: c.id, text: 'Received.' })
          return void (yield { result: call.input, session: messages })
        }
      } else {
        yield { tool: call.name, target: String(call.input?.path ?? call.input?.pattern ?? '') }
        try { text = await useTool(root, call.name, call.input ?? {}) } catch (e) { text = `Failed: ${e.message.split('\n')[0]}` }
      }
      messages.push({ role: 'tool', id: call.id, text })
    }
    yield { session: messages }
    if (wrong && ++refused === 4) return void (yield { error: 'This model did not manage to give an answer in the right form. Try a larger one.' })
  }
  yield { error: 'The model kept reading without finishing. Try a larger one.' }
}

/** A chat function for any server that speaks the OpenAI chat format: Ollama, LM Studio, vLLM, a company gateway. */
const serverChat = ({ url, model, key }) => async function* (messages, tools, signal) {
  const target = new URL(`${url.replace(/\/+$/, '')}/chat/completions`)
  if (key && target.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)) throw new Error('The key would be sent unprotected. Use an https address.')
  const response = await fetch(target, {
    method: 'POST', signal, redirect: 'error',
    headers: { 'content-type': 'application/json', ...(key && { authorization: `Bearer ${key}` }) },
    body: JSON.stringify({
      model, stream: true,
      messages: messages.map(m => m.role === 'tool' ? { role: 'tool', tool_call_id: m.id, content: m.text } : {
        role: m.role, content: m.text,
        ...(m.calls?.length && { tool_calls: m.calls.map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input) } })) }),
      }),
      ...(tools.length && { tools: tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } })) }),
    }),
  }).catch(e => { throw signal?.aborted ? e : new Error(`No answer from ${target.origin}. Is it running? (${e.cause?.code ?? e.message})`) })
  if (!response.ok) throw new Error(`${target.origin} answered ${response.status}: ${(await response.text()).slice(0, 300)}`)
  const calls = []
  let rest = ''
  const decoder = new TextDecoder()
  for await (const bytes of response.body) {
    const lines = (rest + decoder.decode(bytes, { stream: true })).split('\n')
    rest = lines.pop()
    for (const line of lines) {
      if (!line.startsWith('data:') || line.includes('[DONE]')) continue
      const event = JSON.parse(line.slice(5)), delta = event.choices?.[0]?.delta
      if (event.error) throw new Error(event.error.message ?? 'The server reported an error.')
      if (delta?.content) yield { text: delta.content }
      for (const c of delta?.tool_calls ?? []) {
        const call = calls[c.index ?? calls.length] ??= { id: '', name: '', args: '' }
        call.id ||= c.id ?? ''; call.name += c.function?.name ?? ''; call.args += c.function?.arguments ?? ''
      }
    }
  }
  for (const [i, c] of calls.entries()) {
    let input = {}
    try { input = JSON.parse(c.args || '{}') } catch { /* cut off: the check on the answer reports what is missing */ }
    yield { call: { id: c.id || `call_${i}`, name: c.name, input } }
  }
}

/** The same job with Claude Code. `quick` is a click on a line: a small model and no tools. `keep` lets it be picked up later,
 *  and `fork` carries on from a conversation without adding to it. */
const runClaude = (root, { prompt, schema, system, session, quick, keep, fork }, { signal }) => core.runClaude(root, prompt, [
  ...(quick ? ['--model', 'haiku', '--effort', 'low'] : []), ...(system ? ['--append-system-prompt', system] : keep ? [] : ['--no-session-persistence']),
  ...(schema ? ['--json-schema', JSON.stringify(schema)] : []), ...(session ? ['--resume', session, ...(fork ? ['--fork-session'] : [])] : [])], { signal, ...(quick && { tools: '' }) })

module.exports = { walk, runChat, runClaude, serverChat, useTool }
