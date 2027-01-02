// Play: the walkthrough people operate instead of read. What the AI writes for it, checking that without an AI, and placing the picture.
const { STR, INT, list, obj, findAnchor } = require('./core')

const KINDS = ['person', 'customer', 'oncall', 'desk', 'worker', 'screen', 'database', 'queue', 'file', 'space', 'meter', 'cloud', 'clock', 'shop']
const SIGNS = ['copies', 'pin', 'grow', 'id', 'key', 'link', 'shield', 'gauge', 'bell', 'cloud', 'phone', 'fence', 'clock', 'money', 'eye', 'repeat', 'alert', 'search', 'page', 'people']
const BOOL = { type: 'boolean' }, NUM = { type: 'number' }, KIND = { type: 'string', enum: KINDS }, SIGN = { type: 'string', enum: SIGNS }
const REF = { path: STR, anchor: STR, line: INT }
const FIGURE = obj({ kind: KIND, label: STR, note: STR }), SAY = { say: STR, more: STR, ...REF }, PAIRS = list(obj({ key: STR, value: STR }))
const BEAT = { from: STR, to: STR, say: STR, why: STR, set: PAIRS, state: STR, screen: STR, ...REF }
const PLAY_SCHEMA = obj({
  intro: obj({
    what: obj({ ...SAY, chain: list(FIGURE) }),
    problem: obj({ ...SAY, who: FIGURE, pains: list(obj({ sign: SIGN, label: STR })) }),
    answer: obj({ ...SAY, input: FIGURE, doer: FIGURE, solved: STR }),
    gains: obj({ ...SAY, people: list(obj({ kind: KIND, label: STR, without: STR, with: STR })) }),
    proof: obj({ ...SAY, bars: list(obj({ label: STR, value: NUM, shown: STR, ours: BOOL })) }),
    limits: obj({ ...SAY, items: list(obj({ sign: SIGN, label: STR, note: STR })) }),
  }),
  words: list(obj({ term: STR, meaning: STR })),
  title: STR, start: STR, action: STR,
  places: list(obj({ id: STR, kind: KIND, label: STR, note: STR, meaning: STR, missing: BOOL })),
  parcel: PAIRS,
  beats: list(obj({ ...BEAT, action: STR, card: STR, ask: STR, wrong: list(obj({ place: STR, reason: STR })) })),
  breaks: list(obj({ place: STR, label: STR, after: INT, down: BOOL, parcel: PAIRS, guess: STR, options: list(STR), right: INT, beats: list(obj(BEAT)), end: STR })),
  change: obj({ say: STR, steps: list(STR), ...REF }),
})

