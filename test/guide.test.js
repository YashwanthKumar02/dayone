const test = require('node:test')
const assert = require('node:assert')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const gd = require('../guide')
const maps = require('../map')
const rep = require('../report')
const { useTool } = require('../ai')

const ref = (p, anchor, line = 1) => ({ path: p, anchor, line })
const { PLAY, CODE: PLAYED } = require('./play')
const ANSWERS = {
  play: { play: PLAY() },
  picture: { summary: 'S', users: 'U', parts: [{ name: 'P', role: 'r', ...ref('a.js', 'function one() {') }], run: [], use_cases: [{ title: 'Buy', story: 'b' }, { title: 'Fail', story: 'f' }] },
  flow: { flow: [{ id: 1, parent: 0, name: 'one', when: 'always', what: 'w', cases: [1], ...ref('a.js', 'function one() {') }, { id: 2, parent: 1, name: 'two', when: 'x', what: 'w', cases: [], ...ref('a.js', 'function two() {', 4) }, { id: 3, parent: 2, name: 'made up', when: 'x', what: 'w', cases: [], ...ref('a.js', 'never there') }] },
  steps: { walks: [{ use_case: 2, steps: [{ title: 's', explain: 'e', ...ref('a.js', 'function two() {', 4) }] }, { use_case: 9, steps: [] }] },
  day: { day: [], changes: [], gotchas: [], glossary: [], checks: [] },
}
const CODE = PLAYED
const which = schema => gd.STAGES.find(s => s.schema === schema).id
const read = text => () => text

test('a guide that is stopped keeps what is written, and carries on from the same conversation', async () => {
  const draft = gd.newDraft({ folder: 'src' }), kept = [], calls = [], stop = new AbortController()
  const save = async () => { kept.push(JSON.stringify(draft)) }
  await gd.writeGuide(draft, async function* (what) {
    calls.push({ id: which(what.schema), session: what.session, fork: what.fork })
    yield { session: `s-${which(what.schema)}` }
    if (which(what.schema) !== 'picture') { stop.abort(); yield { tool: 'Read', target: 'a.js' }; return }
    yield { result: ANSWERS.picture, session: 's-picture' }
  }, { read: read(CODE), save, signal: stop.signal })
  assert.deepEqual(calls, [{ id: 'picture', session: undefined, fork: undefined }, { id: 'play', session: 's-picture', fork: true }])

  const again = JSON.parse(kept.at(-1).replaceAll('s-play', 's-flow').replace('"play":"s-flow"', '"flow":"s-flow"')), then = []
  assert.ok(gd.fitsDraft(again))
  assert.deepEqual(again.done, ['picture'])
  const error = await gd.writeGuide(again, async function* (what) {
    const id = which(what.schema)
    then.push([id, what.session, what.prompt.startsWith('You were cut off')])
    if (what.session === 's-flow') return yield { error: 'No conversation found with session ID s-flow' } // the AI forgot it
    yield { result: ANSWERS[id] }
  }, { read: read(CODE), save: async () => {}, parallel: 3 })
  assert.equal(error, '')
  assert.ok(then.some(t => t.join() === 'flow,s-flow,true') && then.some(t => t.join() === 'flow,s-picture,false'))
  assert.ok(!then.some(t => t[0] === 'picture'))
  const g = again.guide
  assert.ok(gd.fitsGuide({ made: 1, guide: g }))
  assert.equal(g.use_cases[1].steps[0].title, 's')
  assert.equal(g.flow[2].anchor, '') // the AI made it up, so it can never count as changed
  assert.match(g.flow[0].print, /^[0-9a-f]{12}$/)
})

test('one part that fails does not lose the others', async () => {
  const draft = gd.newDraft({})
  const error = await gd.writeGuide(draft, async function* (what) { const id = which(what.schema); yield id === 'flow' ? { error: 'Usage limit reached' } : { result: ANSWERS[id] } }, { read: read(CODE), save: async () => {}, parallel: 3 })
  assert.equal(error, 'Usage limit reached')
  assert.deepEqual(draft.done.sort(), ['day', 'picture', 'play', 'steps'])
})

test('code that changed inside is noticed, moving and reformatting is not', () => {
  const item = ref('a.js', 'function two() {', 4)
  gd.stamp([item], read(CODE))
  const now = text => gd.drift(item, read(text))
  assert.equal(now(CODE), '')
  assert.equal(now('// new\n\n' + CODE.replaceAll('  return', '\treturn')), '')
  assert.equal(now(CODE.replace('return two()', 'return 9')), '') // another function
  assert.equal(now(CODE.replace('return 2', 'return 3')), 'changed')
  assert.equal(now(CODE.replace('function two', 'function other')), 'gone')
  assert.equal(now('class X {\n  function two() {\n    no\n  }\n}\n' + CODE), '') // the same line twice
  for (const [line, next] of [['const maxRows = 40', 'const maxRows = 90'], ['    private static final int maxRows = 40;', '    private static final int maxRows = 41;'], ['export const maxRows: number = 4', 'export const maxRows: number = 5'], ['\tmaxRows int = 4', '\tmaxRows int = 5']]) {
    const uses = ref('a.js', 'function cap(x) {'), code = `${line}\nconst other = 1\nfunction cap(x) {\n  return x.slice(0, maxRows)\n}\n`
    gd.stamp([uses], read(code))
    assert.equal(gd.drift(uses, read(code.replace(line, next))), 'changed', line)
    assert.equal(gd.drift(uses, read(code.replace('other = 1', 'other = 2'))), '')
  }
  const py = ref('a.py', 'def f(x):'); gd.stamp([py], read('def f(x):\n\n    return 1\nz = 1\n'))
  assert.equal(gd.drift(py, read('def f(x):\n\n    return 1\nz = 2\n')), '')
  assert.equal(gd.drift(py, read('def f(x):\n\n    return 2\nz = 1\n')), 'changed')
})

