const test = require('node:test')
const assert = require('node:assert')
const core = require('../core')

const item = (id, parent, name = 'f' + id) => ({ id, parent, name, path: 'a.js', when: 'always', cases: [1] })

test('the call tree nests, and bad parents become starting points instead of vanishing or looping', () => {
  const top = core.tree([item(1, 0), item(2, 1), item(3, 2), item(4, 99), item(5, 5)])
  assert.deepEqual(top.map(n => n.id), [1, 4, 5])
  assert.equal(top[0].children[0].children[0].id, 3)
})

test('an anchor is found again after the code moved, nearest match first', () => {
  const text = 'a {\r\n  return\r\n}\r\nb {\r\n  return\r\n}'
  assert.equal(core.findAnchor(text, '\treturn ', 6), 5)
  assert.equal(core.findAnchor(text, 'return', 1), 2)
  assert.equal(core.findAnchor(text, 'gone()', 1), 0)
  assert.equal(core.findAnchor('x\nif (a  ==  b) {', 'if (a == b) {', 1), 2)
  assert.equal(core.findAnchor(text, '', 1), 0)
})

test('the line prompt carries real line numbers, use cases and the call tree', () => {
  const guide = { summary: 'S', use_cases: [{ title: 'Buy', story: 'Asha buys.' }], flow: [item(1, 0, 'main'), item(2, 1, 'pay')] }
  const text = Array.from({ length: 2000 }, (_, i) => `L${i + 1}`).join('\n')
  const prompt = core.linePrompt(guide, 'a.js', text, 1005)
  assert.match(prompt, /\n1000\tL1000\n/)
  assert.doesNotMatch(prompt, /\tL1\n/)
  assert.match(prompt, /1\. Buy\. Asha buys\./)
  assert.match(prompt, /\n {2}pay \(a\.js\) when: always \[1\]/)
  assert.match(core.linePrompt(null, 'a.js', 'x', 1), /No use cases/)
})

const drain = async events => { const all = []; for await (const e of events) all.push(e); return all }
test('a program that fails to start or to answer is reported, not swallowed', async () => {
  assert.ok((await drain(core.runClaude('.', 'hi', [], { exe: '/no/such/claude' })))[0].error)
  // node rejects Claude's flags, like an outdated version would
  assert.ok((await drain(core.runClaude('.', 'hi', [], { exe: process.execPath })))[0].error)
})

test('secret files are recognised', () => {
  for (const f of ['.env', 'app/.env.local', 'C:\\x\\.env', 'tls/server.KEY', 'a.pem']) assert.ok(core.isSecret(f), f)
  for (const f of ['src/env.js', 'keys.js', 'monkey', 'a.env.js']) assert.ok(!core.isSecret(f), f)
})

test('a line answer is split into its parts, also while it is still arriving', () => {
  const whole = 'Sets `When: x`.\nSecond.\n\n**When:** the amount is 5: big.\nPath: `main` calls `pay`.\nCases: 1, 3, 3\n\nLine 69 is a catch.'
  assert.deepEqual(core.parseLine(whole), { explain: 'Sets `When: x`.\nSecond.', when: 'the amount is 5: big.', path: '`main` calls `pay`.', cases: [1, 3] })
  assert.deepEqual(core.parseLine('Sets it.\nWhen: y\nCases: none, as 422 is rare'), { explain: 'Sets it.', when: 'y', path: '', cases: [] })
  assert.deepEqual(core.parseLine('Se'), { explain: 'Se', cases: [], when: '', path: '' })
})

const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const git = require('../history')
const rep = require('../report')

