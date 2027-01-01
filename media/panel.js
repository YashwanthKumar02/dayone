const vscode = acquireVsCodeApi()
const $ = s => document.querySelector(s)
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const post = (type, more) => vscode.postMessage({ type, ...more })

/* text from Claude: escaped first, then light markdown */
function inline(s) {
  return esc(s).replace(/`([^`]+)`/g, (all, code) => {
    const m = code.match(/^([^\s:]+\.\w+):(\d+)(?:-\d+)?$/)
    return m ? `<button class="ref file" data-path="${m[1]}" data-line="${m[2]}">${code}</button>` : `<code>${code}</code>`
  }).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
}
const plain = s => esc(s.replaceAll('`', ''))
function markdown(s) {
  return s.split(/^(```[^\n]*\n[\s\S]*?(?:\n```[ \t]*$|$(?![\s\S])))/m).map(part => part.startsWith('```')
    ? `<pre><code>${esc(part.replace(/^```.*\n/, '').replace(/\n```\s*$/, ''))}</code></pre>`
    : part.split(/\n{2,}/).filter(p => p.trim()).map(p => {
        const lines = p.trim().split('\n')
        if (/^#+ /.test(lines[0])) return `<h3>${inline(lines[0].replace(/^#+ /, ''))}</h3>` + (lines[1] ? markdown(lines.slice(1).join('\n')) : '')
        if (/^\s*([-*]|\d+\.) /.test(lines[0])) return '<ul>' + lines.map(l => `<li>${inline(l.replace(/^\s*[-*] /, ''))}</li>`).join('') + '</ul>'
        return `<p>${lines.map(inline).join('<br>')}</p>`
      }).join('')).join('')
}
const at = r => `data-path="${esc(r.path)}" data-line="${r.line}" data-anchor="${esc(r.anchor)}"`
const ref = r => `<button class="ref file" ${at(r)}>${esc(r.path)}</button>`

/* ---- the "This line" view ---- */
function showLine(m) {
  const head = `<p class="soft file">${esc(m.file)}:${m.line}</p>`
  const code = `<pre><code>${esc(m.code)}</code></pre>`
  if (m.blank) return head + '<p class="soft">This line is blank.</p>'
  if (m.loading) return head + code + '<p class="soft" role="status">Working it out</p>'
  if (m.error) return head + code + `<p class="bad">${inline(m.error)}</p>`
  const { explain, when, path } = m.note, cases = m.note.cases.filter(n => m.titles[n - 1])
  return head + code + `<p>${inline(explain)}</p>` + (when ? `<h3>When it runs</h3>
    ${cases.length ? `<div class="cases">${cases.map(n => `<button class="ref" data-case="${n - 1}">${n}. ${plain(m.titles[n - 1])}</button>`).join('')}</div>`
      : m.done && m.titles.length ? '<p class="soft">None of the guide’s use cases runs this line.</p>' : ''}
    <p>${inline(when)}</p>` : '') + (path ? `<h3>How control gets here</h3><p>${inline(path)}</p>` : '')
}

