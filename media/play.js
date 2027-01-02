// Play: pictures to step through, and a parcel of example data that the reader sends along the real path.
const vscode = acquireVsCodeApi()
const STAGES = { meet: 'Meet it', run: 'Run it', break: 'Break it', rebuild: 'Rebuild it', change: 'Change it' }
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const md = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>')
const $ = sel => document.querySelector(sel)

// Small drawings, each about 70 by 60 around its middle. Class "a" is the coloured part.
const ART = {
  person: '<circle class="a" cx="0" cy="-17" r="12"/><path class="a" d="M-24 26v-7c0-12 8-19 24-19s24 7 24 19v7z"/><path class="b" d="M-17 8h34v18h-34zM-26 26h52v5h-52z"/>',
  desk: '<path class="b" d="M-15-7a15 15 0 0 1 30 0z"/><path class="b" d="M-4-22h8M0-22v-5"/><path class="a" d="M-36-7h72v10h-72z"/><path class="a" d="M-30 3h60v28h-60z"/><path class="b" d="M-12 11h24v10h-24z"/>',
  worker: '<circle class="b" cx="0" cy="-10" r="12"/><path class="a" d="M-18-13h36M-14-13a14 15 0 0 1 28 0z"/><path class="a" d="M-26 31v-9c0-12 9-18 26-18s26 6 26 18v9z"/><path class="b" d="M-10 5v26M10 5v26M-10 18h20"/>',
  space: '<path class="a" d="M-38-14 0-31l38 17v45h-76z"/><path class="b" d="M-30-4h60v28h-60z"/>',
  screen: '<path class="a" d="M-36-28h72v46h-72z"/><path class="b" d="M-29-21h58v32h-58z"/><path class="n" d="M-20-12h24M-20-4h36M0 18v10M-16 29h32"/>',
  database: '<path class="a" d="M-26-20v40c0 14 52 14 52 0v-40"/><path class="b" d="M-26-20c0-13 52-13 52 0s-52 13-52 0z"/><path class="n" d="M-26-6c0 13 52 13 52 0M-26 8c0 13 52 13 52 0"/>',
  queue: '<path class="b" d="M-38 8h76v12h-76z"/><path class="a" d="M-34-14h20v22h-20zM-10-14h20v22h-20zM14-14h20v22h-20z"/><circle class="c" cx="-28" cy="25" r="4"/><circle class="c" cx="28" cy="25" r="4"/><circle class="c" cx="0" cy="25" r="4"/>',
  cloud: '<path class="a" d="M-20 22h42a15 15 0 0 0 1-30 21 21 0 0 0-41-4 17 17 0 0 0-2 34z"/>',
  clock: '<circle class="a" cx="0" cy="0" r="30"/><circle class="b" cx="0" cy="0" r="22"/><path class="n" d="M0-13v13l10 6"/>',
  file: '<path class="a" d="M-22-31h30l14 14v48h-44z"/><path class="b" d="M8-31v14h14z"/><path class="n" d="M-13-6h24M-13 4h24M-13 14h15"/>',
  shop: '<path class="b" d="M-30-8h60v39h-60z"/><path class="a" d="M-30-28h60l8 20h-76z"/><path class="b" d="M-20 2h18v14h-18z"/><path class="a" d="M6 2h16v29h-16z"/>',
  customer: '<circle class="a" cx="0" cy="-17" r="12"/><path class="a" d="M-24 31v-12c0-12 8-19 24-19s24 7 24 19v12z"/><path class="b" d="M6 10h20l-3 19h-14zM11 10c0-9 10-9 10 0"/>',
  oncall: '<circle class="a" cx="0" cy="-15" r="12"/><path class="a" d="M-24 31v-10c0-12 8-19 24-19s24 7 24 19v10z"/><path class="n" d="M-15-15a15 15 0 0 1 30 0M15-11c0 8-5 9-11 9"/><path class="b" d="M-18-18h6v9h-6zM12-18h6v9h-6z"/>',
  meter: '<path class="a" d="M-36 22a36 36 0 1 1 72 0v8h-72z"/><path class="b" d="M-24 20a24 24 0 0 1 48 0z"/><path class="n" d="M0 20 13 3"/><circle class="c" cx="0" cy="20" r="4"/>',
}