test('history finds who to ask, what changes together and the reason behind a line', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dayone-test-'))
  const run = (who, ...args) => execFileSync('git', ['-C', root, '-c', `user.name=${who}`, '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args])
  const commit = (who, message, files) => {
    for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), text) }
    run(who, 'add', '.'); run(who, 'commit', '-qm', message)
  }
  try {
    run('x', 'init', '-q')
    assert.equal(await git.readHistory(root), null) // no commits yet
    for (let i = 1; i <= 5; i++) commit('Asha', `Step ${i}`, { 'pay/ä b.js': `a${i}\n`, 'pay/b.js': `b${i}\n`, 'yarn.lock': `${i}` })
    commit('Ravi', 'Retry twice\n\nThree retries were too slow because the bank waits 5 s.\n\nCo-Authored-By: X <x@example.com>', { 'web/c.js': 'one\nretry(2)\n' })
    const h = await git.readHistory(root)
    assert.equal(h.commits, 6)
    assert.deepEqual(h.hot.map(f => f.path).sort(), ['pay/b.js', 'pay/ä b.js'])
    assert.deepEqual(h.together.map(p => [p.shared, p.of]), [[5, 5]])
    assert.deepEqual(h.areas.find(a => a.name === 'pay'), { name: 'pay', ask: ['Asha'], only: 'Asha' })
    assert.deepEqual(h.reasons.map(c => c.subject), ['Retry twice'])
    assert.doesNotMatch(git.historyText(h), /example\.com|Asha|Ravi/)
    const origin = await git.lineOrigin(root, 'web/c.js', 3, 'unsaved\none\nretry(2)\n')
    assert.equal(origin.author, 'Ravi')
    assert.equal(origin.body, 'Three retries were too slow because the bank waits 5 s.')
    assert.equal(await git.lineOrigin(root, 'web/c.js', 1, 'unsaved\none\nretry(2)\n'), null)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

const point = (basis, ...evidence) => ({ title: 'T', text: 'x', basis, points: [], evidence: evidence.map(([source, quote, line = 1]) => ({ source, quote, line })) })
test('a source that is not there is shown as missing, and a reason nobody wrote down is not called documented', () => {
  const files = { 'a.js': 'let x\n// Two retries: the bank is slow\nretry(2, bank)\n', 'README.md': 'We chose Kafka for replay.\n' }
  const log = [{ hash: 'abcdef1234567890', subject: 'Retry twice', body: 'Three was\ntoo slow' }]
  const check = item => { const [r] = rep.checkItems([item], f => files[f], log); return [r.basis, ...r.evidence.map(e => e.ok)] }
  assert.deepEqual(check(point('documented', ['a.js', '// Two retries: the bank is slow'])), ['documented', true])
  assert.deepEqual(check(point('documented', ['README.md', 'We chose Kafka for replay.'])), ['documented', true])
  assert.deepEqual(check(point('documented', ['commit abcdef1234', 'Three was too slow'])), ['documented', true])
  assert.deepEqual(check(point('documented', ['a.js', 'retry(2, bank)'])), ['inferred', true])
  assert.deepEqual(check(point('documented', ['commit abcdef1234', 'It was the law'], ['a.js', 'retry(2, bank)'])), ['inferred', false, true])
  assert.deepEqual(check(point('code', ['gone.js', 'retry(2, bank)'])), ['none', false])
  assert.deepEqual(check(point('code', ['a.js', 'let'])), ['none', false]) // too short to prove anything
  assert.equal(rep.checkItems([point('code', ['a.js', 'retry(2, bank)', 99])], f => files[f], log)[0].evidence[0].line, 3)
  assert.equal(rep.reader(__dirname)('../package.json'), undefined) // outside the project
})

test('what people wrote survives a rewrite, and a broken or hostile shared file is refused or escaped', () => {
  const evil = '<img src=x onerror=alert(1)>'
  const report = { headline: evil, nodes: [{ id: 'a', label: evil, note: '' }, { id: 'b', label: 'B', note: '' }], edges: [{ from: 'a', to: 'b', label: evil }, { from: 'b', to: 'a', label: '' }, { from: 'b', to: 'zz', label: '' }],
    items: [point('code', [evil, evil])], questions: [{ text: 'Why 5 s?', path: 'a.js' }] }
  const saved = { made: 1, report, reviews: { i0: { verdict: 'right', by: 'A', at: '2027' }, q0: { note: 'The bank asked', by: evil, at: '2027' } }, kept: [] }
  assert.ok(rep.fitsSaved(saved))
  assert.deepEqual(rep.teamNotes(saved).map(n => [n.about, n.note]), [['Why 5 s?', 'The bank asked']])
  assert.match(rep.reportPrompt({ body: '' }, '', rep.teamNotes(saved)), /Why 5 s\?: The bank asked/)
  assert.doesNotMatch(rep.reportHtml('T', saved, { items: rep.checkItems(report.items, () => '', []), live: true }), /<img/)
  assert.ok(!rep.fitsSaved({ ...saved, made: evil }))
  assert.ok(!rep.fitsSaved({ ...saved, report: { ...report, items: [{}] } }))
  assert.ok(!rep.fitsSaved({ ...saved, reviews: { i0: { note: 5 } } }))
})

test('every skill that ships is complete', () => {
  for (const id of rep.ORDER) {
    const s = rep.parseSkill(id, fs.readFileSync(path.join(__dirname, '..', 'skills', id, 'SKILL.md'), 'utf8'))
    assert.ok(s.title !== id && s.about && s.body.startsWith('# '), id)
  }
})

test('a diagram draws every box and arrow, whatever the links look like', () => {
  const nodes = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, label: `Box ${id}`, note: 'does a job' }))
  const draw = pairs => rep.diagram(nodes, pairs.map(([from, to]) => ({ from, to, label: 'x' })))
  for (const pairs of [[], [['a', 'b'], ['b', 'a']], [['a', 'b'], ['b', 'c'], ['c', 'a'], ['a', 'c'], ['d', 'c'], ['e', 'b']], [['a', 'a'], ['a', 'nowhere']]]) {
    const svg = draw(pairs), real = pairs.filter(([f, t]) => f !== t && t !== 'nowhere').length
    assert.equal(svg.match(/<rect x=/g).length, 5)
    assert.equal(svg.match(/<circle/g)?.length ?? 0, real)
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/)
  }
  assert.equal(rep.diagram([], []), '')
})
