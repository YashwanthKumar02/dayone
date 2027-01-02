// A small play that fits, for the tests.
const CODE = 'function one() {\n  return two()\n}\nfunction two() {\n  return 2\n}\n'
const ref = { path: 'a.js', anchor: 'function one() {', line: 1 }, two = { path: 'a.js', anchor: 'function two() {', line: 4 }, none = { path: '', anchor: '', line: 0 }
const fig = label => ({ kind: 'person', label, note: '' }), place = id => ({ id, kind: 'worker', label: id, note: '', meaning: 'm', missing: false })
const beat = (from, to, more) => ({ from, to, say: `${from} to ${to}`, why: 'w', set: [], state: '', screen: '', ...ref, ...more })
const step = (from, to, more) => ({ ...beat(from, to), action: '', card: '', ask: '', wrong: [], ...more })
const PLAY = () => structuredClone({
  intro: {
    what: { say: 's', more: '', ...ref, chain: [fig('a'), fig('b'), fig('c')] }, problem: { say: 's', more: '', ...none, who: fig('a'), pains: [1, 2, 3].map(n => ({ sign: 'bell', label: `p${n}` })) },
    answer: { say: 's', more: '', ...none, input: fig('a'), doer: fig('b'), solved: 'done' }, gains: { say: 's', more: '', ...none, people: [{ kind: 'person', label: 'a', without: 'x', with: 'y' }] },
    proof: { say: 's', more: '', ...none, bars: [] }, limits: { say: 's', more: '', ...none, items: [] },
  },
  words: [], title: 't', start: 's', action: 'Go', places: ['me', 'api', 'work', 'db'].map(place), parcel: [{ key: 'n', value: '1' }],
  beats: [step('me', 'api', { card: 'one' }), step('api', 'work', { card: 'two', ask: 'Where?', wrong: [{ place: 'me', reason: 'no' }, { place: 'db', reason: 'no' }] }), step('work', 'db', { ...two, card: 'three', ask: 'Where?', wrong: [{ place: 'me', reason: 'no' }, { place: 'api', reason: 'no' }] }), step('db', 'me', { card: 'four' })],
  breaks: [{ place: 'db', label: 'Unplug', after: 2, down: true, parcel: [], guess: 'g', options: ['a', 'b'], right: 1, beats: [beat('work', 'db'), beat('db', 'me', two)], end: 'e' }, { place: 'me', label: 'Send nothing', after: 0, down: false, parcel: [], guess: 'g', options: ['a', 'b'], right: 0, beats: [beat('me', 'api')], end: 'e' }],
  change: { say: 'c', steps: ['do'], ...two },
})
module.exports = { PLAY, CODE }