// The nine things, each 24 by 24.
const SIGNS = {
  copies: 'M3 8h12v12h-12zM8 8v-4h13v12h-6', pin: 'M12 21c-5-6-7-8-7-12a7 7 0 0 1 14 0c0 4-2 6-7 12zM12 11v-3', grow: 'M4 20v-5M10 20v-9M16 20v-13M13 6l3-3 3 3',
  id: 'M3 5h18v14h-18zM8 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4M5 17c1-3 5-3 6 0M14 10h4M14 14h4', key: 'M8 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8M12 12h9v4M17 12v3', link: 'M10 14l4-4M8 11l-3 3a4 4 0 0 0 5 5l3-3M16 13l3-3a4 4 0 0 0-5-5l-3 3',
  shield: 'M12 3l8 3v6c0 5-4 7-8 9-4-2-8-4-8-9v-6z', gauge: 'M3 18a9 9 0 1 1 18 0zM12 18l4-6', bell: 'M5 17h14l-2-3v-4a5 5 0 0 0-10 0v4zM10 20h4',
  cloud: 'M7 18h10a4 4 0 0 0 0-8 5 5 0 0 0-10-1 4.5 4.5 0 0 0 0 9z', phone: 'M8 3h8v18h-8zM11 18h2', fence: 'M5 20v-13l2-3 2 3v13zM15 20v-13l2-3 2 3v13zM2 11h3M9 11h6M19 11h3M2 16h3M9 16h6M19 16h3',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7v5l3 2', money: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M15 9c-2-2-6-1-6 1 0 3 6 1 6 4 0 2-4 3-6 1M12 6v12', eye: 'M2 12c5-8 15-8 20 0-5 8-15 8-20 0zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6',
  repeat: 'M4 11a8 8 0 0 1 14-4l2 2M20 4v5h-5M20 13a8 8 0 0 1-14 4l-2-2M4 20v-5h5', alert: 'M12 3l10 18h-20zM12 10v5M12 18v.1', search: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14M15 15l6 6', page: 'M5 3h9l5 5v13h-14zM14 3v5h5M8 13h8M8 17h6',
  people: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M2 19c0-7 12-7 12 0M16 11a3 3 0 1 0-1-5.8M16 13c4 0 6 2 6 6',
}
const clip = (s, most) => s.length > most ? `${s.slice(0, most - 1)}…` : s
const art = kind => `<svg class="pic ${kind}" viewBox="-40 -36 80 72" aria-hidden="true"><g class="art">${ART[kind]}</g></svg>`
const figure = i => `<div class="figure">${art(i.kind)}<b>${esc(i.label)}</b><span>${esc(i.note ?? '')}</span></div>`
const STORY = {
  chain: p => `<div class="line">${p.items.map(figure).join('<i class="to"></i>')}</div>`,
  pile: p => `<div class="pile${p.doer ? ' done' : ''}">${figure(p.who)}${p.doer ? `<i class="to"></i>${figure(p.doer)}<i class="to"></i>` : ''}
    <ul>${p.pains.map(c => `<li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${SIGNS[c.sign]}"/></svg><span>${esc(c.label)}</span>${p.solved ? `<em>${esc(clip(p.solved, 14))}</em>` : ''}</li>`).join('')}</ul></div>`,
  people: p => `<table class="people"><tr><td></td><th scope="col">Without it</th><th scope="col">With it</th></tr>${p.items.map(i => `<tr><th scope="row">${figure(i)}</th><td>${esc(i.without)}</td><td class="with">${esc(i.with)}</td></tr>`).join('')}</table>`,
  bars: p => `<div class="bars">${p.items.map(i => `<div><span>${esc(i.label)}</span><b>${esc(i.shown)}</b><svg aria-hidden="true"><rect class="${i.ours ? 'ours' : ''}" width="${100 * i.value / Math.max(...p.items.map(x => x.value))}%" height="34" rx="3"/></svg></div>`).join('')}</div>`,
  gaps: p => `<ul class="gaps">${p.items.map(i => `<li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${SIGNS[i.sign]}"/></svg><b>${esc(i.label)}</b><span>${esc(i.note)}</span></li>`).join('')}</ul>`,
  cast: () => '',
}

