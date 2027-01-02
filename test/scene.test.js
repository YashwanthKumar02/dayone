const test = require('node:test')
const assert = require('node:assert')
const gd = require('../guide')
const sc = require('../scene')
const { PLAY, CODE } = require('./play')
const read = f => f === 'a.js' ? CODE : undefined

test('a play that does not fit is described, and what can’t be played is left out', () => {
  assert.deepEqual(sc.problems(PLAY(), read), [])
  const p = PLAY()
  p.beats[0].say = 'word '.repeat(20)
  p.beats[1].wrong.pop() // no reason for one of the places
  p.beats[3].anchor = 'made up'
  p.breaks[0].beats[0].from = 'me' // does not start where the beats before it ended
  const bad = sc.problems(p, read).join('\n')
  for (const part of [/beat 1 has 20 words/, /no reason for db/, /not in `a.js`: made up/, /break 1, beat 1 starts at "me"/]) assert.match(bad, part)
  assert.equal(sc.tidy(p, read), '')
  assert.deepEqual([p.beats[1].ask, p.beats[2].ask, p.breaks.map(b => b.place).join()], ['', 'Where?', 'me'])
  p.beats[2].from = 'api'
  assert.match(sc.tidy(p, read), /don’t connect/)
  const made = PLAY(); for (const b of made.beats) b.path = 'none.js'
  assert.match(sc.tidy(made, read), /real code/)
})

test('the AI gets one chance to repair a play, and the first answer survives a failed repair', async () => {
  const draft = () => ({ ...gd.newDraft({}), done: ['picture', 'flow', 'steps', 'day'] }), first = () => { const p = PLAY(); p.beats[1].wrong = []; return p }
  for (const second of [{ result: { play: PLAY() } }, { error: 'Usage limit reached' }]) {
    const d = draft(), asked = []
    const error = await gd.writeGuide(d, async function* (what) { asked.push([what.session, what.prompt.slice(0, 25)]); yield asked.length === 1 ? { result: { play: first() }, session: 's1' } : second }, { read, save: async () => {} })
    assert.equal(error, '')
    assert.deepEqual(asked[1], ['s1', 'A program checked your an'])
    assert.equal(asked.length, 2)
    assert.deepEqual(d.guide.play.beats.map(b => !!b.ask), second.error ? [false, false, true, false] : [false, true, true, false])
    assert.ok(gd.fitsGuide({ made: 1, guide: d.guide }))
  }
})

test('a changed step of a play is noticed, and a play that lost a step is dropped', () => {
  const guide = { ...gd.newDraft({}).guide, play: PLAY() }
  gd.stamp(gd.refs(guide).map(r => r.item), read)
  const now = f => read(f)?.replace('return 2', 'return 3'), old = gd.outdated(guide, now)
  assert.deepEqual(old.map(r => r.key), ['play.beats.2', 'play.breaks.0.beats.1', 'play.change'])
  gd.repair(guide, old.slice(0, 1), [{ key: 'play.beats.2', verdict: 'rewritten', texts: [{ name: 'say', text: 'new' }], path: 'a.js', line: 4, anchor: 'function two() {' }], now)
  assert.equal(guide.play.beats[2].say, 'new')
  gd.repair(guide, old.slice(1, 2), [{ key: 'play.breaks.0.beats.1', verdict: 'remove', texts: [], path: '', line: 0, anchor: '' }], now)
  assert.equal(guide.play, undefined)
})

test('the picture is always the same, stays inside its frame, and no line runs over a place', () => {
  const p = PLAY(), { spots, height } = sc.layout(p)
  assert.deepEqual(sc.layout(p).spots, spots)
  for (const { x, y } of Object.values(spots)) assert.ok(x >= 70 && x <= 570 && y >= 70 && y + 80 <= height)
  assert.equal(new Set(Object.values(spots).map(s => `${s.x},${s.y}`)).size, 4)
  for (const b of p.beats) for (const [id, n] of Object.entries(spots)) if (id !== b.from && id !== b.to) for (let t = .1; t < 1; t += .1) {
    const [f, to] = [spots[b.from], spots[b.to]], x = f.x + (to.x - f.x) * t - n.x, y = f.y + (to.y - f.y) * t - n.y
    assert.ok(Math.abs(x) >= 62 || y <= -40 || y >= 78, `${b.from}-${b.to} over ${id}`)
  }
})
