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
  const o = m.origin, known = (o ? `<h3>Last changed</h3><p>${esc(o.subject)}</p>${o.body ? `<details><summary>The full message</summary><p class="message">${esc(o.body)}</p></details>` : ''}
    <p class="soft">${esc(o.author)}, ${new Date(o.date).toLocaleDateString()}, commit ${esc(o.hash.slice(0, 8))}</p>` : '') +
    (m.asked?.length ? `<h3>The team was asked</h3>${m.asked.map(q => `<p><strong>${esc(q.question)}</strong><br>${esc(q.answer.text)} <span class="soft">${esc(q.answer.by)}</span></p>`).join('')}` : '') +
    (m.mentions?.length ? `<h3>In the reports</h3><div class="cases">${m.mentions.map(x => `<button class="ref" data-report="${esc(x.id)}" data-item="${x.item}">${esc(x.report)}: ${plain(x.title)}</button>`).join('')}</div>` : '')
  if (m.loading) return head + code + '<p class="soft" role="status">Working it out</p>' + known
  if (m.error) return head + code + `<p class="bad">${inline(m.error)}</p>` + known
  const { explain, when, path } = m.note, cases = m.note.cases.filter(n => m.titles[n - 1])
  return head + code + `<p>${inline(explain)}</p>` + (when ? `<h3>When it runs</h3>
    ${cases.length ? `<div class="cases">${cases.map(n => `<button class="ref" data-case="${n - 1}">${n}. ${plain(m.titles[n - 1])}</button>`).join('')}</div>`
      : m.done && m.titles.length ? '<p class="soft">None of the guide’s use cases runs this line.</p>' : ''}
    <p>${inline(when)}</p>` : '') + (path ? `<h3>How control gets here</h3><p>${inline(path)}</p>` : '') + known
}

/* ---- the "Project" view ---- */
let stale = 0, guide, tree, made, ticks, walking = null, filter = 0, answer = '', busy = false, ai = 'Claude'
const TABS = { flow: 'Flow', cases: 'Use cases', today: 'Today', task: 'Task', reports: 'Reports', history: 'History', ask: 'Ask' }
function view(name) {
  for (const b of document.querySelectorAll('nav button')) b.setAttribute('aria-selected', b.dataset.view === name)
  for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== name
}
function offer(m) {
  const html = m.name ? `<h2>Understand ${esc(m.name)}</h2>
    <p>The AI reads the whole project, finds where control starts, and maps what gets invoked from there in each use case.</p>
    <p class="soft">It takes several minutes and uses your plan. Code is sent to <strong>${esc(ai)}</strong>; common secret files such as .env are not. The <button class="ref" data-view="history">History</button> tab works without an AI.</p>
    ${m.error ? `<p class="bad">${inline(m.error)}</p>` : ''}<button class="btn" data-do="build">Write the guide</button> <button class="ref" data-post="chooseAi">Use another AI</button>`
    : '<p>Open a project folder first.</p>'
  for (const id of ['flow', 'cases', 'today']) $('#' + id).innerHTML = html
}
function waiting() {
  for (const id of ['cases', 'today']) $('#' + id).innerHTML = '<p class="soft">The guide is being written.</p>'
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
  $('#today').innerHTML = `${stale ? `<p class="bad">${stale} ${stale === 1 ? 'place' : 'places'} in this guide ${stale === 1 ? 'points' : 'point'} at code that has changed since. Treat those parts with care, or write it again.</p>` : ''}<h2>What this project does</h2><p>${inline(g.summary)}</p><p>${inline(g.users)}</p><h2>Your day</h2><div id="progress"></div>
    ${rows(g.day, (b, i) => `<h3>${esc(b.when)}</h3><p>${inline(b.goal)}</p>${b.tasks.map((t, j) => task(`t${i}.${j}`, inline(t.text) +
      (g.use_cases[t.use_case - 1] ? ` <button class="ref" data-case="${t.use_case - 1}">Walk through it</button>` : ''))).join('')}`)}
    <h2>Before you leave</h2><p>Answer each one out loud, then check yourself. Tick the ones you got right.</p>
    ${rows(g.checks, (c, i) => `<details class="check"><summary>${inline(c.question)}</summary><p>${inline(c.answer)}</p>${ref(c)}</details>${task('c' + i, 'I got this right')}`)}
    <h2>Run it</h2>${g.run.length ? rows(g.run, r => `<pre><code>${esc(r.command)}</code></pre><p>${inline(r.why)}</p>`) : '<p class="soft">The project does not say how to run it.</p>'}
    <h2>The parts</h2>${rows(g.parts, p => `<h3>${inline(p.name)}</h3><p>${inline(p.role)}</p>${ref(p)}`)}
    <h2>If you want to change something</h2>${rows(g.changes, c => `<h3>${inline(c.want)}</h3><p>${inline(c.how)}</p>${ref(c)}`)}
    <h2>Watch out for</h2>${rows(g.gotchas, c => `<p>${inline(c.text)}</p>${ref(c)}`)}
    <h2>Words you will hear</h2>${rows(g.glossary, t => `<h3>${inline(t.term)}</h3><p>${inline(t.meaning)}</p>`)}
    <p class="soft">Written ${new Date(made).toLocaleString()}. <button class="ref" data-do="build">Write it again</button></p>`
  progress(); showCases(); showFlow()
}