/* ---- the "Project" view ---- */
let guide, tree, made, ticks, walking = null, filter = 0, answer = '', busy = false
const TABS = { flow: 'Flow', cases: 'Use cases', today: 'Today', reference: 'Reference', ask: 'Ask' }
function view(name) {
  for (const b of document.querySelectorAll('nav button')) b.setAttribute('aria-selected', b.dataset.view === name)
  for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== name
}
function offer(m) {
  const html = m.name ? `<h2>Understand ${esc(m.name)}</h2>
    <p>Claude reads the whole project, finds where control starts, and maps what gets invoked from there in each use case.</p>
    <p class="soft">It takes several minutes and uses your Claude plan. Code is sent to Claude; common secret files such as .env are not.</p>
    ${m.error ? `<p class="bad">${inline(m.error)}</p>` : ''}<button class="btn" data-do="build">Write the guide</button>`
    : '<p>Open a project folder first.</p>'
  for (const id of ['flow', 'cases', 'today', 'reference']) $('#' + id).innerHTML = html
}
function waiting() {
  for (const id of ['cases', 'today', 'reference']) $('#' + id).innerHTML = '<p class="soft">The guide is being written.</p>'
  $('#flow').innerHTML = '<h2>Reading the project</h2><p>You can keep working. Clicking a line and asking questions already work.</p><div id="activity" class="soft file"></div>'
}
const task = (id, html) => `<label class="task"><input type="checkbox" data-tick="${id}" ${ticks.has(id) ? 'checked' : ''}><span>${html}</span></label>`
function progress() {
  const boxes = [...document.querySelectorAll('[data-tick]')], done = boxes.filter(b => b.checked).length
  $('#progress').innerHTML = `<progress max="${boxes.length}" value="${done}" aria-label="Progress"></progress><p class="soft">${done} of ${boxes.length} done</p>`
}
function showFlow() {
  const used = n => !filter || n.cases.includes(filter) || n.children.some(used)
  const draw = (nodes, depth) => nodes.filter(used).map(n => {
    const row = `<button class="fn" ${at(n)} data-node>${plain(n.name)}</button> <span class="soft">${inline(n.when)}</span>
      <div class="more"><p>${inline(n.what)}</p>${n.cases.length ? `<p class="soft">Used in ${n.cases.map(c => guide.use_cases[c - 1] ? `<button class="ref" data-case="${c - 1}" title="${plain(guide.use_cases[c - 1].title)}">case ${c}</button>` : '').filter(Boolean).join(', ')}</p>` : ''}</div>`
    const inside = n.children.filter(used)
    return inside.length ? `<details ${filter || depth < 2 ? 'open' : ''}><summary>${row}</summary><div class="tree">${draw(inside, depth + 1)}</div></details>` : `<div class="leaf">${row}</div>`
  }).join('')
  $('#flow').innerHTML = `<h2>Where control starts</h2>
    <select id="filter" aria-label="Show the calls for"><option value="0">Every call</option>${guide.use_cases.map((u, i) => `<option value="${i + 1}" ${filter === i + 1 ? 'selected' : ''}>${i + 1}. ${plain(u.title)}</option>`).join('')}</select>
    ${filter ? `<button class="btn" data-case="${filter - 1}">Step through the code</button>` : ''}
    <div class="tree">${draw(tree, 0) || '<p class="soft">No calls were recorded for this use case.</p>'}</div>`
}
function showCases() {
  if (walking === null) {
    $('#cases').innerHTML = '<h2>What people do with it</h2><p class="soft">Pick one and step through the code that makes it happen.</p>' +
      guide.use_cases.map((u, i) => `<button class="case" data-case="${i}"><h3>${i + 1}. ${plain(u.title)}</h3><p class="soft">${u.steps.length} steps</p></button>`).join('')
    return
  }
  const u = guide.use_cases[walking]
  $('#cases').innerHTML = `<button class="ref" data-do="all">All use cases</button><h2>${walking + 1}. ${plain(u.title)}</h2><p>${inline(u.story)}</p>
    <button class="ref" data-do="calls">See its calls from the start</button>
    <ol class="steps">${u.steps.map((s, i) => `<li><button data-step="${i}">${plain(s.title)}</button><div><p>${inline(s.explain)}</p>${ref(s)}
      <div class="walk">${i ? `<button class="btn quiet" data-step="${i - 1}">Back</button>` : ''}${i < u.steps.length - 1 ? `<button class="btn" data-step="${i + 1}">Next step</button>` : '<button class="btn" data-do="all">Finish</button>'}</div></div></li>`).join('')}</ol>`
}
function walk(i) { if (!guide?.use_cases[i]) return; walking = i; showCases(); view('cases'); $('#cases').scrollTop = 0; step(0) }
function step(i) {
  const s = guide.use_cases[walking].steps[i], items = document.querySelectorAll('.steps li')
  if (!s) return
  items.forEach((li, n) => li.classList.toggle('on', n === i))
  items[i].scrollIntoView({ block: 'nearest' })
  items[i].querySelector('.walk .btn:not(.quiet)').focus({ preventScroll: true })
  post('open', { path: s.path, line: s.line, anchor: s.anchor })
}
function showGuide() {
  const g = guide, rows = (items, draw) => `<div class="rows">${items.map((x, i) => `<div>${draw(x, i)}</div>`).join('')}</div>`
  $('#today').innerHTML = `<h2>What this project does</h2><p>${inline(g.summary)}</p><p>${inline(g.users)}</p><h2>Your day</h2><div id="progress"></div>
    ${rows(g.day, (b, i) => `<h3>${esc(b.when)}</h3><p>${inline(b.goal)}</p>${b.tasks.map((t, j) => task(`t${i}.${j}`, inline(t.text) +
      (g.use_cases[t.use_case - 1] ? ` <button class="ref" data-case="${t.use_case - 1}">Walk through it</button>` : ''))).join('')}`)}
    <h2>Before you leave</h2><p>Answer each one out loud, then check yourself. Tick the ones you got right.</p>
    ${rows(g.checks, (c, i) => `<details class="check"><summary>${inline(c.question)}</summary><p>${inline(c.answer)}</p>${ref(c)}</details>${task('c' + i, 'I got this right')}`)}
    <p class="soft">Written ${new Date(made).toLocaleString()}. <button class="ref" data-do="build">Write it again</button></p>`
  $('#reference').innerHTML = `<h2>Run it</h2>${g.run.length ? rows(g.run, r => `<pre><code>${esc(r.command)}</code></pre><p>${inline(r.why)}</p>`) : '<p class="soft">The project does not say how to run it.</p>'}
    <h2>The parts</h2>${rows(g.parts, p => `<h3>${inline(p.name)}</h3><p>${inline(p.role)}</p>${ref(p)}`)}
    <h2>If you want to change something</h2>${rows(g.changes, c => `<h3>${inline(c.want)}</h3><p>${inline(c.how)}</p>${ref(c)}`)}
    <h2>Watch out for</h2>${rows(g.gotchas, c => `<p>${inline(c.text)}</p>${ref(c)}`)}
    <h2>Words you will hear</h2>${rows(g.glossary, t => `<h3>${inline(t.term)}</h3><p>${inline(t.meaning)}</p>`)}`
  progress(); showCases(); showFlow()
}

