// What is inside a project, folder by folder, from its files, its import lines and git. No AI, so nothing here is a guess.
const fs = require('node:fs/promises')
const path = require('node:path').posix
const { git, NOISE, BOT } = require('./history')
const { walk } = require('./ai')
const { isSecret } = require('./core')

/** Every file of the project with its size in bytes, without packages, lock files and pictures. */
async function readFiles(root) {
  const list = await git(root, ['ls-files', '-co', '--exclude-standard']).catch(() => walk(root, '**'))
  const sizes = new Map()
  try { for (const l of (await git(root, ['ls-tree', '-r', '-l', 'HEAD'])).split('\n')) { const m = l.match(/^\S+ blob \S+ +(\d+)\t(.+)$/); if (m) sizes.set(m[2], +m[1]) } } catch { /* nothing committed */ }
  return [...new Set(list.split('\n'))].filter(f => f && !NOISE.test(f) && !isSecret(f) && !f.startsWith('.dayone/')).map(f => ({ path: f, size: sizes.get(f) ?? 0 }))
}

const SCRIPT = ['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'mts', 'cts', 'vue', 'svelte'], JVM = ['java', 'kt', 'kts', 'scala', 'groovy'], C = ['c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh', 'm', 'mm']
const globs = exts => exts.map(e => `*.${e}`)

/** Which file uses which: [from, to] pairs, where `to` is a file or a folder. Only imports that lead to a file of the project count. */
async function readImports(root, files) {
  const grep = (pattern, exts) => git(root, ['grep', '-IE', '--null', '--untracked', '-e', pattern, '--', ...globs(exts)]).catch(() => '')
  const [go, rest, mods] = await Promise.all([grep('^(import[[:space:]]+)?[[:space:]]*([a-zA-Z0-9_.]+[[:space:]]+)?"[^"]+"[[:space:]]*(//.*)?$', ['go']),
    grep('^[[:space:]]*(import|from|export|use|pub use|mod|pub mod|require|require_relative|#[[:space:]]*include)[^a-zA-Z0-9_]|\\}[[:space:]]*from[[:space:]]|(require|import)\\(', [...SCRIPT, ...JVM, ...C, 'py', 'rs', 'rb', 'php', 'dart']),
    git(root, ['grep', '-IE', '--null', '--untracked', '-e', '^module[[:space:]]', '--', 'go.mod', '*/go.mod']).catch(() => '')])
  const stems = new Map(), dirs = new Set(), ends = new Map()
  const stem = f => f.replace(/\.\w+$/, '')
  const end = (key, file) => { for (let s = key; s; s = s.includes('/') ? s.slice(s.indexOf('/') + 1) : '') ends.set(s, ends.has(s) && ends.get(s) !== file ? null : file) } // null: more than one
  for (const { path: f } of files) {
    const s = stem(f)
    if (!stems.has(s) || !/\.(d\.ts|css|json|md)$/.test(f)) stems.set(s, f)
    for (let d = path.dirname(f); d !== '.' && !dirs.has(d); d = path.dirname(d)) dirs.add(d)
    if (!f.endsWith('.go')) end(s, f)
  }
  const exact = p => { p = path.normalize(p).replace(/\/$/, ''); return stems.get(p) ?? stems.get(stem(p)) ?? stems.get(`${p}/index`) ?? stems.get(`${p}/__init__`) ?? stems.get(`${p}/mod`) ?? (dirs.has(p) ? p : undefined) }
  // `a/b/C/method`: the last names may be something inside the file.
  const trimmed = (parts, find, least) => { for (let n = parts.length; n >= Math.max(least, parts.length - 2); n--) { const hit = find(parts.slice(0, n).join('/')); if (hit) return hit } }
  const modules = mods.split('\n').filter(Boolean).map(l => { const [f, t] = l.split('\0'); return { name: t.replace(/^module\s+|\s*\/\/.*$/g, '').trim(), dir: path.dirname(f) } }).sort((a, b) => b.name.length - a.name.length)

  const resolve = (from, line) => {
    const ext = from.slice(from.lastIndexOf('.') + 1), here = path.dirname(from), quoted = line.match(/(?:from|import|require|require_relative|include|export[^'"]*from)[\s(]*['"]([^'"]+)['"]/)?.[1]
    if (ext === 'go') {
      const spec = line.match(/"([^"]+)"/)?.[1], m = spec && modules.find(m => spec === m.name || spec.startsWith(m.name + '/'))
      return m && exact(path.join(m.dir, spec.slice(m.name.length)))
    }
    if (SCRIPT.includes(ext)) return !quoted ? undefined : quoted.startsWith('.') ? exact(path.join(here, quoted)) : /^[@~#]\//.test(quoted) ? ends.get(stem(quoted.slice(2))) ?? ends.get(`${quoted.slice(2)}/index`) : undefined
    if (ext === 'py') {
      const m = line.match(/^\s*(?:from\s+(\.*)([\w.]*)\s+import\s+\(?\s*(\w*)|import\s+([\w.]+))/)
      if (!m) return
      const parts = (m[4] ?? m[2]).split('.').filter(Boolean)
      if (m[1]) { const base = [here, ...Array(m[1].length - 1).fill('..'), ...parts]; return exact(path.join(...base, m[3] || '.')) ?? exact(path.join(...base)) }
      const full = m[3] ? [...parts, m[3]] : parts
      return trimmed(full, p => exact(path.join(here, p)), parts.length) ?? trimmed(full, p => exact(p) ?? ends.get(p) ?? ends.get(`${p}/__init__`), Math.max(2, parts.length)) ?? (parts.length === 1 && dirs.has(parts[0]) ? parts[0] : undefined)
    }
    if (JVM.includes(ext)) { const spec = line.match(/^\s*import\s+(?:static\s+)?([\w.]+)/)?.[1]; return spec && trimmed(spec.split('.').filter(Boolean), p => ends.get(p), 2) }
    if (C.includes(ext)) { const m = line.match(/include\s*([<"])([^>"]+)/); return m && ((m[1] === '"' && exact(path.join(here, m[2]))) || (m[1] === '"' || m[2].includes('/') ? ends.get(stem(m[2])) : undefined)) }
    if (ext === 'rs') {
      const mod = line.match(/^\s*(?:pub\s+)?mod\s+(\w+)\s*;/)?.[1]
      if (mod) return exact(path.join(here, mod)) ?? exact(path.join(stem(from), mod))
      const spec = line.match(/\buse\s+crate::([\w:]+)/)?.[1], src = from.lastIndexOf('src/')
      return spec && src >= 0 ? trimmed(spec.split('::').filter(Boolean), p => exact(from.slice(0, src + 4) + p), 1) : undefined
    }
    if (ext === 'php') { const spec = line.match(/^\s*use\s+(?:function\s+)?([\w\\]+)/)?.[1]?.split('\\').slice(1); return spec?.length > 1 ? ends.get(spec.join('/')) : undefined }
    if (ext === 'dart') return quoted && (quoted.startsWith('package:') ? ends.get(stem(quoted.replace(/^package:\w+\//, 'lib/'))) : /^\w+:/.test(quoted) ? undefined : exact(path.join(here, quoted)))
    return quoted && (/require_relative/.test(line) ? exact(path.join(here, quoted)) : quoted.includes('/') ? ends.get(quoted) : undefined) // Ruby
  }
  const known = new Set(files.map(f => f.path)), seen = new Set(), links = []
  for (const l of `${go}\n${rest}`.split('\n')) {
    const cut = l.indexOf('\0'), from = l.slice(0, cut)
    if (cut < 0 || !known.has(from)) continue
    const to = resolve(from, l.slice(cut + 1)), key = `${from}\0${to}`
    if (!to || to === from || seen.has(key)) continue
    seen.add(key); links.push([from, to])
  }
  return links
}

/** Files of one package use each other without an import in these languages, so here the names they define are looked up. */
async function readSiblings(root, files, folder) {
  const near = files.map(f => f.path).filter(f => (path.dirname(f) === '.' ? '' : path.dirname(f)) === folder && /\.(go|java|kt|scala|cs|swift)$/.test(f)).slice(0, 300)
  const texts = await Promise.all(near.map(f => fs.readFile(path.join(root.replaceAll('\\', '/'), f), 'utf8').catch(() => '')))
  const owner = new Map(), own = (name, f) => owner.set(name, owner.has(name) && owner.get(name) !== f ? null : f) // null: defined twice, so unclear
  near.forEach((f, i) => { if (f.endsWith('.go')) { for (const m of texts[i].matchAll(/^(?:func|type|var|const)\s+(?!(?:main|init)\b)(\w{3,})/gm)) own(m[1], f) } else own(path.basename(f).replace(/\.\w+$/, ''), f) })
  return near.flatMap((f, i) => {
    const code = texts[i].replace(/\/\*[\s\S]*?\*\/|\/\/.*|"(?:[^"\\\n]|\\.)*"/g, ' '), used = new Set()
    for (const [word] of code.matchAll(/(?<![.\w])[A-Za-z_]\w*/g)) { const to = owner.get(word); if (to && to !== f && !used.has(to) && !(f.endsWith('.go') && new RegExp(`\\b${word}\\b[^\\n=]*:=`).test(code))) used.add(to) } // not a local variable of that name
    return [...used].map(to => [f, to])
  })
}

const under = (file, folder) => !folder || file === folder || file.startsWith(folder + '/')
/** The box a path falls in when you look at `folder`, or undefined when it is outside. */
const box = (file, folder) => { if (!under(file, folder) || file === folder) return; const rest = folder ? file.slice(folder.length + 1) : file, cut = rest.indexOf('/'); return (folder ? folder + '/' : '') + (cut < 0 ? rest : rest.slice(0, cut)) }
const plural = (n, word) => `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`
const lines = size => Math.round(size / 35) // about 35 characters in a line of code

/** What you see when you open `at`, a folder or a file. `walk` follows one use case of the guide instead of the imports. */
function look({ files, links, log = [], guide }, at = '', walk) {
  const isFile = files.some(f => f.path === at)
  links = [...new Map(links.map(l => [l.join('\0'), l])).values()]
  const roles = new Map(guide?.parts.map(p => [p.path, p]) ?? [])
  const who = names => { const counts = new Map(); for (const n of names) if (!BOT.test(n)) counts.set(n, (counts.get(n) ?? 0) + 1); return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([n]) => n) }
  const boxes = new Map(), put = p => { if (!boxes.has(p)) boxes.set(p, { path: p, name: isFile && p !== at ? p.split('/').slice(-2).join('/') : p.slice(p.lastIndexOf('/') + 1), files: 0, size: 0, commits: 0, by: [], uses: 0, used: 0 }); return boxes.get(p) }
  const arrows = new Map(), arrow = (a, b, label) => { const k = `${a}\0${b}`; if (!arrows.has(k)) arrows.set(k, { from: a, to: b, n: 0, label }); arrows.get(k).n++ }
  const key = isFile ? f => f : f => box(f, at)
  if (isFile) {
    // A file in the middle, with what uses it and what it uses.
    put(at)
    for (const [a, b] of links) if (a === at || b === at) { put(a); put(b); arrow(a, b) }
  } else for (const f of files) { const b = key(f.path); if (b) { const x = put(b); x.files++; x.size += f.size; x.folder = b !== f.path } }
  if (isFile) for (const x of boxes.values()) { const fs = files.filter(f => under(f.path, x.path)); x.files = fs.length; x.size = fs.reduce((s, f) => s + f.size, 0); x.folder = !fs.some(f => f.path === x.path) }
  if (!isFile) for (const [a, b] of links) {
    const x = key(a), y = key(b)
    if (x && y && x !== y) { arrow(x, y); boxes.get(x).uses++; if (boxes.has(y)) boxes.get(y).used++ }
    else if (!x && y && boxes.has(y)) boxes.get(y).outside = (boxes.get(y).outside ?? 0) + 1
  }
  for (const c of log) for (const b of new Set(isFile ? [...boxes.keys()].filter(k => c.files.some(f => under(f, k))) : c.files.map(key))) if (boxes.has(b)) { boxes.get(b).commits++; boxes.get(b).by.push(c.author) }

  let shown, edges, weaker = 0
  const steps = walk === undefined ? undefined : guide?.use_cases[walk]?.steps
  if (steps) {
    const stops = steps.map(s => ({ at: key(s.path), title: s.title })).filter(s => s.at && boxes.has(s.at))
    shown = new Set(stops.map(s => s.at))
    edges = stops.slice(1).flatMap((s, i) => s.at === stops[i].at ? [] : [{ from: stops[i].at, to: s.at, label: s.title.replaceAll('`', '') }]).slice(0, 16)
  } else {
    const weight = b => b.uses + b.used + b.commits + Math.sqrt(b.files) * 2 + (b.uses || b.used ? 100 : b.folder ? 20 : 0) + (b.path === at ? 1e9 : 0) + (b.name.startsWith('.') ? -1e3 : 0) - (/(^|[._\/-])(tests?|spec)([._\/-]|$)/i.test(b.name) ? 150 : 0)
    shown = new Set([...boxes.values()].sort((a, b) => weight(b) - weight(a)).slice(0, 12).map(b => b.path))
    const strong = [...arrows.values()].filter(a => shown.has(a.from) && shown.has(a.to)).sort((a, b) => b.n - a.n)
    weaker = Math.max(0, strong.length - 16)
    edges = strong.slice(0, 16).map(a => ({ from: a.from, to: a.to, label: isFile ? 'uses it' : `uses it in ${plural(a.n, 'place')}` }))
  }
  const all = [...boxes.values()].map(b => {
    const part = roles.get(b.path) ?? [...roles.values()].find(p => b.folder && under(p.path, b.path))
    return { ...b, by: who(b.by), role: part?.role ?? '', about: b.folder ? plural(b.files, 'file') : `about ${plural(lines(b.size), 'line')}` }
  }).sort((a, b) => shown.has(b.path) - shown.has(a.path) || b.commits - a.commits || b.files - a.files || a.path.localeCompare(b.path))
  return { at, isFile, weaker, boxes: all, hidden: all.filter(b => !shown.has(b.path)).length,
    nodes: all.filter(b => shown.has(b.path)).map(b => ({ id: b.path, label: b.name, note: `${b.about}${b.commits ? `, ${plural(b.commits, 'commit')}` : ''}`, go: b.path })), edges }
}

/** How big it is, and its folders with the busiest first. */
function measure(files, log = []) {
  const folders = new Map()
  const each = (file, use) => { for (let d = path.dirname(file), n = file.split('/').length; d !== '.'; d = path.dirname(d)) if (--n <= 5) use(d) }
  for (const f of files) each(f.path, d => { const x = folders.get(d) ?? { path: d, files: 0, size: 0, commits: 0 }; x.files++; x.size += f.size; folders.set(d, x) })
  for (const c of log) { const hit = new Set(); for (const f of c.files) each(f, d => hit.add(d)); for (const d of hit) if (folders.has(d)) folders.get(d).commits++ }
  return { files: files.length, lines: lines(files.reduce((s, f) => s + f.size, 0)),
    folders: [...folders.values()].filter(f => f.files >= 3).map(f => ({ path: f.path, files: f.files, lines: lines(f.size), commits: f.commits })).sort((a, b) => b.commits - a.commits || b.files - a.files) }
}

/** The folders of `folder` as text for a prompt, so that an AI need not list a large project to find its way. */
function outline(files, folder = '') {
  const inside = files.filter(f => under(f.path, folder)), rows = new Map()
  for (const f of inside) { const rest = folder ? f.path.slice(folder.length + 1) : f.path, d = path.dirname(rest).split('/').slice(0, 2).join('/'); rows.set(d, (rows.get(d) ?? 0) + 1) }
  return `${plural(inside.length, 'file')}${folder ? ` in ${folder}` : ''}. The largest folders:\n${[...rows].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([d, n]) => `${d === '.' ? '(top level)' : d}: ${n}`).join('\n')}`
}

module.exports = { readFiles, readImports, readSiblings, look, measure, outline, under, plural }