function showReports({ reports, shared, files, check, github }) {
  $('#reports').innerHTML = `<h2>Go deeper</h2><p class="soft">Each report takes the AI (${esc(ai)}) a few minutes. Day One then looks up every source it gives, and shows you any that is not there.</p>
    <div class="rows">${reports.map(r => `<div><h3>${esc(r.title)}</h3><p>${esc(r.about)}</p>
      ${r.made ? `<p class="soft">${new Date(r.made).toLocaleDateString()}, ${r.checked} of ${r.points} points checked by a person</p>` : ''}${r.stale ? `<p class="bad">${r.stale} of its sources changed since</p>` : ''}${r.error ? `<p class="bad">${inline(r.error)}</p>` : ''}
      ${r.running ? `<p class="soft file" data-doing="${esc(r.id)}">${esc(r.running)}</p><button class="btn quiet" data-halt="${esc(r.id)}">Stop</button>`
        : r.made ? `<button class="btn" data-report="${esc(r.id)}">Read</button>` : `<button class="btn" data-write="${esc(r.id)}">Write it</button>`}</div>`).join('')}</div>
    ${reports.filter(r => r.made).length > 1 ? '<p><button class="ref" data-do="handbook">Save all of them as one PDF</button></p>' : ''}
    ${files.length ? `<h2>Saved files</h2>${files.map(f => `<p><button class="ref file" data-file="${esc(f)}" title="${esc(f)}">${esc(f.split(/[\\/]/).pop())}</button></p>`).join('')}` : ''}
    <h2>Your team</h2>${shared ? '<p>The guide and reports are in the <code>.dayone</code> folder of this project. Commit it after a change, so that others get it.</p>' + (check ? '<p class="soft">Pull requests are checked for changes that put the guide out of date.</p>' : github ? '<p>GitHub can warn on a pull request that puts the guide out of date. It uses no AI.</p><button class="btn quiet" data-post="addCheck">Add the check</button>' : '')
      : '<p>Put the guide and reports in the project, so a senior can check them once and new joiners can read them without an AI.</p><button class="btn quiet" data-do="share">Share with the team</button>'}
    <p class="soft">AI in use: ${esc(ai)}. <button class="ref" data-post="chooseAi">Use another</button></p>`
}
function showHistory(h) {
  const file = p => `<button class="ref file" data-path="${esc(p)}" data-line="1">${esc(p)}</button>`, rows = (items, draw, none) => items.length ? `<div class="rows">${items.map(x => `<div>${draw(x)}</div>`).join('')}</div>` : `<p class="soft">${none}</p>`
  $('#history').innerHTML = !h ? '<p>This project has no git history to read.</p>' : `<h2>What the history shows</h2>
    <p class="soft">Read from git on this computer, without an AI. ${h.commits} commits by ${h.people} ${h.people === 1 ? 'person' : 'people'} since ${new Date(h.since).toLocaleDateString()}.
      ${h.shallow ? 'This is a shallow clone, so older history is missing.' : ''} ${h.commits < 50 ? 'That is little history, so treat the patterns below as hints.' : ''}</p>
    ${h.people > 1 ? `<h2>Who to ask</h2><p class="soft">Who made the most commits in each folder, in the project’s last year.</p>
      ${rows(h.areas, a => `<h3>${esc(a.name)}</h3><p>${a.ask.map(esc).join(', ')}</p>${a.only ? `<p class="soft">Almost all of this was written by one person, so talk to them early.</p>` : ''}`, '')}` : ''}
    <h2>Where the work happens</h2><p class="soft">Files changed most often. Learn these early, and be careful in them.</p>${rows(h.hot, f => `${file(f.path)} <span class="soft">${f.changes} commits</span>`, 'No file has changed three times yet.')}
    <h2>Files that change together</h2><p class="soft">If you change one, check whether the other needs it too.</p>${rows(h.together, p => `${file(p.a)}<br>${file(p.b)}<p class="soft">together in ${p.shared} of ${p.of} commits</p>`, 'No clear pairs.')}
    <h2>Reasons people wrote down</h2><p class="soft">Commit messages with words such as “because” or “instead of”.</p>${rows(h.reasons, c => `<h3>${esc(c.subject)}</h3>${c.body ? `<details><summary>The full message</summary><p class="message">${esc(c.body)}</p></details>` : ''}<p class="soft">${esc(c.author)}, ${new Date(c.date).toLocaleDateString()}</p>`, 'None found. Ask the people above instead.')}`
}

