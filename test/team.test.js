const test = require('node:test')
const assert = require('node:assert')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const core = require('../core')
const ai = require('../ai')
const git = require('../history')
const job = require('../task')
const pr = require('../check')
const gd = require('../guide')

const folder = files => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dayone-test-'))
  write(root, files)
  return root
}
const write = (root, files) => { for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), text) } }
const run = (root, who, ...args) => execFileSync('git', ['-C', root, '-c', `user.name=${who}`, '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { encoding: 'utf8', stdio: 'pipe' })
const commit = (root, who, message, files) => { write(root, files); run(root, who, 'add', '-A'); run(root, who, 'commit', '-qm', message) }
const drop = root => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
const drain = async events => { const all = []; for await (const e of events) all.push(e); return all }

/** A server in the OpenAI format that plays back `turns`, in small pieces as real ones do. */
async function server(turns, use) {
  const seen = []
  const s = http.createServer((req, res) => {
    let body = ''
    req.on('data', d => { body += d }).on('end', () => {
      seen.push({ ...JSON.parse(body), key: req.headers.authorization, url: req.url })
      const turn = turns[Math.min(seen.length, turns.length) - 1]
      if (turn.status) return res.writeHead(turn.status).end('no such model')
      const send = delta => res.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`)
      for (const piece of (turn.text ?? '').match(/[\s\S]{1,7}/g) ?? []) send({ content: piece })
      ;(turn.calls ?? []).forEach(([name, input], index) => {
        const args = JSON.stringify(input), half = args.length >> 1
        send({ tool_calls: [{ index, id: `c${index}`, function: { name, arguments: args.slice(0, half) } }] })
        send({ tool_calls: [{ index, function: { arguments: args.slice(half) } }] })
      })
      res.end('data: [DONE]\n\n')
    })
  })
  await new Promise(r => s.listen(0, '127.0.0.1', r))
  try { return await use(`http://127.0.0.1:${s.address().port}/v1/`, seen) } finally { s.closeAllConnections(); s.close() }
}
const SCHEMA = core.obj({ name: core.STR, lines: core.list(core.INT) })

test('any chat model can read the project, is corrected when its answer has the wrong form, and then finishes', async () => {
  const root = folder({ 'src/é a.js': 'one\ntwo\nthree\n', '.env.staging': 'KEY=canary', 'x.pem': 'canary', 'conf.txt': 'canary ok' })
  try {
    await server([
      { calls: [['Glob', { pattern: '**/*.js' }], ['Grep', { pattern: 'canary' }], ['Read', { path: 'src/é a.js', from: 2 }], ['Read', { path: '.env.staging', from: 1 }], ['Read', { path: '../../x', from: 1 }], ['Write', { path: 'a' }]] },
      { calls: [['finish', { name: 'x', lines: ['1'] }]] },
      { text: 'Here it is: {"name": "x", "lines": [1, 2]}' },
    ], async (url, seen) => {
      const events = await drain(ai.runChat(root, { prompt: 'Go', schema: SCHEMA }, ai.serverChat({ url, model: 'm', key: 'k' })))
      assert.deepEqual({ result: events.at(-1).result }, { result: { name: 'x', lines: [1, 2] } })
      assert.equal(seen[0].url, '/v1/chat/completions')
      assert.equal(seen[0].key, 'Bearer k')
      const answers = seen[1].messages.filter(m => m.role === 'tool').map(m => m.content)
      assert.equal(answers[0].trim(), 'src/é a.js')
      assert.equal(answers[1].trim(), 'conf.txt:1:canary ok') // and neither secret file
      assert.match(answers[2], /^2\ttwo\n3\tthree/)
      assert.match(answers[3], /^Refused/)
      assert.match(answers[4], /^(Refused|Failed)/)
      assert.match(answers[5], /no tool called Write/)
      assert.match(seen[2].messages.at(-1).content, /lines\[0\] must be a integer/)
    })
  } finally { drop(root) }
})

test('a conversation continues, old reading is dropped when room runs out, and failures are reported', async () => {
  const root = folder({ 'big.txt': 'word '.repeat(4000), 'a.txt': 'short' })
  try {
    await server([{ calls: [['Read', { path: 'big.txt', from: 1 }]] }, { calls: [['Read', { path: 'big.txt', from: 1 }]] }, { text: 'First answer.' }, { text: 'Second.' }], async (url, seen) => {
      const chat = ai.serverChat({ url, model: 'm' })
      const first = await drain(ai.runChat(root, { prompt: 'Q1', system: 'S' }, chat, { room: 500 }))
      assert.equal(first.filter(e => e.text).map(e => e.text).join(''), 'First answer.')
      assert.match(seen[2].messages.find(m => m.role === 'tool').content, /Left out to save room/)
      await drain(ai.runChat(root, { prompt: 'Q2', system: 'S', session: first.at(-1).session }, chat))
      assert.deepEqual(seen[3].messages.map(m => m.role), ['system', 'user', 'assistant', 'tool', 'assistant', 'tool', 'assistant', 'user'])
    })
    await server([{ calls: [['finish', {}]] }], async url => assert.match((await drain(ai.runChat(root, { prompt: 'x', schema: SCHEMA }, ai.serverChat({ url, model: 'm' })))).at(-1).error, /larger/))
    await server([{ status: 404 }], async url => assert.rejects(drain(ai.runChat(root, { prompt: 'x' }, ai.serverChat({ url, model: 'm' }))), /404: no such model/))
    await assert.rejects(drain(ai.runChat(root, { prompt: 'x' }, ai.serverChat({ url: 'http://127.0.0.1:1/v1', model: 'm' }))), /Is it running/)
    await assert.rejects(drain(ai.runChat(root, { prompt: 'x' }, ai.serverChat({ url: 'http://example.com/v1', model: 'm', key: 'secret' }))), /unprotected/)
  } finally { drop(root) }
})

const evidence = (source, quote, line = 1) => ({ source, quote, line })
const report = items => ({ made: 1, kept: [], reviews: {}, report: { headline: '', nodes: [], edges: [], questions: [], items: items.map(([title, ...ev]) => ({ title, text: '', basis: 'code', points: [], evidence: ev })) } })
test('a pull request is told only what it broke itself, and a damaged guide is named', () => {
  const root = folder({})
  try {
    run(root, 'x', 'init', '-q')
    commit(root, 'A', 'one', { 'a.js': 'first line here\nsecond line here\n', 'b.js': 'other code here\n', '.dayone/report-architecture.json': JSON.stringify(report([
      ['Broken | by this', evidence('a.js', 'second line here', 2)], ['Still fine', evidence('a.js', 'first line here')], ['Old news', evidence('b.js', 'never was here')], ['Untouched', evidence('b.js', 'other code here')]])) })
    commit(root, 'A', 'two', { 'a.js': 'new top\nfirst line here\nsecond line changed\n', '.dayone/report-data.json': '<<<<<<< HEAD' })
    const r = pr.check(root, 'HEAD^1')
    assert.deepEqual(r.broken.map(p => p.where), ['Report architecture: Broken | by this'])
    assert.deepEqual(r.touched.map(p => p.where), ['Report architecture: Still fine'])
    assert.equal(r.older, 1)
    assert.deepEqual(r.unreadable, ['.dayone/report-data.json'])
    assert.match(pr.report(r), /Broken \\\| by this/)
    const out = execFileSync(process.execPath, [path.join(__dirname, '..', 'check.js')], { cwd: root, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: '' } })
    assert.match(out, /^::warning file=a\.js,title=Day One guide::/m)
    assert.throws(() => execFileSync(process.execPath, [path.join(__dirname, '..', 'check.js')], { cwd: root, stdio: 'ignore', env: { ...process.env, DAYONE_FAIL: 'true' } }))
    // A guide with fingerprints also notices code that is still there but does something else, and ignores edits elsewhere in the file.
    const flow = ['one', 'two'].map((name, i) => ({ id: i + 1, parent: 0, name, when: '', what: '', cases: [], path: 'c.js', anchor: `function ${name}() {`, line: 1 + i * 3 }))
    const code = 'function one() {\n  return 1\n}\nfunction two() {\n  return 2\n}\n'
    gd.stamp(flow, () => code)
    commit(root, 'A', 'three', { 'c.js': code, '.dayone/guide-src.json': JSON.stringify({ made: 1, folder: 'src', guide: { ...gd.newDraft({}).guide, flow } }) })
    commit(root, 'A', 'four', { 'c.js': code.replace('return 2', 'return 3') })
    assert.deepEqual(pr.check(root, 'HEAD^1').touched.map(p => p.where), ['Flow: two'])
  } finally { drop(root) }
})

test('a task sees committed, unsaved-to-git and new files but no secrets, and finds the file that was forgotten', async () => {
  const root = folder({})
  try {
    run(root, 'x', 'init', '-q')
    for (let i = 1; i <= 3; i++) commit(root, 'Asha', `s${i}`, { 'pay.js': `${i}`, 'pay.test.js': `${i}`, 'web/c.js': 'x' })
    commit(root, 'Ravi', 'other', { 'pay.js': '4' })
    const base = await git.head(root), h = await git.readHistory(root)
    assert.deepEqual(git.whoKnows(h, 'pay.js', 'Ravi'), ['Asha'])
    assert.deepEqual(git.whoKnows(h, 'web/new.js', 'Ravi'), ['Asha']) // a new file: whoever knows the folder
    assert.deepEqual(git.whoKnows(null, 'x', ''), [])
    commit(root, 'Ravi', 'mine', { 'pay.js': '5' })
    write(root, { 'web/c.js': 'y', 'new.js': 'n', '.env.local': 'KEY=canary', '.dayone/questions/q.json': '{}' })
    const c = await git.changesSince(root, base)
    assert.deepEqual(c.files.sort(), ['new.js', 'pay.js', 'web/c.js'])
    assert.deepEqual(c.added, ['new.js'])
    assert.doesNotMatch(job.checkPrompt({ title: 't', text: 'x', points: [] }, c, []), /canary/)
    assert.deepEqual(job.leftOut(h, ['pay.js']), ['pay.test.js'])
    assert.deepEqual(job.leftOut(h, ['pay.js', 'pay.test.js']), [])
  } finally { drop(root) }
})

test('answers from the team reach the AI, and a malformed question file is refused', () => {
  const q = { question: 'Why 5 s?', path: 'a.js', line: 2, anchor: 'x', by: 'R', at: '2027', ask: ['Asha'] }
  assert.ok(job.fitsQuestion(q))
  assert.ok(!job.fitsQuestion({ ...q, line: '2' }))
  assert.ok(!job.fitsQuestion({ ...q, answer: { text: 5 } }))
  assert.deepEqual(job.answered([q, { ...q, answer: { text: 'The bank', by: 'Asha', at: '2027' } }]), [{ about: 'Why 5 s? (a.js)', note: 'The bank' }])
  assert.match(job.message(q, 'shop'), /^Hi Asha, a question about shop, a\.js line 2:/)
})

test('the trial is scored fairly: giving up counts as the full time, and luck is worked out exactly', () => {
  const { read, chance, score } = require('../trial/score')
  assert.equal(chance([1, 2, 3], [4, 5, 6]), 0.1) // 2 of the 20 ways to split six people
  assert.equal(chance([1, 1], [1, 1]), 1)
  const people = read('person,group,minutes,fixed,questions\r\n1,dayone,30,yes,1\r\n2,without,20,no,4\r\n')
  assert.equal(people[1].minutes, 90)
  assert.match(score(people), /30 with Day One, 90 without/)
  assert.throws(() => read('person,group,minutes,fixed,questions\n1,dayone,,yes,1'), /Row 2/)
})
