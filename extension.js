const vscode = require('vscode')
const crypto = require('node:crypto')
const fs = require('node:fs/promises')
const path = require('node:path')
const core = require('./core')

const FUNCTIONS = [vscode.SymbolKind.Function, vscode.SymbolKind.Method, vscode.SymbolKind.Constructor]

exports.activate = context => {
  // shortcut: only the first folder of a multi-root workspace is covered, add a folder picker if people need it
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
  const store = context.storageUri?.fsPath
  const views = {}
  const marker = vscode.window.createTextEditorDecorationType({
    isWholeLine: true, overviewRulerColor: '#d9b400',
    light: { backgroundColor: '#ffe66b' }, dark: { backgroundColor: '#6b5a10' },
  })
  let saved = null, building = null, asking = null, session, notes = {}, reading = null
  context.subscriptions.push(marker, { dispose() { building?.abort(); asking?.abort(); reading?.abort() } })

  const send = (view, message) => views[view]?.webview.postMessage(message)
  const readJson = async name => { try { return JSON.parse(await fs.readFile(path.join(store, name), 'utf8')) } catch { return null } }
  const writeJson = async (name, data) => { await fs.mkdir(store, { recursive: true }); await fs.writeFile(path.join(store, name), JSON.stringify(data)) }
  const loaded = (async () => {
    if (!store) return
    saved = await readJson('guide.json')
    const old = await readJson('lines.json')
    if (old && old.made === saved?.made) notes = old.notes
  })()
  const ticks = () => context.workspaceState.get(`ticks:${saved?.made}`, [])
  const sendGuide = error => send('guide', {
    type: 'guide', name: root && path.basename(root), building: !!building, error, made: saved?.made, guide: saved?.guide,
    tree: saved && core.tree(saved.guide.flow), ticks: ticks(),
  })

  /* the project guide */
  async function build() {
    if (building || !root) return
    building = new AbortController()
    sendGuide()
    let error
    try {
      for await (const e of core.runClaude(root, core.GUIDE_PROMPT,
        ['--no-session-persistence', '--json-schema', JSON.stringify(core.GUIDE_SCHEMA)], { signal: building.signal })) {
        if (e.tool) send('guide', { type: 'activity', text: e.tool === 'StructuredOutput' ? 'Writing the guide' : `${e.tool} ${e.target}` })
        if (e.error) error = e.error
        if ('result' in e) {
          if (!e.result) { error = 'Claude finished without writing a guide. Try again.'; continue }
          saved = { made: Date.now(), guide: e.result }
          notes = {} // they name use cases of the old guide
          await writeJson('guide.json', saved)
        }
      }
    } catch (e) { error = e.message }
    building = null
    sendGuide(error)
  }

  /* jump to code */
  async function open({ path: file, line, anchor }) {
    const full = path.resolve(root, file)
    if (path.relative(root, full).startsWith('..') || path.isAbsolute(path.relative(root, full))) return
    let doc
    try { doc = await vscode.workspace.openTextDocument(full) } catch {
      return void vscode.window.showWarningMessage(`Day One: ${file} can't be opened. It may have been moved or deleted since the guide was written.`)
    }
    const at = anchor === undefined ? Math.min(line, doc.lineCount) : core.findAnchor(doc.getText(), anchor, line)
    const editor = await vscode.window.showTextDocument(doc, { preserveFocus: true })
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
    const code = doc.lineAt(line - 1).text.trim(), text = doc.getText(), made = saved?.made
    const show = state => send('line', { type: 'line', file, line, code, titles: saved?.guide.use_cases.map(u => u.title) ?? [], ...state })
    if (core.isSecret(file)) return show({ error: 'This file usually holds secrets, so it is not sent to Claude.' })
    if (!code) return show({ blank: true })
    const key = crypto.createHash('sha256').update(`${file}\0${line}\0${text}`).digest('hex')
    if (notes[key]) return show({ done: true, note: core.parseLine(notes[key]) })
    show({ loading: true })
    const mine = reading = new AbortController()
    let answer = ''
    try {
      for await (const e of core.runClaude(root, core.linePrompt(saved?.guide, file, text, line),
        // Haiku, and no tools: this runs on every click, and the prompt already holds the file and the call tree.
        ['--model', 'haiku', '--effort', 'low', '--no-session-persistence'], { signal: mine.signal, tools: '' })) {
        if (mine.signal.aborted) return // another line was clicked
        if (e.error) return show({ error: e.error })
        if (e.text) show({ note: core.parseLine(answer += e.text) })
        if (!('result' in e)) continue
        show({ done: true, note: core.parseLine(answer) })
        if (made === saved?.made) {
          notes[key] = answer
          await writeJson('lines.json', { made, notes })
        }
      }
    } catch (e) { show({ error: e.message }) }
  }

  /* questions */
  async function ask(question, shown = question) {
    if (asking || !root) return
    asking = new AbortController()
    send('guide', { type: 'question', text: shown, first: !session })
    try {
      for await (const e of core.runClaude(root, question,
        ['--append-system-prompt', core.ASK_RULES, ...(session ? ['--resume', session] : [])], { signal: asking.signal })) {
        if (e.session) session = e.session
        send('guide', { type: 'answer', text: e.text, tool: e.tool && `${e.tool} ${e.target}`, error: e.error })
      }
    } catch (e) { send('guide', { type: 'answer', error: e.message }) }
    send('guide', { type: 'answered', stopped: asking.signal.aborted })
    asking = null
  }

  const handlers = {
    ready: async view => { await loaded; if (view === 'guide') sendGuide() },
    build, open,
    ask: m => ask(m.question),
    stop: () => asking?.abort(),
    walk: async m => { await vscode.commands.executeCommand('dayone.guide.focus'); send('guide', m) },
    ticks: m => context.workspaceState.update(`ticks:${saved?.made}`, m.ticks),
  }
  const provider = name => ({
    resolveWebviewView(view) {
      views[name] = view
      view.onDidDispose(() => { delete views[name] })
      view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')] }
      view.webview.onDidReceiveMessage(m => handlers[m.type]?.(m.type === 'ready' ? name : m))
      const url = file => view.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'media', file))
      view.webview.html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${view.webview.cspSource}; script-src ${view.webview.cspSource}">
        <link rel="stylesheet" href="${url('panel.css')}"></head><body class="${name}"><script src="${url('panel.js')}"></script></body></html>`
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
    vscode.commands.registerCommand('dayone.build', async () => { await vscode.commands.executeCommand('dayone.guide.focus'); build() }),
    vscode.commands.registerCommand('dayone.explain', async () => {
      const editor = vscode.window.activeTextEditor
      if (!editor) return
      if (editor.selection.isEmpty) {
        await vscode.commands.executeCommand('dayone.line.focus')
        return explainLine(editor)
      }
      if (core.isSecret(editor.document.uri.fsPath)) return void vscode.window.showWarningMessage('Day One: this file usually holds secrets, so it is not sent to Claude.')
      const { start, end } = editor.selection, file = vscode.workspace.asRelativePath(editor.document.uri, false)
      await vscode.commands.executeCommand('dayone.guide.focus')
      ask(`Explain lines ${start.line + 1} to ${end.line + 1} of ${file}: what they do, why they are there, and a concrete case that reaches them.\n\n${editor.document.getText(editor.selection)}`,
        `Explain ${file}, lines ${start.line + 1} to ${end.line + 1}`)
    }),
  )
}