test('an update repairs only what changed, and a removed call hands on what it invoked', async () => {
  const saved = { made: 1, guide: { ...gd.newDraft({}).guide, ...structuredClone(ANSWERS.flow) } }
  const old = 'function one() {\n  a\n}\nfunction two() {\n  b\n}\nfunction three() {\n  c\n}\n', now = old.replace('  a', '  A').replace('two', 'deux')
  saved.guide.flow[2] = { ...saved.guide.flow[2], name: 'three', ...ref('a.js', 'function three() {', 7) }
  gd.stamp(saved.guide.flow, read(old))
  let asked
  const error = await gd.updateGuide(saved, async function* ({ prompt }) {
    asked = prompt.split('\n').filter(l => l.startsWith('{')).map(l => JSON.parse(l))
    yield { result: { items: [{ key: 'flow.0', verdict: 'rewritten', texts: [{ name: 'what', text: 'new' }, { name: 'id', text: '7' }], ...ref('a.js', 'function one() {') }, { key: 'flow.1', verdict: 'remove', texts: [], ...ref('', '', 0) }, { key: 'flow.2', verdict: 'remove', texts: [], ...ref('', '', 0) }] } }
  }, { read: read(now), save: async () => {} })
  assert.equal(error, '')
  assert.deepEqual(asked.map(a => a.key), ['flow.0', 'flow.1'])
  assert.deepEqual(saved.guide.flow.map(f => [f.id, f.parent, f.name, f.what]), [[1, 0, 'one', 'new'], [3, 1, 'three', 'w']]) // flow.2 was not asked about
  assert.equal(gd.outdated(saved.guide, read(now)).length, 0)
})

test('a shared guide can not point outside the project', () => {
  const ok = folder => gd.fitsGuide({ made: 1, guide: gd.newDraft({}).guide, folder })
  assert.ok(ok('pkg/scheduler') && ok(undefined) && ok('..odd'))
  for (const bad of ['../x', 'a/../../x', '/etc', 'C:\\x', 5]) assert.ok(!ok(bad), String(bad))
  assert.notEqual(gd.fileName('a/b'), gd.fileName('a-b'))
  assert.match(gd.fileName('pkg/é x'), /^guide-[\w-]+\.json$/)
})