let scene, panels, project, team, stage = 'meet', at = 0, asking = false, wrong = null, broken = null, guess = null, cards = [], miss = false, place, answered = new Set(), tried = new Set(), done = new Set()

/** What the AI wrote, in the form the pictures need. */
function prepare(p, { spots, height }) {
  const map = list => Object.fromEntries(list.map(x => [x.key, x.value])), beat = b => ({ ...b, set: map(b.set), wrong: Object.fromEntries((b.wrong ?? []).map(w => [w.place, w.reason])) })
  scene = { ...p, height, parcel: map(p.parcel), places: p.places.map(x => ({ ...x, ...spots[x.id] })), beats: p.beats.map(beat), breaks: p.breaks.map(b => ({ ...b, parcel: map(b.parcel), beats: b.beats.map(beat) })) }
  const i = p.intro, full = list => list.length > 0
  panels = [
    full(i.what.chain) && { ...i.what, pic: 'chain', items: i.what.chain },
    full(i.problem.pains) && { ...i.problem, pic: 'pile' },
    full(i.problem.pains) && { ...i.answer, pic: 'pile', who: i.answer.input, pains: i.problem.pains },
    full(i.gains.people) && { ...i.gains, pic: 'people', items: i.gains.people },
    i.proof.anchor && i.proof.bars.length > 1 && { ...i.proof, pic: 'bars', items: i.proof.bars }, // numbers nobody can look up are not shown
    full(i.limits.items) && { ...i.limits, pic: 'gaps', items: i.limits.items },
    { say: 'These are the places you will see at work.', pic: 'cast', items: [...p.places.map(x => ({ label: x.label, note: x.meaning })), ...p.words.map(w => ({ label: w.term, note: w.meaning }))] },
  ].filter(Boolean)
}
const save = () => vscode.postMessage({ type: 'progress', progress: { stage, at: broken || stage === 'rebuild' ? 0 : at, done: [...done], tried: [...tried] } })

const beats = () => broken ? [...scene.beats.slice(0, broken.after), ...broken.beats] : scene.beats
/** Everything the picture shows after n steps, worked out from the start each time, so going back is exact. */
function look(list, n) {
  const s = { here: list[0].from, data: { ...scene.parcel, ...broken?.parcel }, changed: [], notes: {}, seen: new Set(), roads: new Set() }
  list.slice(0, n).forEach(b => {
    s.changed = Object.entries(b.set ?? {}).map(([key, now]) => ({ key, was: s.data[key], now })).filter(c => c.was !== c.now)
    Object.assign(s.data, b.set); if (b.state) s.notes[b.to] = b.state
    if (b.from !== b.to) s.roads.add([b.from, b.to].sort().join('|'))
    s.seen.add(b.to)
    s.here = b.to
  })
  return s
}

function build() {
  const find = id => scene.places.find(p => p.id === id)
  const pairs = new Set([...scene.beats, ...scene.breaks.flatMap(b => b.beats)].filter(b => b.from !== b.to).map(b => [b.from, b.to].sort().join('|')))
  document.body.innerHTML = `<header><h1></h1><nav aria-label="Parts of this walkthrough">${Object.entries(STAGES).filter(([id]) => id === 'break' ? scene.breaks.length : id === 'rebuild' ? scene.beats.some(b => b.card) : true).map(([id, name]) => `<button data-stage="${id}">${name}</button>`).join('')}</nav></header>
    <main><div id="say" aria-live="polite"></div><div id="story"></div>
    <div id="board"><svg viewBox="0 0 640 ${scene.height}" role="group" aria-label="The places in this project">
      ${[...pairs].map(k => { const [a, b] = k.split('|').map(find); return `<line class="road" data-road="${k}" pathLength="1" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>` }).join('')}
      ${scene.places.map(p => `<g class="place ${p.kind}" data-place="${p.id}" transform="translate(${p.x} ${p.y})"><rect class="hit" x="-78" y="-42" width="156" height="120" rx="8"/><g class="art">${ART[p.kind]}</g>
        <path class="cut" d="M-26-26 26 26M26-26-26 26"/><text y="53">${esc(clip(p.label, 18))}</text><text class="note" y="71"></text></g>`).join('')}
      <g id="parcel"><path d="M-15-11h30v22h-30z"/><path class="tape" d="M-3-11h6v22h-6z"/></g></svg><div id="tag"></div></div>
    <div id="controls"></div><div id="below"></div></main>
    <footer></footer>`
}