const points = item => item.points.map(p => `<h3>${esc(p.label)}</h3><p>${inline(p.text)}</p>`).join('')
function showTask({ task, changed, left, busy, error, ask, offers }) {
  const box = $('#task'), draft = box.querySelector('textarea')?.value ?? '', post = (type, label, more = '') => `<button class="btn ${more}" data-post="${type}">${label}</button>`
  const note = (error ? `<p class="bad">${inline(error)}</p>` : '') + (busy ? `<p class="soft file" id="taskDoing">${esc(busy)}</p>${post('haltTask', 'Stop', 'quiet')}` : '')
  if (!task) {
    box.innerHTML = `<h2>Do a real task</h2><p>Get a place to start, what could break, and a check at the end. You write the code.</p>${note}
      ${busy ? '' : `<form id="wish"><textarea aria-label="Your task" placeholder="Paste the task or bug you were given" required>${esc(draft)}</textarea><button class="btn">Plan it</button></form>
      ${offers.length ? `<h2>Or start with one of these</h2><div class="rows">${offers.map((o, i) => `<div><button class="ref" data-post="beginTask" data-index="${i}">${inline(o)}</button></div>`).join('')}</div>` : '<p class="soft">No task yet? The report “Good first tasks” finds some.</p>'}`}`
    return
  }
  const { item, check } = task, minutes = Math.max(1, Math.round(((task.finished ?? Date.now()) - task.started) / 60000)), OK = { yes: 'Good', no: 'Not yet', unclear: 'Check this yourself' }
  box.innerHTML = `<h2>${inline(item.title)}</h2><p>${inline(item.text)}</p>${item.evidence.length ? `<h3>Open these, in order</h3><ol>${item.evidence.map(e => `<li>${e.hash ? esc(e.source) : `<button class="ref file" data-path="${esc(e.source)}" data-line="${e.line}" ${e.ok ? `data-anchor="${esc(e.quote)}"` : ''}>${esc(e.source)}</button>`}</li>`).join('')}</ol>` : ''}
    ${points(item)}${ask.length ? `<h3>Stuck?</h3><p>${ask.map(esc).join(' or ')} worked on this code most. <button class="ref" data-post="askTeam">Ask the team</button></p>` : '<p><button class="ref" data-post="askTeam">Stuck? Ask the team</button></p>'}
    <h2>Your change</h2>${changed === null ? '<p class="soft">This needs a project in git.</p>' : changed.length ? `<p>${changed.map(f => `<button class="ref file" data-path="${esc(f)}" data-line="1">${esc(f)}</button>`).join('<br>')}</p>` : '<p class="soft">Nothing changed yet.</p>'}
    ${left.length ? `<h3>Usually changed together with these</h3><p>${left.map(f => `<button class="ref file" data-path="${esc(f)}" data-line="1">${esc(f)}</button>`).join('<br>')}</p><p class="soft">You have not touched them. That may be fine.</p>` : ''}
    ${check ? `<h2>${{ done: 'Looks finished', 'not yet': 'Not finished yet', 'cannot tell': 'Run it to be sure' }[check.verdict]}</h2><p>${inline(check.summary)}</p>
      <div class="rows">${check.points.map(p => `<div><p><strong class="${p.ok === 'no' ? 'bad' : ''}">${OK[p.ok]}:</strong> ${inline(p.text)}</p>${p.path ? ref(p) : ''}</div>`).join('')}</div>
      <p class="soft">${esc(check.ai)} read your change at ${new Date(check.at).toLocaleTimeString()}. It did not run it, so run the tests yourself.</p>` : ''}
    ${note}${busy ? '' : `<div class="walk">${changed?.length ? post('checkTask', check ? 'Check it again' : 'Check my work') : post('refreshTask', 'Look for changes', 'quiet')}${task.finished ? post('dropTask', 'Next task', 'quiet') : post('finishTask', 'It is done', 'quiet')}</div>`}
    <p class="soft">${task.finished ? `Done in ${minutes} minutes.` : `Started ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago.`} ${task.finished ? '' : '<button class="ref" data-post="dropTask">Drop this task</button>'}</p>`
}
function showQuestions({ questions, me, github, shared }) {
  const open = questions.filter(q => !q.answer), list = [...open, ...questions.filter(q => q.answer)], was = $('#team details')?.open
  const act = (q, type, label, more = '') => `<button class="ref" data-post="${type}" data-id="${esc(q.id)}" ${more}>${label}</button>`
  $('#team').innerHTML = `<details ${was || open.some(q => q.ask.includes(me)) ? 'open' : ''}><summary>Questions for the team${questions.length ? ` (${open.length} open, ${questions.length - open.length} answered)` : ''}</summary>
    <div class="rows">${list.map(q => `<div><p><strong>${esc(q.question)}</strong></p>${q.path ? `<button class="ref file" data-path="${esc(q.path)}" data-line="${q.line}" data-anchor="${esc(q.anchor)}">${esc(q.path)}</button>` : ''}
      <p class="soft">${esc(q.by)}, ${new Date(q.at).toLocaleDateString()}${!q.answer && q.ask.length ? `. Best person to ask: ${q.ask.map(esc).join(' or ')}` : ''}</p>
      ${q.answer ? `<p>${esc(q.answer.text)} <span class="soft">${esc(q.answer.by)}</span></p>` : ''}
      <div class="acts">${act(q, 'answer', q.answer ? 'Change the answer' : 'Answer it')}${q.answer ? '' : act(q, 'tell', 'Copy as a message', 'data-how="copy"') + (github ? act(q, 'tell', 'Open as a GitHub issue', 'data-how="issue"') : '')}</div></div>`).join('')}</div>
    <button class="btn quiet" data-post="askTeam">Ask the team</button>
    <p class="soft">${shared ? 'Saved in the .dayone folder. Commit it, and the person to ask is told when they open the project.' : 'Only on this computer, until you share with the team in the Reports tab.'} Answers are used in later AI answers and reports.</p></details>`
}