const FILES = {
  'go.mod': 'module example.com/shop\n', 'cmd/main.go': 'package main\nimport (\n\t"net/http"\n\tst "example.com/shop/store"\n)\n', 'store/store.go': 'package store\nimport "example.com/other/store"\n', 'net/http/x.go': 'package http\n',
  'web/src/App.tsx': "import { a } from './lib/api'\nimport React from 'react'\nexport * from '@/lib/fmt.js'\nconst x = await import('./lazy')\n", 'web/src/lib/api.ts': 'import {\n  b,\n} from "."\n', 'web/src/lib/index.ts': '', 'web/src/lib/fmt.ts': '', 'web/src/lazy/index.jsx': '', 'react/index.js': '',
  'py/app/main.py': 'from app.services import pay\nfrom .util import x\nimport os\nfrom . import models\n', 'py/app/services/__init__.py': '', 'py/app/services/pay.py': 'from ..util import y\n', 'py/app/util.py': '', 'py/app/models.py': '',
  'j/src/com/acme/A.java': 'import com.acme.util.B;\nimport static com.acme.util.C.go;\nimport java.util.List;\n', 'j/src/com/acme/util/B.java': '', 'j/src/com/acme/util/C.java': '',
  'c/main.c': '#include "io/port.h"\n#include <stdio.h>\n', 'c/io/port.h': '', 'rs/src/main.rs': 'mod db;\nuse crate::db::Pool;\n', 'rs/src/db.rs': '', 'rb/a.rb': "require_relative 'lib/b'\n", 'rb/lib/b.rb': '',
  'package-lock.json': '{}', '.env': 'KEY=canary',
}
test('the map draws the imports of many languages, and none that lead outside the project', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dayone-map-'))
  try {
    for (const [f, text] of Object.entries(FILES)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), text) }
    execFileSync('git', ['-C', root, 'init', '-q'])
    const files = await maps.readFiles(root), links = await maps.readImports(root, files)
    assert.ok(!files.some(f => /lock|\.env/.test(f.path)))
    assert.deepEqual(links.map(l => l.join(' > ')).sort(), ['c/main.c > c/io/port.h', 'cmd/main.go > store', 'j/src/com/acme/A.java > j/src/com/acme/util/B.java', 'j/src/com/acme/A.java > j/src/com/acme/util/C.java',
      'py/app/main.py > py/app/models.py', 'py/app/main.py > py/app/services/pay.py', 'py/app/main.py > py/app/util.py', 'py/app/services/pay.py > py/app/util.py', 'rb/a.rb > rb/lib/b.rb', 'rs/src/main.rs > rs/src/db.rs',
      'web/src/App.tsx > web/src/lazy/index.jsx', 'web/src/App.tsx > web/src/lib/api.ts', 'web/src/App.tsx > web/src/lib/fmt.ts', 'web/src/lib/api.ts > web/src/lib/index.ts'])
    for (const [f, text] of Object.entries({ 'k/Hold.java': 'class Hold { }', 'k/Api.java': 'class Api { Hold h; } // Budget', 'k/Budget.java': '', 'k/a.go': 'func start() {\n\tx.start()\n}\n', 'k/b.go': 'func run() { start() }\n', 'k/c.go': 'package main\nfunc z() { q.start() }\n', 'k/d.go': 'func main() { start := 1; use(start) }\n' })) { fs.mkdirSync(path.join(root, 'k'), { recursive: true }); fs.writeFileSync(path.join(root, f), text) }
    assert.deepEqual(await maps.readSiblings(root, await maps.readFiles(root), 'k'), [['k/Api.java', 'k/Hold.java'], ['k/b.go', 'k/a.go']])
    const top = maps.look({ files, links })
    assert.deepEqual(top.edges, [{ from: 'cmd', to: 'store', label: 'uses it in 1 place' }])
    const src = maps.look({ files, links }, 'web/src')
    assert.deepEqual(src.edges.map(e => [e.from, e.to, e.label]), [['web/src/App.tsx', 'web/src/lib', 'uses it in 2 places'], ['web/src/App.tsx', 'web/src/lazy', 'uses it in 1 place']])
    assert.ok(src.boxes.find(b => b.path === 'web/src/lib').folder)
    const file = maps.look({ files, links }, 'py/app/util.py')
    assert.deepEqual(file.edges.map(e => e.from).sort(), ['py/app/main.py', 'py/app/services/pay.py'])
    const guide = { parts: [{ path: 'store/store.go', role: 'Keeps orders' }], use_cases: [{ title: 'Buy', steps: [{ title: 'start', path: 'cmd/main.go' }, { title: 'keep `it`', path: 'store/store.go' }, { title: 'more', path: 'store/store.go' }] }] }
    const walk = maps.look({ files, links, guide }, '', 0)
    assert.deepEqual([walk.nodes.map(n => n.id).sort(), walk.edges], [['cmd', 'store'], [{ from: 'cmd', to: 'store', label: 'keep it' }]])
    const rows = rep.diagram(Array.from({ length: 12 }, (_, i) => ({ id: `${i}`, label: `${i}`, note: '', go: `${i}` })), [])
    assert.equal(new Set(rows.match(/<rect[^>]* y="[^"]+"/g).map(x => x.match(/ y="([^"]+)/)[1])).size, 3)
    const report = { headline: 's', items: [], questions: [], edges: [], nodes: [{ id: 'a', label: 'A', note: '', path: 'store' }, { id: 'b', label: 'B', note: '', path: 'nowhere' }, { id: 'c', label: 'C', note: '' }] }
    const shown = live => rep.reportHtml('T', { made: 1, report, reviews: {}, kept: [] }, { items: [], live, exists: p => p === 'store' })
    assert.deepEqual(shown(true).match(/data-go="[^"]*"/g), ['data-go="store"']); assert.doesNotMatch(shown(false), /data-go/)
    const html = rep.mapHtml('<shop>', walk, { cases: ['Buy'], walk: 0 })
    assert.match(html, /data-go="store"/); assert.match(html, /Keeps orders/); assert.doesNotMatch(html, /<shop>/)
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }) }
})

test('a file list too long to send says where the files are instead of stopping halfway', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dayone-big-'))
  try {
    for (const d of ['alpha', 'zulu']) { fs.mkdirSync(path.join(root, d, 'deep'), { recursive: true }); for (let i = 0; i < 700; i++) fs.writeFileSync(path.join(root, d, 'deep', `a-file-with-quite-a-long-name-${i}.ts`), '') }
    execFileSync('git', ['-C', root, 'init', '-q'])
    const out = await useTool(root, 'Glob', { pattern: '**/*.ts' })
    assert.match(out, /1400 files/); assert.match(out, /alpha\/deep: 700/); assert.match(out, /zulu\/deep: 700/)
    const m = maps.measure([{ path: 'a/b/x', size: 350 }, { path: 'a/b/y', size: 0 }, { path: 'a/b/z', size: 0 }], [{ files: ['a/b/x', 'a/b/y'] }])
    assert.deepEqual(m, { files: 3, lines: 10, folders: [{ path: 'a/b', files: 3, lines: 10, commits: 1 }, { path: 'a', files: 3, lines: 10, commits: 1 }] })
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }) }
})