const FIELDS = `Newcomers find long explanations hard to follow, so this part is a picture they operate. First a few pictures show why the project
exists. Then they send a parcel of example data through the real path of use case 1, guess where it goes next, break things and
see what happens. Every \`say\` is one sentence of at most 15 words that a beginner understands: no function names, no jargon that
was not explained before. Put the detail in \`why\`. A program checks everything below and sends back what does not fit.

- intro: the project from the point of view of the people and the business around it. Write it for a smart friend who works in another
  field and has never heard of this technology. Say what something does instead of its technical name: "warnings", not "SLO alerts";
  "who may do what", not "RBAC"; "running copies", not "replicas". Say who loses time, money, customers or trust today, and what
  they gain. A technical name may appear only if the same sentence explains it. This holds for every text in \`intro\`. Take it from the README and docs where they say
  it. \`path\`, \`anchor\` and \`line\` are the sentence in those documents that supports the picture. If no document says it, give your
  best reading and leave \`path\` and \`anchor\` empty and \`line\` 0: readers are then told that it is a guess. Never invent numbers,
  customers or results. \`more\` adds at most 25 words, or is empty.
  - what: what it is for. \`chain\` is 3 or 4 figures from who needs something to who benefits.
  - problem: what is hard without it. \`who\` has the problem. \`pains\` are 3 to 9 concrete things that go wrong or cost effort.
  - answer: how it takes those pains away. \`input\` is what people give it, \`doer\` the part that does the work, \`solved\` one word
    to put on each pain, such as "done".
  - gains: 2 or 3 groups of people, each \`without\` and \`with\` it, at most 12 words each.
  - proof: only if the documents give measured numbers, 2 bars to compare; \`shown\` is the number with its unit, and \`ours\` marks this
    project. Otherwise \`bars\` is empty.
  - limits: 2 to 4 things it does not do yet according to its documents or code. \`note\` says what that means.
- words: 1 to 5 terms used below that a beginner won't know, each with a plain meaning of at most 15 words.
- title, start, action: the scene. \`title\` names what someone achieves. \`start\` is the situation in at most 20 words. \`action\` is the
  button that begins it, and says what a real user does: "Place the order", "Run dayone build".
- places: the 4 to 7 places the parcel can be: people, programs, parts of this project, stores, outside services. \`id\` is a short
  word. \`label\` has at most 16 characters, \`note\` at most 22 (its role or state at the start), \`meaning\` at most 15 words.
  \`missing\` is true for a place that does not exist until the scene creates it.
- parcel: 2 to 4 things the example data holds at the start, such as key "amount", value "40 EUR".
- beats: 7 to 12 steps in the real order, with the values of the example. Each starts at the place where the one before ended; \`from\` and
  \`to\` are place ids, equal when something happens at one place. The first starts where the user is, and the last ends where the
  user sees the result. \`set\` lists parcel values that this step adds or changes, \`state\` is the new note under the place \`to\` in at
  most 22 characters or empty, and \`screen\` what the user sees printed or shown, or empty. \`why\` explains the step and the idea behind it
  in 1 to 3 sentences. The reference is the line of code that does this step. \`action\` is a button text if the user does something at this
  step, else empty. \`card\` is the step in at most 8 words on 5 to 7 of the steps, for putting them in order from memory, else empty.
  \`ask\` is a question on exactly 2 or 3 steps that go to another place: where does it go next, or who knows this? It must not give the
  answer away. \`wrong\` then has one short \`reason\` for every place except \`from\` and \`to\`, saying why it is not that one. Otherwise both
  are empty.
- breaks: 3 or 4 ways to break it, each at a different place and each really handled, or not handled, by this code. \`label\` is what
  the user does, in at most 22 characters: "Unplug the database". \`after\` is how many of the beats happen as normal first. \`beats\` then
  starts where those ended, and goes on to what the user sees. \`down\` is true if the place stops working. \`parcel\` lists values that differ
  from the start. \`guess\` is a question with 3 \`options\`, of which \`right\` is the index, from 0. \`end\` is the lesson in at most 15 words.
  Follow the code for what happens, and say in \`why\` if it was not clear.
- change: a small, safe, useful change to code the scene passed through. \`say\` is the wish, \`steps\` 2 to 4 short instructions including
  the test to run. The reference is the line to change.

Pick the closest \`kind\` of picture: desk is an API or front door, worker a program or module that does work, space a place things are
created in, meter something that measures, cloud an outside service, screen a page or window.`

const words = s => s.trim().split(/\s+/).filter(Boolean).length
const endOf = (play, n) => n ? play.beats[n - 1]?.to : play.beats[0]?.from