const receive = {
  show(m) { view(m.view); const d = $('#team details'); if (d) d.open = true },
  task(m) { showTask(m) },
  taskDoing(m) { const at = $('#taskDoing'); if (at) at.textContent = m.text },
  questions(m) { showQuestions(m) },
  reports(m) { showReports(m) },
  history(m) { showHistory(m.history) },
  doing(m) { const at = [...document.querySelectorAll('[data-doing]')].find(x => x.dataset.doing === m.id); if (at) at.textContent = m.text },
  line(m) { document.body.innerHTML = `<div class="stack" aria-live="polite">${showLine(m)}</div>` },
  guide(m) {
    ({ ai, stale } = m)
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
    else if (status.className !== 'bad') status.innerHTML = '<button class="ref" data-post="askTeam">Not clear? Ask the team</button>'
    busy = false; $('#ask form button').textContent = 'Ask'
  },
}
addEventListener('message', e => receive[e.data.type]?.(e.data))

document.addEventListener('click', e => {
  const b = e.target.closest('button')
  if (!b) return
  const d = b.dataset
  if (b.closest('label') || b.closest('summary')) e.preventDefault()
  if (d.view) { view(d.view); if (d.view === 'task') post('refreshTask') }
  else if (d.post) post(d.post, { id: d.id, how: d.how, index: d.index && +d.index })
  else if (d.step) step(+d.step)
  else if (d.case) document.body.classList.contains('line') ? post('walk', { index: +d.case }) : walk(+d.case)
  else if (d.report) post('report', { id: d.report, item: d.item && +d.item })
  else if (d.write) post('write', { id: d.write })
  else if (d.halt) post('halt', { id: d.halt })
  else if (d.file) post('file', { file: d.file })
  else if (d.do === 'share' || d.do === 'handbook') post(d.do)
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
    ${['flow', 'cases', 'today', 'task', 'reports', 'history'].map(id => `<div class="view stack" id="${id}"></div>`).join('')}
    <div class="view" id="ask"><div id="team"></div><div id="chat" class="stack" aria-live="polite"><p class="soft">Ask anything about the project. The AI reads the code before it answers.</p></div>
    <form><textarea aria-label="Your question" placeholder="What happens when…" required></textarea><button class="btn">Ask</button></form></div>`
  view('flow')
  document.addEventListener('submit', e => {
    if (e.target.id !== 'wish') return
    e.preventDefault()
    post('planTask', { wish: e.target.querySelector('textarea').value.trim() })
  })
  $('#ask form').addEventListener('submit', e => {
    e.preventDefault()
    const box = $('#ask textarea')
    if (busy || !box.value.trim()) return
    post('ask', { question: box.value.trim() }); box.value = ''
  })
  // While answering, the same button stops the answer.
  $('#ask form button').addEventListener('click', e => { if (busy) { e.preventDefault(); post('stop') } })
  $('#ask textarea').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.target.form.requestSubmit() }
  })
}
post('ready')