const code = c => vscode.postMessage({ type: 'open', path: c.path, line: c.line, anchor: c.anchor })
function go(n) { at = n; asking = false; wrong = null; if (stage === 'meet') return draw(); const b = beats()[n - 1]; if (b?.anchor) code(b); draw() }
function start(id) {
  stage = id; at = ['meet', 'run', 'rebuild'].includes(id) ? 0 : scene.beats.length; asking = false; wrong = broken = guess = null; miss = false
  if (id === 'rebuild') {
    cards = scene.beats.flatMap((b, i) => b.card ? [{ text: b.card, n: i + 1 }] : [])
    place = [...cards]
    while (place.every((c, i) => c === cards[i])) place.sort(() => Math.random() - .5)
  }
  if (id === 'change' && scene.change.anchor) code(scene.change)
  draw()
}
function next() {
  if (stage === 'meet') return go(at + 1)
  const b = beats()[at]
  if (b.ask && !broken && !asking && !answered.has(at)) { asking = true; return draw() }
  go(at + 1)
}
function choose(id) {
  if (asking) {
    if (id !== beats()[at].to) { wrong = id; return draw() }
    answered.add(at); return go(at + 1)
  }
  const b = scene.breaks.find(x => x.place === id)
  if (stage === 'break' && !broken && b) { broken = b; guess = null; at = b.after; draw() }
}