/** What is wrong with a play. Without these repaired, parts of it are left out. */
function problems(play, read) {
  // A word or three too many is not worth the minutes another answer takes.
  const bad = [], ids = play.places.map(p => p.id), short = (s, most, where) => { if (words(s) > most + 3) bad.push(`${where} has ${words(s)} words, at most ${most} fit: "${s}"`) }
  const real = (x, where) => { if (!findAnchor(read(x.path) ?? '', x.anchor, x.line)) bad.push(`${where}: this line is not in \`${x.path}\`: ${x.anchor}`) }
  if (new Set(ids).size < ids.length) bad.push('two places have the same id')
  if (ids.length < 3 || ids.length > 7) bad.push(`there are ${ids.length} places, and it must be 4 to 7`)
  if (play.beats.length < 4) bad.push('there must be at least 7 beats')
  const follow = (beats, at, where) => beats.forEach((b, i) => {
    const name = `${where} ${i + 1}`
    if (!ids.includes(b.from) || !ids.includes(b.to)) bad.push(`${name} uses a place that is not in \`places\``)
    else if (b.from !== at) bad.push(`${name} starts at "${b.from}", but the step before ended at "${at}"`)
    at = b.to
    short(b.say, 15, name); real(b, name)
  })
  follow(play.beats, play.beats[0]?.from, 'beat')
  play.beats.forEach((b, i) => { const missing = b.ask ? unexplained(play, b) : []; if (b.ask && b.from === b.to) bad.push(`beat ${i + 1} asks where it goes, but stays in place`); else if (missing.length) bad.push(`beat ${i + 1} asks, but \`wrong\` has no reason for ${missing.join(', ')}`) })
  const asks = play.beats.filter(b => b.ask).length, cards = play.beats.filter(b => b.card).length
  if (asks < 2 || asks > 3) bad.push(`${asks} beats ask a question, and it must be 2 or 3`)
  if (cards < 4 || cards > 8) bad.push(`${cards} beats have a card, and it must be 5 to 7`)
  play.breaks.forEach((b, i) => {
    const name = `break ${i + 1}`
    if (!works(play, b)) bad.push(`${name} must have a known place, a valid \`after\`, a \`right\` option and at least one beat`)
    if (play.breaks.findIndex(x => x.place === b.place) < i) bad.push(`${name} is at the same place as an earlier one`)
    follow(b.beats, endOf(play, b.after), `${name}, beat`); short(b.end, 15, name)
  })
  if (play.breaks.length < 2) bad.push('there must be 3 or 4 breaks')
  real(play.change, 'change')
  for (const [name, p] of Object.entries(play.intro)) {
    short(p.say, 15, `intro ${name}`); short(p.more, 25, `intro ${name}, more`)
    if (p.anchor) real(p, `intro ${name}`)
  }
  return bad
}
const unexplained = (play, b) => play.places.map(p => p.id).filter(id => id !== b.from && id !== b.to && !b.wrong.some(w => w.place === id && w.reason.trim()))
const works = (play, b) => play.places.some(p => p.id === b.place) && b.after >= 0 && b.after <= play.beats.length && !!b.options[b.right] && b.beats.length > 0
const connects = (play, beats, at) => beats.every(b => { const ok = b.from === at && play.places.some(p => p.id === b.to); at = b.to; return ok })

/** Leave out what can't be played. Returns what makes the whole of it useless, or ''. */
function tidy(play, read) {
  if (new Set(play.places.map(p => p.id)).size < play.places.length || play.places.length < 3 || play.places.length > 8 || play.beats.length < 3 || !connects(play, play.beats, play.beats[0].from) || !play.places.some(p => p.id === play.beats[0].from)) return 'The steps the AI gave don’t connect, so they can’t be played. Carry on to try again.'
  const real = x => findAnchor(read(x.path) ?? '', x.anchor, x.line)
  if (play.beats.filter(real).length * 2 < play.beats.length) return 'Most steps the AI gave don’t point at real code, so they were not kept. Carry on to try again.'
  for (const b of play.beats) if (b.ask && (b.from === b.to || unexplained(play, b).length)) Object.assign(b, { ask: '', wrong: [] })
  const seen = new Set()
  play.breaks = play.breaks.filter(b => works(play, b) && connects(play, b.beats, endOf(play, b.after)) && b.beats.some(real) && !seen.has(b.place) && seen.add(b.place))
  if (play.beats.filter(b => b.card).length < 3) for (const b of play.beats) b.card = ''
  return ''
}