const receive = {
  line(m) { document.body.innerHTML = `<div class="stack" aria-live="polite">${showLine(m)}</div>` },
  guide(m) {
    if (m.building) return waiting()
    if (!m.guide) return offer(m)
    if (m.made !== made) { walking = null; filter = 0 }
    ({ guide, tree, made } = m); ticks = new Set(m.ticks)
    showGuide()
    if (m.error) $('#flow').insertAdjacentHTML('afterbegin', `<p class="bad">${inline(m.error)}</p>`)
  },
  activity(m) { $('#activity')?.insertAdjacentHTML('afterbegin', `<div>${esc(m.text)}</div>`) },
  walk(m) { walk(m.index) },
  question(m) {
    view('ask')
    if (m.first) $('#chat').replaceChildren()
    $('#chat').insertAdjacentHTML('beforeend', `<div class="q">${esc(m.text)}</div><div class="stack"></div><p class="soft">Reading the code</p>`)
    $('#chat').scrollTop = $('#chat').scrollHeight
    answer = ''; busy = true; $('#ask form button').textContent = 'Stop'
  },
  answer(m) {
    const chat = $('#chat'), status = chat.lastElementChild, pinned = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 60
    if (m.tool) { status.textContent = m.tool; if (answer) answer += '\n\n' }
    if (m.text) { answer += m.text; status.previousElementSibling.innerHTML = markdown(answer) }
    if (m.error) { status.textContent = m.error; status.className = 'bad' }
    if (pinned) chat.scrollTop = chat.scrollHeight
  },
  answered(m) {
    const status = $('#chat').lastElementChild
    if (m.stopped) status.textContent = 'Stopped.'
    else if (status.className !== 'bad') status.hidden = true
    busy = false; $('#ask form button').textContent = 'Ask'
  },
}
addEventListener('message', e => receive[e.data.type]?.(e.data))

document.addEventListener('click', e => {
  const b = e.target.closest('button')
  if (!b) return
  const d = b.dataset
  if (b.closest('label') || b.closest('summary')) e.preventDefault()
  if (d.view) view(d.view)
  else if (d.step) step(+d.step)
  else if (d.case) document.body.classList.contains('line') ? post('walk', { index: +d.case }) : walk(+d.case)
  else if (d.path) {
    if ('node' in d) { document.querySelectorAll('.tree .on').forEach(x => x.classList.remove('on')); b.parentElement.classList.add('on') }
    post('open', { path: d.path, line: +d.line, anchor: d.anchor })
  }
  else if (d.do === 'build') post('build')
  else if (d.do === 'all') { walking = null; showCases() }
  else if (d.do === 'calls') { filter = walking + 1; showFlow(); view('flow'); $('#flow').scrollTop = 0 }
})
document.addEventListener('change', e => {
  if (e.target.id === 'filter') { filter = +e.target.value; showFlow(); $('#filter').focus() }
  const id = e.target.dataset.tick
  if (!id) return
  e.target.checked ? ticks.add(id) : ticks.delete(id)
  post('ticks', { ticks: [...ticks] })
  progress()
})

if (document.body.classList.contains('line')) {
  document.body.innerHTML = '<p class="soft">Click any line of code to see what it does, which use cases run it, and how control gets there.</p>'
} else {
  document.body.innerHTML = `<nav role="tablist">${Object.entries(TABS).map(([id, name]) => `<button role="tab" data-view="${id}">${name}</button>`).join('')}</nav>
    ${['flow', 'cases', 'today', 'reference'].map(id => `<div class="view stack" id="${id}"></div>`).join('')}
    <div class="view" id="ask"><div id="chat" class="stack" aria-live="polite"><p class="soft">Ask anything about the project. Claude reads the code before it answers.</p></div>
    <form><textarea aria-label="Your question" placeholder="What happens when…" required></textarea><button class="btn">Ask</button></form></div>`
  view('flow')
  $('#ask form').addEventListener('submit', e => {
    e.preventDefault()
    const box = $('textarea')
    if (busy || !box.value.trim()) return
    post('ask', { question: box.value.trim() }); box.value = ''
  })
  // While answering, the same button stops the answer.
  $('#ask form button').addEventListener('click', e => { if (busy) { e.preventDefault(); post('stop') } })
  $('textarea').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.target.form.requestSubmit() }
  })
}
post('ready')
