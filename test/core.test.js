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
