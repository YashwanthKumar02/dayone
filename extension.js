const vscode = require('vscode')
const crypto = require('node:crypto')
const { existsSync } = require('node:fs')
const fs = require('node:fs/promises')
const path = require('node:path')
const core = require('./core')
const git = require('./history')
const ai = require('./ai')
const job = require('./task')
const rep = require('./report')
const gd = require('./guide')
const maps = require('./map')
const { layout } = require('./scene')

exports.activate = context => {
  // shortcut: only the first folder of a multi-root workspace is covered, add a folder picker if people need it
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
  const store = context.storageUri?.fsPath
  const shared = root && path.join(root, '.dayone') // once this folder exists it is where the guide and reports live
  const views = {}, panels = {}, running = new Map(), failed = {}
  const marker = vscode.window.createTextEditorDecorationType({
    isWholeLine: true, overviewRulerColor: '#d9b400',
    light: { backgroundColor: '#ffe66b' }, dark: { backgroundColor: '#6b5a10' },
  })
  let folder = context.workspaceState.get('folder', ''), saved = null, draft = null, project, building = null, asking = null, session, notes = {}, reading = null, skills = [], past, lastQuestion = ''
  context.subscriptions.push(marker, { dispose() { building?.abort(); asking?.abort(); reading?.abort(); busyTask?.stop.abort(); for (const r of running.values()) r.stop.abort() } })

  const send = (view, message) => views[view]?.webview.postMessage(message)
  const readFrom = async (dir, name, ok) => { try { const data = JSON.parse(await fs.readFile(path.join(dir, name), 'utf8')); return ok(data) ? data : null } catch { return null } }
  const readJson = async (name, ok) => await readFrom(shared, name, ok) ?? await readFrom(store, name, ok)
  const isGuide = gd.fitsGuide, guideFile = () => gd.fileName(folder)
  // A shared file with a merge conflict in it still holds what people wrote, so it is never written over.
  const broken = async name => existsSync(path.join(shared, name)) && !await readFrom(shared, name, name.startsWith('guide') ? isGuide : rep.fitsSaved)
    ? `\`.dayone/${name}\` can't be read, perhaps because of a merge conflict. Repair it or delete it first.` : ''
  const writeJson = async (name, data, dir = existsSync(shared) ? shared : store) => {
    const problem = dir === shared && await broken(name)
    if (problem) throw new Error(problem)
    await fs.mkdir(dir, { recursive: true }); await fs.writeFile(path.join(dir, name), JSON.stringify(data, null, dir === shared ? 1 : 0))
  }
  const history = () => past ??= git.readHistory(root)
  /** The guide for the chosen folder, or as much of a new one as has been written. */
  async function load() {
    if (!store) return
    saved = await readJson(guideFile(), isGuide)
    draft = await readFrom(store, `draft-${guideFile()}`, gd.fitsDraft)
    const old = await readFrom(store, 'lines.json', o => o?.notes)
    notes = old && old.made === current()?.made ? old.notes : {}
  }
  const current = () => saved ?? (draft?.done.includes('picture') ? draft : null)
  const loaded = load()
  /** The files, their imports and sizes: read once, and again when the window has been away from them. */
  const files_ = () => project ??= (async () => { const files = await maps.readFiles(root); return { files, links: maps.readImports(root, files) } })()
  async function guides() {
    const found = new Map()
    for (const dir of [store, shared]) {
      let names = []
      try { names = (await fs.readdir(dir)).filter(n => /^guide(-[\w-]+)?\.json$/.test(n)) } catch { continue }
      for (const name of names) { const g = await readFrom(dir, name, isGuide); if (g && gd.fileName(g.folder ?? '') === name) found.set(g.folder ?? '', g) }
    }
    return found
  }
  const ticks = () => context.workspaceState.get(`ticks:${current()?.made}`, [])

  /* which AI */
  const setting = name => vscode.workspace.getConfiguration('dayone').get(name)
  const editorModels = async () => { try { return await vscode.lm?.selectChatModels() ?? [] } catch { return [] } }
  const aiName = () => setting('ai') === 'server' ? setting('server.model') || 'your server' : setting('ai').startsWith('editor:') ? setting('ai').slice(7) : 'Claude'
  async function* run(what, signal) {
    const chosen = setting('ai')
    if (chosen === 'server') {
      const url = setting('server.url'), model = setting('server.model')
      if (!url || !model) return void (yield { error: 'The AI server has no address or model yet. Choose the AI again.' })
      return yield* ai.runChat(root, what, ai.serverChat({ url, model, key: await context.secrets.get('server.key') }), { signal, room: setting('server.contextTokens') })
    }
    if (!chosen.startsWith('editor:')) return yield* ai.runClaude(root, what, { signal })
    const model = (await editorModels()).find(m => m.id === chosen.slice(7))
    if (!model) return void (yield { error: `The model ${chosen.slice(7)} is not available in the editor now. Sign in to its extension, or choose another AI.` })
    yield* ai.runChat(root, what, editorChat(model), { signal, room: Math.floor(model.maxInputTokens * 0.8) })
  }
  const editorChat = model => async function* (messages, tools, signal) {
    const M = vscode.LanguageModelChatMessage, Text = vscode.LanguageModelTextPart, sent = []
    for (const m of messages) {
      if (m.role === 'assistant') sent.push(M.Assistant([...(m.text ? [new Text(m.text)] : []), ...m.calls.map(c => new vscode.LanguageModelToolCallPart(c.id, c.name, c.input))]))
      else if (m.role === 'tool') {
        const part = new vscode.LanguageModelToolResultPart(m.id, [new Text(m.text)])
        if (sent.at(-1).results) sent.at(-1).results.push(part) // the answers to one turn go back together
        else sent.push({ results: [part] })
      } else sent.push(M.User(m.text))
    }
    const source = new vscode.CancellationTokenSource(), stop = () => source.cancel()
    signal?.addEventListener('abort', stop)
    try {
      const reply = await model.sendRequest(sent.map(m => m.results ? M.User(m.results) : m), { justification: 'Day One explains this project to you.', tools: tools.map(t => ({ name: t.name, description: t.description, inputSchema: t.schema })) }, source.token)
      for await (const part of reply.stream) {
        if (part instanceof Text) yield { text: part.value }
        else if (part instanceof vscode.LanguageModelToolCallPart) yield { call: { id: part.callId, name: part.name, input: part.input } }
      }
    } finally { signal?.removeEventListener('abort', stop); source.dispose() }
  }
  async function chooseAi() {
    const pick = await vscode.window.showQuickPick([
      { label: 'Claude Code', description: 'the claude command on this computer', ai: 'claude' },
      ...(await editorModels()).map(m => ({ label: m.name, description: `${m.vendor}, through the editor`, detail: m.maxInputTokens < 60000 ? 'Small: fine for lines and questions, may struggle with the guide' : undefined, ai: `editor:${m.id}` })),
      { label: 'A server', description: 'Ollama, LM Studio or a company gateway that speaks the OpenAI format', ai: 'server' },
    ], { title: 'Which AI should Day One use?', placeHolder: 'Copilot models appear here when you are signed in to Copilot' })
    if (!pick) return
    const config = vscode.workspace.getConfiguration('dayone'), set = (name, value) => config.update(name, value, vscode.ConfigurationTarget.Global)
    if (pick.ai === 'server') {
      const url = await vscode.window.showInputBox({ title: 'Address of the server', value: setting('server.url') || 'http://localhost:11434/v1', ignoreFocusOut: true, validateInput: v => /^https?:\/\/[^\s]+$/.test(v) ? '' : 'Start with http:// or https://' })
      if (!url) return
      const model = await vscode.window.showInputBox({ title: 'Name of the model', value: setting('server.model'), ignoreFocusOut: true })
      if (!model) return
      const key = await vscode.window.showInputBox({ title: 'Key, if the server needs one', password: true, ignoreFocusOut: true, prompt: 'Kept in the secret storage of VS Code. Leave empty for none.' })
      if (key === undefined) return
      await set('server.url', url); await set('server.model', model)
      await (key ? context.secrets.store('server.key', key) : context.secrets.delete('server.key'))
    }
    await set('ai', pick.ai)
  }
  let doing = {}, size
  const sendGuide = error => {
    const g = current(), old = g ? gd.outdated(g.guide, rep.reader(root)) : []
    send('guide', {
      type: 'guide', ai: aiName(), name: root && path.basename(root), folder, size, error, building: !!building, kept: !!saved, updating: !!building?.update,
      draft: draft && { from: draft.ai, stages: gd.STAGES.map(s => ({ id: s.id, name: s.name, done: draft.done.includes(s.id), doing: doing[s.id] })) },
      old: Object.fromEntries(old.map(r => [r.key, r.state])),
      made: g?.made, updated: g?.updated, guide: g?.guide, tree: g && core.tree(g.guide.flow), ticks: ticks(), played: context.workspaceState.get(`play:${g?.made}`),
    })
  }

  const measure = async () => {
    const at = folder, { files } = await files_(), { folders, ...total } = maps.measure(files.filter(f => maps.under(f.path, at)))
    if (at === folder) { size = total; if (!current() && !building) sendGuide() }
  }

  /* the guide, for the whole project or one folder */
  async function build({ again } = {}) {
    if (building || !root) return
    const mine = building = new AbortController(), name = guideFile(), problem = await broken(name)
    let error = problem
    if (!problem) try {
      if (again || !draft) draft = gd.newDraft({ folder, ai: aiName() })
      // A conversation belongs to one AI. What is already written can be carried on by any.
      if (draft.ai !== aiName()) { draft.sessions = {}; draft.ai = aiName() }
      let saving = Promise.resolve()
      const work = draft, save = () => saving = saving.then(() => writeJson(`draft-${name}`, work, store)) // one at a time: the parts finish side by side
      doing = {}
      sendGuide()
      await save()
      error = await gd.writeGuide(work, run, {
        read: file => rep.reader(root)(file), signal: mine.signal, outline: maps.outline((await files_()).files, folder),
        parallel: aiName() === 'Claude' ? 4 : 1, // someone's own computer, or a small allowance, may not manage several at once
        save: async () => { await save(); if (work.done.length !== work.shown) { work.shown = work.done.length; sendGuide() } },
        at: (stage, text) => { doing[stage.id] = text; send('guide', { type: 'activity', id: stage.id, text }) },
      })
      // A small model may not manage Play, and the rest of the guide is worth having without it.
      if (gd.STAGES.every(s => s.id === 'play' || work.done.includes(s.id))) {
        saved = { made: work.made, ai: work.ai, ...(saved?.made === work.made && saved.updated && { updated: saved.updated }), ...(folder && { folder }), guide: work.guide }
        await writeJson(name, saved)
      }
      if (work.done.length === gd.STAGES.length) {
        draft = null
        await fs.rm(path.join(store, `draft-${name}`), { force: true })
      }
    } catch (e) { error = e.message }
    building = null
    sendGuide(error)
    sendPlay()
  }
  /** For a guide from before Play, or one where Play could not be written or repaired. */
  function addPlay() {
    if (building || !saved || saved.guide.play) return
    draft ??= { ...gd.newDraft({ folder, ai: aiName() }), made: saved.made, done: gd.STAGES.map(s => s.id).filter(id => id !== 'play'), guide: structuredClone(saved.guide) }
    return build()
  }
  async function update() {
    if (building || !saved) return
    const mine = building = new AbortController(), name = guideFile()
    mine.update = true
    let error = await broken(name)
    if (!error) try {
      sendGuide()
      error = await gd.updateGuide(saved, run, { read: file => rep.reader(root)(file), signal: mine.signal, save: () => writeJson(name, saved), at: text => send('guide', { type: 'activity', id: 'update', text }) })
      notes = {} // they were written from the old entries
    } catch (e) { error = e.message }
    building = null
    sendGuide(error)
    sendPlay()
  }
  async function dropDraft() {
    if (building || !draft) return
    if (await vscode.window.showWarningMessage(saved?.made === draft.made ? 'Throw away the unfinished walkthrough? The rest of the guide stays.' : `Throw away the ${draft.done.length} of ${gd.STAGES.length} parts written so far?`, { modal: true }, 'Throw away') !== 'Throw away' || building) return
    await fs.rm(path.join(store, `draft-${guideFile()}`), { force: true })
    draft = null
    sendGuide()
  }
  async function choose(to) {
    if (building) return void vscode.window.showInformationMessage('Day One: a guide is being written. Wait for it, or stop it first.')
    folder = to
    await context.workspaceState.update('folder', folder)
    session = undefined
    await load()
    size = undefined
    sendGuide()
    sendPlay()
    measure()
  }
  async function chooseFolder() {
    if (!root) return
    const pick = vscode.window.createQuickPick()
    Object.assign(pick, { title: 'Which part will you work on?', placeholder: 'Type to find a folder', matchOnDescription: true, busy: true })
    pick.onDidAccept(() => { const [x] = pick.selectedItems; pick.hide(); if (x?.to !== undefined) choose(x.to) })
    pick.onDidHide(() => pick.dispose())
    pick.show()
    const [{ files }, h, have] = await Promise.all([files_(), history(), guides()]), m = maps.measure(files, h?.log)
    const item = (to, detail) => ({ label: to || 'The whole project', to, description: detail }), line = f => `${maps.plural(f.files, 'file')}${f.commits ? `, ${maps.plural(f.commits, 'commit')}` : ''}`
    const wanted = getTask()?.item.evidence[0]?.source, near = wanted && m.folders.filter(f => maps.under(wanted, f.path)).sort((a, b) => b.path.length - a.path.length)[0]
    const title = label => ({ label, kind: vscode.QuickPickItemKind.Separator })
    pick.items = [item('', line(m)), ...(near ? [title('Where your task is'), item(near.path, line(near))] : []),
      ...(have.size ? [title('Guides you can read now'), ...[...have.keys()].filter(Boolean).sort().map(f => item(f, 'guide written'))] : []),
      title(h ? 'Folders, most worked on first' : 'Folders, largest first'), ...m.folders.filter(f => !have.has(f.path)).slice(0, 3000).map(f => item(f.path, line(f)))]
    pick.busy = false
  }
  const relative = uri => path.relative(root, uri.fsPath).replaceAll('\\', '/')

  /* the map */
  let mapAt = '', mapWalk, mapSvg = ''
  async function drawMap() {
    const panel = panels.map, at = mapAt
    if (!project) panel?.webview.postMessage({ html: '<article><p>Reading the files and their imports. A very large project takes some seconds.</p></article>' })
    const { files, links } = await files_(), h = await history(), g = current()?.guide
    const isFile = files.some(f => f.path === mapAt), siblings = await maps.readSiblings(root, files, isFile ? mapAt.slice(0, Math.max(0, mapAt.lastIndexOf('/'))) : mapAt)
    const view = maps.look({ files, links: [...await links, ...siblings], log: h?.log, guide: g }, mapAt, mapWalk)
    if (at !== mapAt) return // another box was opened meanwhile
    mapSvg = rep.diagram(view.nodes, view.edges)
    panel?.webview.postMessage({ top: true, html: rep.mapHtml(path.basename(root), view, { cases: g?.use_cases.filter(u => u.steps.length).length ? g.use_cases.map(u => u.title) : [], walk: mapWalk, guided: (await guides()).has(mapAt) }) })
  }
  async function openMap(at = folder) {
    if (!root) return
    mapAt = at
    if (panels.map) { panels.map.reveal(); return drawMap() }
    reportPanel('map', 'Map', { ready: drawMap, svg: () => exportFile('map', 'svg', mapSvg), png: m => exportFile('map', 'png', Buffer.from(m.data, 'base64')),
      go: m => openMap(m.path), walk: m => { mapWalk = m.index; return drawMap() },
      guide: async () => { await choose(mapAt); vscode.commands.executeCommand('dayone.guide.focus') } })
  }

  /* Play */
  function sendPlay() {
    const g = current(), play = g?.guide.play
    if (!panels.play) return
    if (!play) return panels.play.dispose()
    panels.play.webview.postMessage({ play, layout: layout(play), name: folder || path.basename(root), progress: context.workspaceState.get(`play:${g.made}`) })
  }
  async function openPlay() {
    await loaded
    if (!current()?.guide.play) { await vscode.commands.executeCommand('dayone.guide.focus'); return send('guide', { type: 'show', view: 'play' }) }
    if (panels.play) return panels.play.reveal()
    // The picture and the code side by side need the room. Both panels are one click away.
    for (const side of ['closeSidebar', 'closeAuxiliaryBar']) vscode.commands.executeCommand(`workbench.action.${side}`)
    reportPanel('play', 'Play', {
      ready: sendPlay, task: async () => { await vscode.commands.executeCommand('dayone.guide.focus'); send('guide', { type: 'show', view: 'task' }); sendTask() },
      progress: async m => { await context.workspaceState.update(`play:${current()?.made}`, m.progress); send('guide', { type: 'played', progress: m.progress }) },
    }, 'play')
  }
  function reportPanel(id, title, does, page = 'report') {
    const panel = panels[id] = vscode.window.createWebviewPanel('dayone.report', title, vscode.ViewColumn.One, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [media] })
    panel.onDidDispose(() => { delete panels[id] })
    does = { open: m => open(m, panel.viewColumn === vscode.ViewColumn.One ? vscode.ViewColumn.Two : vscode.ViewColumn.One), go: m => openMap(m.path), ...does }
    panel.webview.onDidReceiveMessage(m => does[m.type]?.(m))
    panel.webview.html = pageFor(panel.webview, page)
  }

  /* jump to code */
  let latest = 0
  async function open({ path: file, line, anchor }, viewColumn) {
    const turn = ++latest
    const full = path.resolve(root, file)
    if (path.relative(root, full).startsWith('..') || path.isAbsolute(path.relative(root, full))) return
    let doc
    try { doc = await vscode.workspace.openTextDocument(full) } catch {
      return void vscode.window.showWarningMessage(`Day One: ${file} can't be opened. It may have been moved or deleted since the guide was written.`)
    }
    if (turn !== latest) return // something else was opened meanwhile
    const at = !anchor ? Math.min(line, doc.lineCount) : core.findAnchor(doc.getText(), anchor, line)
    const editor = await vscode.window.showTextDocument(doc, { preserveFocus: true, viewColumn })
    if (!at) return void vscode.window.showWarningMessage(`Day One: this code in ${file} has changed since the guide was written.`)
    const range = doc.lineAt(Math.max(at, 1) - 1).range
    for (const other of vscode.window.visibleTextEditors) other.setDecorations(marker, [])
    editor.setDecorations(marker, [range])
    editor.selection = new vscode.Selection(range.start, range.start)
    editor.revealRange(range, vscode.TextEditorRevealType.InCenter)
  }

  /* the clicked line */
  async function explainLine(editor) {
    const doc = editor.document, line = editor.selection.active.line + 1
    const file = root && path.relative(root, doc.uri.fsPath).replaceAll('\\', '/')
    if (!root || doc.uri.scheme !== 'file' || file.startsWith('..') || path.isAbsolute(file)) return
    await loaded
    reading?.abort()
    const mine = reading = new AbortController()
    const code = doc.lineAt(line - 1).text.trim(), text = doc.getText(), made = current()?.made
    let state, origin, mentions, asked
    const show = next => { state = next; if (!mine.signal.aborted) send('line', { type: 'line', file, line, code, titles: current()?.guide.use_cases.map(u => u.title) ?? [], origin, mentions, asked, ...state }) }
    if (core.isSecret(file)) return show({ error: 'This file usually holds secrets, so it is not sent to an AI.' })
    if (!code) return show({ blank: true })
    // From git and the reports, so this part also works without an AI.
    Promise.all([git.lineOrigin(root, file, line, text), mentionsOf(file), loadQuestions()]).then(([o, m, q]) => { origin = o; mentions = m; asked = q.filter(x => x.path === file && x.answer); show(state) })
    const key = crypto.createHash('sha256').update(`${file}\0${line}\0${text}`).digest('hex')
    if (notes[key]) return show({ done: true, note: core.parseLine(notes[key]) })
    show({ loading: true })
    let answer = ''
    try {
      // `quick`: this runs on every click, and the prompt already holds the file and the call tree.
      for await (const e of run({ prompt: core.linePrompt(current()?.guide, file, text, line), quick: true }, mine.signal)) {
        if (mine.signal.aborted) return // another line was clicked
        if (e.error) return show({ error: e.error })
        if (e.text) show({ note: core.parseLine(answer += e.text) })
        if (!('result' in e)) continue
        show({ done: true, note: core.parseLine(answer) })
        if (made === current()?.made) {
          notes[key] = answer
          await writeJson('lines.json', { made, notes }, store)
        }
      }
    } catch (e) { show({ error: e.message }) }
  }

  /* out of date */
  const staleIn = (name, s) => { const read = rep.reader(root); return rep.references(name, s).filter(r => !core.findAnchor(read(r.path) ?? '', r.anchor, r.line)).length }
  async function addCheck() {
    const file = path.join(root, '.github', 'workflows', 'dayone.yml')
    if (!existsSync(file)) {
      await fs.mkdir(path.dirname(file), { recursive: true })
      await fs.copyFile(path.join(context.extensionPath, 'media', 'dayone.yml'), file)
    }
    await vscode.window.showTextDocument(vscode.Uri.file(file))
    sendReports()
  }

  /* questions for the team: one file each, so that two people never edit the same one */
  const questionDir = () => path.join(existsSync(shared) ? shared : store, 'questions')
  async function loadQuestions() {
    const all = new Map()
    for (const dir of [path.join(store, 'questions'), path.join(shared, 'questions')]) {
      let names = []
      try { names = (await fs.readdir(dir)).filter(n => /^[\w-]+\.json$/.test(n)) } catch { continue }
      for (const name of names) { const q = await readFrom(dir, name, job.fitsQuestion); if (q) all.set(name, { ...q, id: name, dir }) }
    }
    return [...all.values()].sort((a, b) => b.at.localeCompare(a.at))
  }
  const saveQuestion = async ({ id, dir, ...q }) => { await fs.mkdir(dir, { recursive: true }); await fs.writeFile(path.join(dir, id), JSON.stringify(q, null, 1)) }
  const sendQuestions = async () => send('guide', { type: 'questions', me: await git.userName(root), github: !!await git.githubPage(root), shared: existsSync(shared), questions: (await loadQuestions()).map(({ dir, ...q }) => q) })
  async function askTeam({ question = lastQuestion } = {}) {
    question = await vscode.window.showInputBox({ title: 'What do you want to ask the team?', value: question, ignoreFocusOut: true, prompt: 'It is saved with the line you have open, and with who has worked on that code.' })
    if (!question?.trim()) return
    const editor = vscode.window.activeTextEditor ?? vscode.window.visibleTextEditors[0], file = editor?.document.uri.scheme === 'file' ? path.relative(root, editor.document.uri.fsPath).replaceAll('\\', '/') : ''
    const inside = file && !file.startsWith('..') && !path.isAbsolute(file) && !core.isSecret(file), at = new Date().toISOString(), by = await git.userName(root) || 'Someone'
    await saveQuestion({
      id: `${at.slice(0, 10)}-${crypto.randomBytes(4).toString('hex')}.json`, dir: questionDir(), question: question.trim(), by, at,
      path: inside ? file : '', line: inside ? editor.selection.active.line + 1 : 0, anchor: inside ? editor.document.lineAt(editor.selection.active.line).text.trim() : '',
      ask: inside ? git.whoKnows(await history(), file, by) : [],
    })
    await sendQuestions()
    send('guide', { type: 'show', view: 'ask' })
  }
  async function answerQuestion({ id }) {
    const q = (await loadQuestions()).find(q => q.id === id)
    const text = q && await vscode.window.showInputBox({ title: q.question, value: q.answer?.text, ignoreFocusOut: true, prompt: 'Everyone who wonders about this later will see your answer.' })
    if (!text?.trim()) return
    await saveQuestion({ ...q, answer: { text: text.trim(), by: await git.userName(root) || 'Someone', at: new Date().toISOString() } })
    sendQuestions()
  }
  async function tell({ id, how }) {
    const q = (await loadQuestions()).find(q => q.id === id)
    if (!q) return
    const text = job.message(q, path.basename(root))
    if (how === 'copy') {
      await vscode.env.clipboard.writeText(text)
      return void vscode.window.showInformationMessage('Day One: the message is copied. Paste it in your team chat.')
    }
    const page = await git.githubPage(root)
    if (page) vscode.env.openExternal(vscode.Uri.parse(`${page}/issues/new?title=${encodeURIComponent(q.question.slice(0, 120))}&body=${encodeURIComponent(text)}`, true))
  }
  async function remind() {
    const me = await git.userName(root), mine = me ? (await loadQuestions()).filter(q => !q.answer && q.ask.includes(me) && q.by !== me) : []
    if (mine.length && await vscode.window.showInformationMessage(`Day One: ${mine.length === 1 ? 'a question is' : `${mine.length} questions are`} waiting for you. "${mine[0].question.slice(0, 100)}"`, 'Show')) {
      await vscode.commands.executeCommand('dayone.guide.focus')
      send('guide', { type: 'show', view: 'ask' })
    }
  }

  /* a task, from start to done */
  const getTask = () => context.workspaceState.get('task')
  let busyTask = null
  async function sendTask(error) {
    const task = getTask(), h = await history(), first = await loadReport('first-tasks')
    let changed = null, left = []
    if (task?.base) try { changed = (await git.changesSince(root, task.base)).files; left = job.leftOut(h, changed) } catch { /* the starting commit is gone */ }
    send('guide', { type: 'task', task: task && { ...task, item: rep.checkItems([task.item], rep.reader(root), [])[0] }, changed, left, busy: busyTask?.doing, error, me: await git.userName(root),
      ask: task ? git.whoKnows(h, task.item.evidence[0]?.source ?? '', await git.userName(root)) : [], offers: first?.report.items.map(i => i.title) ?? [] })
  }
  const setTask = async task => { await context.workspaceState.update('task', task); await sendTask() }
  const begin = async item => setTask({ item, base: await git.head(root), started: Date.now() })
  async function withTask(what, use) {
    if (busyTask) return
    const mine = busyTask = { stop: new AbortController(), doing: 'Reading the code' }
    let error
    try {
      await sendTask()
      for await (const e of run(await what(), mine.stop.signal)) {
        if (e.tool) send('guide', { type: 'taskDoing', text: mine.doing = `${e.tool} ${e.target}` })
        if (e.error) error = e.error
        if (!('result' in e)) continue
        const wrong = await use(e.result)
        if (wrong) error = wrong
      }
    } catch (e) { error = e.message }
    busyTask = null
    await sendTask(error)
  }
  const planTask = ({ wish }) => withTask(
    async () => ({ prompt: job.planPrompt(skills.find(s => s.id === 'first-tasks').body, wish, git.historyText(await history())), schema: rep.REPORT_SCHEMA }),
    async r => rep.fits(rep.REPORT_SCHEMA, r) && r.items.length ? void await context.workspaceState.update('task', { item: r.items[0], base: await git.head(root), started: Date.now() }) : 'The AI finished without a plan. Try again.')
  const checkTask = () => withTask(async () => {
    const task = getTask(), changes = await git.changesSince(root, task.base)
    if (!changes.files.length) throw new Error('Nothing has changed since you started this task. Save your files first.')
    return { prompt: job.checkPrompt(task.item, changes, job.leftOut(await history(), changes.files)), schema: job.CHECK_SCHEMA }
  }, async r => rep.fits(job.CHECK_SCHEMA, r) ? void await context.workspaceState.update('task', { ...getTask(), check: { ...r, at: Date.now(), ai: aiName() } }) : 'The AI finished without an answer. Try again.')

  /* reports */
  const loadReport = id => readJson(`report-${id}.json`, rep.fitsSaved)
  async function loadSkills() {
    const from = async dir => { try { return await fs.readdir(dir) } catch { return [] } }
    const own = path.join(context.extensionPath, 'skills'), team = path.join(shared, 'skills')
    const places = [...rep.ORDER.map(id => [id, own]), ...(await from(team)).filter(id => /^[\w-]+$/.test(id) && !rep.ORDER.includes(id)).map(id => [id, team])]
    skills = (await Promise.all(places.map(async ([id, dir]) => { try { return rep.parseSkill(id, await fs.readFile(path.join(dir, id, 'SKILL.md'), 'utf8')) } catch { return null } }))).filter(Boolean)
  }
  const files = () => context.workspaceState.get('files', []).filter(f => existsSync(f))
  async function sendReports() {
    if (!root) return
    send('guide', { type: 'reports', ai: aiName(), check: existsSync(path.join(root, '.github', 'workflows', 'dayone.yml')), github: !!await git.githubPage(root), shared: existsSync(shared), files: files(), reports: await Promise.all(skills.map(async ({ id, title, about }) => {
      const s = await loadReport(id)
      return { id, title, about, stale: s && staleIn(`report-${id}.json`, s), running: running.get(id)?.doing, error: await broken(`report-${id}.json`) || failed[id], made: s?.made, points: s?.report.items.length, checked: s && s.report.items.filter((_, i) => s.reviews['i' + i]?.verdict).length }
    })) })
  }
  async function writeReport(id) {
    const skill = skills.find(s => s.id === id)
    if (!skill || running.has(id) || await broken(`report-${id}.json`) || running.has(id)) return sendReports()
    const turn = { stop: new AbortController(), doing: 'Reading the history' }
    running.set(id, turn)
    delete failed[id]
    past = undefined
    let made = false
    try {
      await sendReports()
      const prompt = rep.reportPrompt(skill, git.historyText(await history()), [...rep.teamNotes(await loadReport(id)), ...job.answered(await loadQuestions())])
      for await (const e of run({ prompt, schema: rep.REPORT_SCHEMA }, turn.stop.signal)) {
        if (e.tool) send('guide', { type: 'doing', id, text: turn.doing = e.tool === 'StructuredOutput' ? 'Writing it down' : `${e.tool} ${e.target}` })
        if (e.error) failed[id] = e.error
        if (!('result' in e)) continue
        if (!rep.fits(rep.REPORT_SCHEMA, e.result)) { failed[id] = 'The AI finished without a report. Try again.'; continue }
        // Read again: someone may have answered a question while this ran.
        await writeJson(`report-${id}.json`, { made: Date.now(), ai: aiName(), report: e.result, reviews: {}, kept: rep.teamNotes(await loadReport(id)) })
        made = true
      }
    } catch (e) { failed[id] = e.message }
    running.delete(id)
    await sendReports()
    if (made) await openReport(id)
  }
  const inProject = p => { const rel = path.relative(root, path.resolve(root, p)); return !rel.startsWith('..') && !path.isAbsolute(rel) && existsSync(path.join(root, rel)) }
  async function html(id, live) {
    const s = await loadReport(id)
    if (!s) return
    const h = await history(), ask = file => h?.people > 1 ? git.whoKnows(h, file) : []
    return rep.reportHtml(skills.find(k => k.id === id).title, s, { items: rep.checkItems(s.report.items, rep.reader(root), h?.log ?? []), ask, live, exists: p => inProject(p) })
  }
  async function renderReport(id, item) {
    const body = await html(id, true), drawn = body?.includes('<figure>'), b = (what, label) => `<button class="ref" data-do="${what}">${label}</button>`
    panels[id]?.webview.postMessage({ item, html: body ? `<div class="bar">${b('pdf', 'Save as PDF')}${drawn ? b('png', 'Save diagram as PNG') + b('svg', 'Save diagram as SVG') : ''}${b('again', 'Write it again')}</div>${body}` : '<p>This report is no longer there.</p>' })
  }
  async function openReport(id, item) {
    const skill = skills.find(s => s.id === id)
    if (!skill) return
    if (panels[id]) { panels[id].reveal(); return renderReport(id, item) }
    reportPanel(id, skill.title, {
      ready: () => renderReport(id, item),
      again: () => writeReport(id),
      pdf: () => exportPdf([id]),
      png: m => exportFile(id, 'png', Buffer.from(m.data, 'base64')),
      svg: async () => { const s = await loadReport(id); if (s) exportFile(id, 'svg', rep.diagram(s.report.nodes, s.report.edges)) },
      review: m => review(id, m),
    })
  }
  async function review(id, { key, verdict }) {
    const before = (await loadReport(id))?.reviews[key], made = (await loadReport(id))?.made
    let note = before?.note
    if (verdict !== 'right') {
      note = await vscode.window.showInputBox({ value: note, ignoreFocusOut: true, title: key[0] === 'q' ? 'What is the answer?' : verdict === 'wrong' ? 'What is right instead?' : 'Your note',
        prompt: existsSync(shared) ? 'Saved in the .dayone folder with your git name, for the whole team.' : 'Saved with your git name, on this computer until you share it.' })
      if (note === undefined) return
    }
    const by = await git.userName(root) || 'Someone', s = await loadReport(id) // read again: a teammate's review may have arrived
    if (!s || s.made !== made) return
    if (verdict === 'note') verdict = s.reviews[key]?.verdict
    if (note || verdict) s.reviews[key] = { ...(verdict && { verdict }), ...(note && { note }), by, at: new Date().toISOString() }
    else delete s.reviews[key]
    await writeJson(`report-${id}.json`, s)
    await renderReport(id)
    sendReports()
  }
  async function mentionsOf(file) {
    const all = await Promise.all(skills.map(async k => (await loadReport(k.id))?.report.items.flatMap((item, i) =>
      item.evidence.some(e => e.source === file) ? [{ id: k.id, item: i, title: item.title, report: k.title }] : []) ?? []))
    return all.flat().slice(0, 5)
  }
  async function share() {
    await fs.mkdir(shared, { recursive: true })
    for (const name of [...[...(await guides()).keys()].map(gd.fileName), ...skills.map(s => `report-${s.id}.json`)]) {
      const data = await readFrom(store, name, name.startsWith('guide') ? isGuide : rep.fitsSaved)
      if (data && !existsSync(path.join(shared, name))) await writeJson(name, data, shared)
    }
    for (const { dir, ...q } of await loadQuestions()) if (dir !== path.join(shared, 'questions')) await saveQuestion({ ...q, dir: path.join(shared, 'questions') })
    sendReports(); sendQuestions()
    vscode.window.showInformationMessage('Day One: the guide, reports and questions are now in the .dayone folder of this project. Commit it, and everyone who opens the project with Day One can read them without an AI.')
  }

  /* files to keep */
  async function exportFile(name, type, data) {
    const uri = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.file(path.join(root, `${path.basename(root)}-${name}.${type}`)), filters: { [type.toUpperCase()]: [type] } })
    if (!uri) return
    let file = uri.fsPath
    try {
      if (type !== 'pdf') await fs.writeFile(file, data)
      else if (!await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Day One: saving the PDF' }, () => rep.savePdf(data, file))) {
        file = file.replace(/\.pdf$/i, '') + '.html'
        await fs.writeFile(file, data)
        vscode.window.showWarningMessage('Day One: making a PDF needs Edge or Chrome, and neither was found. A web page was saved instead, which any browser can print to PDF.')
      }
    } catch (e) { return void vscode.window.showErrorMessage(`Day One: the file could not be saved. ${e.message}`) }
    await context.workspaceState.update('files', [file, ...files().filter(f => f !== file)].slice(0, 20))
    sendReports()
    if (await vscode.window.showInformationMessage(`Day One: saved ${path.basename(file)}.`, 'Open')) openFile(file)
  }
  async function exportPdf(ids) {
    const parts = (await Promise.all(ids.map(id => html(id, false)))).filter(Boolean), name = ids.length > 1 ? 'handbook' : ids[0]
    if (parts.length) await exportFile(name, 'pdf', rep.page(`${path.basename(root)}: ${name}`, await fs.readFile(path.join(media.fsPath, 'report.css'), 'utf8'), parts))
  }
  function openFile(file) {
    if (!files().includes(file)) return
    const uri = vscode.Uri.file(file)
    return /\.(png|svg)$/i.test(file) ? vscode.commands.executeCommand('vscode.open', uri) : vscode.env.openExternal(uri) // VS Code cannot show PDFs
  }

  /* questions */
  async function ask(question, shown = question) {
    if (asking || !root) return
    asking = new AbortController()
    lastQuestion = shown
    send('guide', { type: 'question', text: shown, first: !session })
    try {
      const known = job.answered(await loadQuestions()).map(a => `- ${a.about}: ${a.note}`).join('\n')
      const system = core.ASK_RULES + (folder ? `\nThey work on the folder \`${folder}\`.` : '') + (known ? `\n\nWhat the team has answered before. Use it, and say that it comes from the team:\n${known}` : '')
      for await (const e of run({ prompt: question, system, session }, asking.signal)) {
        if (e.session) session = e.session
        send('guide', { type: 'answer', text: e.text, tool: e.tool && `${e.tool} ${e.target}`, error: e.error })
      }
    } catch (e) { send('guide', { type: 'answer', error: e.message }) }
    send('guide', { type: 'answered', stopped: asking.signal.aborted })
    asking = null
  }

  const handlers = {
    ready: async view => {
      await loaded
      if (root) await loadSkills()
      if (view !== 'guide') return
      sendGuide(root && await broken(guideFile()) || undefined)
      if (!root) return
      measure()
      sendReports(); sendQuestions()
      past = undefined
      sendTask()
      const h = await history()
      send('guide', { type: 'history', history: h && { ...h, log: undefined, reasons: h.reasons.slice(0, 40) } })
    },
    build, addPlay, play: openPlay, update, dropDraft, chooseFolder, open, map: m => openMap(m.path),
    again: () => build({ again: true }), halt1: () => building?.abort(),
    ask: m => ask(m.question),
    stop: () => asking?.abort(),
    report: m => openReport(m.id, m.item),
    write: m => writeReport(m.id),
    halt: m => running.get(m.id)?.stop.abort(),
    share, chooseAi, addCheck, askTeam, answer: answerQuestion, tell, planTask, checkTask,
    beginTask: async m => { const item = (await loadReport('first-tasks'))?.report.items[m.index]; if (item) begin(item) },
    refreshTask: () => sendTask(),
    haltTask: () => busyTask?.stop.abort(),
    finishTask: () => setTask({ ...getTask(), finished: Date.now() }),
    dropTask: () => setTask(undefined),
    file: m => openFile(m.file),
    handbook: () => exportPdf(skills.map(s => s.id)),
    walk: async m => { await vscode.commands.executeCommand('dayone.guide.focus'); send('guide', m) },
    ticks: m => context.workspaceState.update(`ticks:${current()?.made}`, m.ticks),
  }
  const media = vscode.Uri.joinPath(context.extensionUri, 'media')
  const pageFor = (webview, name) => {
    const url = file => webview.asWebviewUri(vscode.Uri.joinPath(media, file)), file = ['report', 'play'].includes(name) ? name : 'panel'
    return `<!doctype html><html lang="en"><head><meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src ${webview.cspSource}; script-src ${webview.cspSource}">
        <link rel="stylesheet" href="${url(`${file}.css`)}"></head><body class="${name}"><script src="${url(`${file}.js`)}"></script></body></html>`
  }
  const provider = name => ({
    resolveWebviewView(view) {
      views[name] = view
      view.onDidDispose(() => { delete views[name] })
      view.webview.options = { enableScripts: true, localResourceRoots: [media] }
      view.webview.onDidReceiveMessage(m => handlers[m.type]?.(m.type === 'ready' ? name : m))
      view.webview.html = pageFor(view.webview, name)
    },
  })

  let timer
  context.subscriptions.push(
    ...['guide', 'line'].map(name => vscode.window.registerWebviewViewProvider(`dayone.${name}`, provider(name),
      { webviewOptions: { retainContextWhenHidden: true } })),
    vscode.window.onDidChangeTextEditorSelection(e => {
      if (e.kind !== vscode.TextEditorSelectionChangeKind.Mouse) return
      e.textEditor.setDecorations(marker, [])
      // Only while "This line" is on screen: closing it is how you turn this off.
      if (!views.line?.visible || e.selections.length > 1 || !e.selections[0].isEmpty) return
      clearTimeout(timer)
      timer = setTimeout(() => explainLine(e.textEditor), 250)
    }),
    vscode.commands.registerCommand('dayone.chooseAi', chooseAi),
    vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('dayone')) { session = undefined; sendGuide(); sendReports() } }), // a conversation belongs to one AI
    vscode.commands.registerCommand('dayone.askTeam', async () => { await vscode.commands.executeCommand('dayone.guide.focus'); send('guide', { type: 'show', view: 'ask' }); askTeam({ question: '' }) }),
    vscode.commands.registerCommand('dayone.play', openPlay),
    vscode.commands.registerCommand('dayone.map', uri => openMap(uri && root ? relative(uri) : undefined)),
    vscode.commands.registerCommand('dayone.folder', async uri => { await vscode.commands.executeCommand('dayone.guide.focus'); return uri && root ? choose(relative(uri)) : chooseFolder() }),
    vscode.window.onDidChangeWindowState(e => { if (e.focused) project = past = undefined }), // files may have changed meanwhile
    vscode.commands.registerCommand('dayone.build', async () => { await vscode.commands.executeCommand('dayone.guide.focus'); build() }),
    vscode.commands.registerCommand('dayone.explain', async () => {
      const editor = vscode.window.activeTextEditor
      if (!editor) return
      if (editor.selection.isEmpty) {
        await vscode.commands.executeCommand('dayone.line.focus')
        return explainLine(editor)
      }
      if (core.isSecret(editor.document.uri.fsPath)) return void vscode.window.showWarningMessage('Day One: this file usually holds secrets, so it is not sent to an AI.')
      const { start, end } = editor.selection, file = vscode.workspace.asRelativePath(editor.document.uri, false)
      await vscode.commands.executeCommand('dayone.guide.focus')
      ask(`Explain lines ${start.line + 1} to ${end.line + 1} of ${file}: what they do, why they are there, and a concrete case that reaches them.\n\n${editor.document.getText(editor.selection)}`,
        `Explain ${file}, lines ${start.line + 1} to ${end.line + 1}`)
    }),
  )
  if (root) remind()
}