/** Everything in a play that points at a file, for looking it up again later. */
const playRefs = play => [
  ...Object.entries(play.intro).map(([name, item]) => ({ key: `intro.${name}`, kind: 'intro', item, where: `Play, introduction: ${item.say}` })),
  ...play.beats.map((item, i) => ({ key: `beats.${i}`, kind: 'beats', item, where: `Play: ${item.say}` })),
  ...play.breaks.flatMap((b, n) => b.beats.map((item, i) => ({ key: `breaks.${n}.beats.${i}`, kind: 'beats', item, where: `Play, ${b.label}: ${item.say}` }))),
  { key: 'change', kind: 'task', item: play.change, where: `Play, your turn: ${play.change.say}` },
]

const COL = 158, ROW = 128
/** Put the places on a grid of 4 columns, so that the lines are short, don't cross and don't run over a place.
 *  Always gives the same picture for the same play. */
function layout(play) {
  const ids = play.places.map(p => p.id), pairs = new Map()
  for (const b of [...play.beats, ...play.breaks.flatMap(x => x.beats)]) if (b.from !== b.to) pairs.set([b.from, b.to].sort().join('|'), [ids.indexOf(b.from), ids.indexOf(b.to)])
  const roads = [...pairs.values()], first = ids.indexOf(play.beats[0].from), rows = ids.length > 4 ? 3 : 2, slots = 4 * rows
  const at = s => [s % 4 * COL, Math.floor(s / 4) * ROW]
  const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
  // Seen in order, a place should be to the right of, or below, the ones before it.
  const order = ids.map(id => { const i = play.beats.findIndex(b => b.to === id); return id === ids[first] ? -1 : i < 0 ? 99 : i })
  const cost = spot => {
    const p = spot.map(at); let sum = p[first][0] * 2
    roads.forEach(([a, b], i) => {
      sum += Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1]) + (order[a] < order[b] ? Math.max(0, p[a][0] - p[b][0]) : Math.max(0, p[b][0] - p[a][0])) * .5
      for (let n = 0; n < ids.length; n++) if (n !== a && n !== b) for (let t = .1; t < 1; t += .1) {
        const x = p[a][0] + (p[b][0] - p[a][0]) * t - p[n][0], y = p[a][1] + (p[b][1] - p[a][1]) * t - p[n][1]
        if (Math.abs(x) < 62 && y > -40 && y < 78) { sum += 500; break }
      }
      for (const [c, d] of roads.slice(i + 1)) if (new Set([a, b, c, d]).size === 4 && side(p[a], p[b], p[c]) !== side(p[a], p[b], p[d]) && side(p[c], p[d], p[a]) !== side(p[c], p[d], p[b])) sum += 400
    })
    return sum + new Set(p.map(q => q[1])).size * 150 // wide rather than high
  }
  let best, least = Infinity, seed = 7
  const random = n => (seed = (seed * 48271) % 2147483647) % n
  for (let round = 0; round < 60; round++) {
    // The tail of the list holds the empty spots, so one swap can also move a place.
    const all = Array.from({ length: slots }, (_, i) => i)
    for (let i = slots - 1; i > 0; i--) { const j = random(i + 1); [all[i], all[j]] = [all[j], all[i]] }
    let now = cost(all.slice(0, ids.length)), better = true
    while (better) {
      better = false
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < slots; j++) {
        [all[i], all[j]] = [all[j], all[i]]
        const c = cost(all.slice(0, ids.length))
        if (c < now) { now = c; better = true } else [all[i], all[j]] = [all[j], all[i]]
      }
    }
    if (now < least) { least = now; best = all.slice(0, ids.length).map(at) }
  }
  const left = Math.min(...best.map(p => p[0])), top = Math.min(...best.map(p => p[1])), right = Math.max(...best.map(p => p[0]))
  const pad = (640 - (right - left)) / 2
  return { spots: Object.fromEntries(ids.map((id, i) => [id, { x: best[i][0] - left + pad, y: best[i][1] - top + 78 }])), height: Math.max(...best.map(p => p[1])) - top + 164 }
}

module.exports = { PLAY_SCHEMA, KINDS, SIGNS, FIELDS, problems, tidy, playRefs, layout }