function draw() {
  const list = beats(), panel = stage === 'meet' ? panels[at] : null, s = look(list, panel ? 0 : at), b = list[at - 1], last = at === list.length
  const menu = stage === 'break' && !broken, guessing = broken && guess === null, over = broken && !guessing && last
  const playing = stage === 'run' || (broken && !guessing)
  const btn = (act, text, quiet) => `<button class="btn${quiet ? ' quiet' : ''}" data-act="${act}">${esc(text)}</button>`
  let say = '', extra = '', controls = ''

  const cardsLeft = scene.beats.some(b => b.card)
  if (panel) {
    say = panel.say; extra = panel.more ? `<p class="more">${esc(panel.more)}</p>` : ''
    controls = (at === panels.length - 1 ? btn('run', 'See it work') : btn('next', 'Next')) + (at ? btn('back', 'Back', 1) : btn('run', 'Skip the introduction', 1))
  } else if (asking) { say = list[at].ask; extra = wrong ? `<p class="no">${esc(list[at].wrong[wrong])} Try another place.</p>` : '<p>Click a place in the picture.</p>'; controls = btn('back', 'Back', 1) }
  else if (menu) {
    const left = scene.breaks.length - tried.size
    say = left ? 'Now break it. Click something in the picture to see what happens.' : 'You have tried them all.'
    controls = cardsLeft ? btn('rebuild', 'Go on to rebuilding', left) : btn('change', 'Make a change yourself', left)
  } else if (guessing) { say = broken.guess; controls = broken.options.map((o, i) => `<button class="option" data-guess="${i}">${esc(o)}</button>`).join('') }
  else if (stage === 'rebuild') {
    const left = place.filter(c => c.n > at)
    say = left.length ? (at ? 'What happens next?' : 'Put the path back together. What happens first?') : 'You rebuilt the whole path from memory.'
    if (miss) extra = '<p class="no">Not yet. Something has to happen before that.</p>'
    controls = left.length ? '' : btn('change', 'Make a change yourself')
  } else if (stage === 'change') { say = scene.change.say; controls = btn('line', 'Show the line') + btn('task', 'Plan a real task', 1) + btn('meet', 'Play it again', 1) }
  else {
    say = at ? b.say : scene.start
    if (over) extra = `<p><strong>${guess === broken.right ? 'You guessed right.' : 'Not what you guessed.'}</strong> ${esc(broken.end)}</p>`
    controls = over ? btn('again', 'Break something else') : last ? (scene.breaks.length ? btn('break', 'Now break it') : btn('change', 'Make a change yourself')) : btn('next', at ? list[at].action || 'Next' : scene.action)
    if (at > (broken?.after ?? 0)) controls += btn('back', 'Back', 1)
    if (playing && !over) extra += `<p class="count">${at ? `Step ${at - (broken?.after ?? 0)} of ${list.length - (broken?.after ?? 0)}` : ''}</p>`
  }
  if ((panel && at === panels.length - 1) || (stage === 'run' && last) || (menu && tried.size === scene.breaks.length) || (stage === 'rebuild' && controls) || stage === 'change') done.add(stage)
  save()
  const keep = document.activeElement === document.body || $('#controls').contains(document.activeElement) || $('#below').contains(document.activeElement) || $('#board').contains(document.activeElement)
  $('#say').innerHTML = `<h2>${esc(say)}</h2>${extra}`
  $('#controls').innerHTML = controls; $('#controls').classList.toggle('options', !!guessing)

  const showWhy = playing && at > (broken ? broken.after : 0) && !asking
  let below = ''
  if (showWhy && b.screen) below += `<pre class="${b.screen.includes('\n') ? '' : 'one'}">${esc(b.screen)}</pre>`
  if (showWhy) below += `<details><summary>Why?</summary><p>${md(b.why)}</p>${b.anchor ? `<button class="ref" data-act="line">${esc(b.path)}:${b.line}</button>` : '<p class="soft">The AI named no line of code for this step that exists.</p>'}</details>`
  if (panel) {
    if (panel.pic === 'cast') below += `<dl class="terms">${panel.items.map(i => `<div><dt>${esc(i.label)}</dt><dd>${md(i.note)}</dd></div>`).join('')}</dl>`
    else if (panel.anchor) below += `<p class="soft">Based on <button class="ref" data-act="source">${esc(panel.path)}</button>${panel.pic === 'people' ? '. What happens without it is the AI’s own reading.' : ''}</p>`
    else below += '<p class="soft">This is the AI’s own reading. The project’s documents don’t say it, so check it with your team.</p>'
  }
  const drawn = panel && panel.pic !== 'cast'
  $('#story').innerHTML = drawn ? STORY[panel.pic](panel) : ''; $('#story').hidden = !drawn; $('#board').hidden = !!drawn
  $('h1').textContent = panel ? project : scene.title
  $('footer').textContent = panel ? `${at + 1} of ${panels.length}` : 'Written by an AI that read the code and did not run it. The values are examples.'
  if (stage === 'rebuild') below += `<div class="cards"><div>${place.filter(c => c.n > at).map(c => `<button class="option" data-card="${c.n}">${esc(c.text)}</button>`).join('')}</div>
    <ol>${cards.filter(c => c.n <= at).map(c => `<li>${esc(c.text)}</li>`).join('')}</ol></div>`
  if (stage === 'change') below += `<ol>${scene.change.steps.map(t => `<li>${md(t)}</li>`).join('')}</ol>`
  if (playing || asking) below += `<section><h3>In the parcel</h3><dl>${Object.entries(s.data).map(([k, v]) => `<div${s.changed.some(c => c.key === k) && !asking ? ' class="new"' : ''}><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></section>`
  $('#below').innerHTML = below

  for (const g of document.querySelectorAll('.place')) {
    const p = scene.places.find(x => x.id === g.dataset.place), fault = menu && scene.breaks.find(x => x.place === p.id)
    const can = asking ? p.id !== s.here : !!fault, down = broken?.down === p.id && !guessing
    g.classList.toggle('can', can); g.classList.toggle('no', wrong === p.id); g.classList.toggle('down', down)
    g.classList.toggle('missing', !!p.missing && !s.seen.has(p.id)); g.classList.toggle('here', s.here === p.id)
    const note = fault ? (tried.has(p.id) ? 'tried' : fault.label) : down ? 'not reachable' : s.notes[p.id] ?? p.note
    g.querySelector('.note').textContent = clip(note, 25)
    if (can) { g.setAttribute('role', 'button'); g.setAttribute('tabindex', 0); g.setAttribute('aria-label', fault ? `${fault.label} (${p.label})` : p.label) } else for (const a of ['role', 'tabindex', 'aria-label']) g.removeAttribute(a)
  }
  for (const r of document.querySelectorAll('.road')) r.classList.toggle('on', s.roads.has(r.dataset.road))
  const here = scene.places.find(p => p.id === s.here)
  $('#parcel').style.transform = `translate(${here.x - 36}px, ${here.y + 20}px)`
  const tag = $('#tag'), change = playing && !asking && at > (broken?.after ?? 0) ? s.changed : []
  tag.innerHTML = change.map(c => `<div>${esc(clip(c.key, 24))} ${c.was === undefined ? '' : `<s>${esc(clip(c.was, 18))}</s> `}<b>${esc(clip(c.now, 30))}</b></div>`).join('')
  const wide = $('#board').clientWidth, half = tag.offsetWidth / 2
  tag.style.left = `${Math.max(half, Math.min(wide - half, here.x / 640 * wide))}px`; tag.style.top = `${(here.y - 46) / scene.height * 100}%`
  tag.classList.remove('pop'); if (change.length) { void tag.offsetWidth; tag.classList.add('pop') }
  for (const n of document.querySelectorAll('nav button')) { n.toggleAttribute('aria-current', n.dataset.stage === stage); n.classList.toggle('done', done.has(n.dataset.stage)) }
  if (keep) ($('#controls .btn:not(.quiet), #controls .option') ?? $('.place.can, .cards .option') ?? $('#controls button'))?.focus({ preventScroll: true })
}

const ACTS = {
  meet: () => start('meet'), task: () => vscode.postMessage({ type: 'task' }), source: () => code(panels[at]),
  next, back: () => asking ? (asking = false, wrong = null, draw()) : go(at - 1), line: () => code(stage === 'change' ? scene.change : beats()[at - 1]),
  again: () => start('break'), break: () => start('break'), rebuild: () => start('rebuild'), change: () => start('change'), run: () => { answered.clear(); start('run') },
}
addEventListener('message', e => { const m = e.data, was = m.progress
  if (!m.play) return
  prepare(m.play, m.layout); project = m.name; done = new Set(was?.done); tried = new Set(was?.tried)
  build()
  start($(`[data-stage="${was?.stage}"]`) ? was.stage : 'meet')
  if (['meet', 'run'].includes(stage) && was?.at > 0 && was.at <= (stage === 'meet' ? panels.length - 1 : scene.beats.length)) go(was.at)
 })
document.addEventListener('click', e => {
  const t = e.target.closest('button, .place.can'); if (!t) return
  const d = t.dataset
  if (d.act) ACTS[d.act]()
  else if (d.stage) start(d.stage)
  else if (d.place) choose(d.place)
  else if (d.guess) { guess = +d.guess; tried.add(broken.place); next() }
  else if (d.card) { const right = Math.min(...place.filter(c => c.n > at).map(c => c.n)) === +d.card; miss = !right; right ? go(+d.card) : draw() }
})
document.addEventListener('keydown', e => {
  const p = e.target.closest?.('.place.can')
  if (p && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose(p.dataset.place) }
  else if (e.key === 'ArrowRight') $('[data-act="next"]')?.click()
  else if (e.key === 'ArrowLeft') $('[data-act="back"]')?.click()
})
vscode.postMessage({ type: 'ready' })
