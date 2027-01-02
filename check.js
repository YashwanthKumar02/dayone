#!/usr/bin/env node
// Runs on a pull request: says which parts of the shared guide the change puts out of date. No AI, no network.
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const core = require('./core')
const rep = require('./report')
const { fitsGuide, drift } = require('./guide')

function check(root, base) {
  const git = (...args) => execFileSync('git', ['-C', root, '-c', 'core.quotepath=off', ...args], { encoding: 'utf8', maxBuffer: 2 ** 26, stdio: ['ignore', 'pipe', 'ignore'] })
  const dir = path.join(root, '.dayone'), parts = [], unreadable = []
  for (const name of fs.existsSync(dir) ? fs.readdirSync(dir).filter(n => /^(guide(-[\w-]+)?|report-[\w-]+)\.json$/.test(n)) : []) {
    let saved
    try { saved = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) } catch { /* reported below */ }
    if (name.startsWith('guide') ? fitsGuide(saved) : rep.fitsSaved(saved)) parts.push(...rep.references(name, saved))
    else unreadable.push(`.dayone/${name}`)
  }
  let changed = null
  try { if (base) changed = new Set(git('diff', '--name-only', '--no-renames', base, 'HEAD').split('\n').filter(Boolean)) } catch { /* no base to compare with */ }
  const now = rep.reader(root), seen = new Map()
  const before = file => { if (!seen.has(file)) { let t; try { t = git('show', `${base}:${file}`) } catch { /* new file */ } seen.set(file, t) } return seen.get(file) }
  const gone = parts.filter(p => !core.findAnchor(now(p.path) ?? '', p.anchor, p.line))
  const broken = changed ? gone.filter(p => changed.has(p.path) && core.findAnchor(before(p.path) ?? '', p.anchor, p.line)) : gone
  return { total: parts.length, broken, older: gone.length - broken.length, unreadable,
    // Where the guide kept a fingerprint, only code that is really different counts, not every edit to the same file.
    touched: changed ? parts.filter(p => changed.has(p.path) && !gone.includes(p) && (!p.print || (drift(p, now) && !drift(p, before)))) : [] }
}

function report(r) {
  const cell = s => s.replace(/[\r\n]+/g, ' ').replace(/[|<>`\\]/g, c => `\\${c}`), list = items => [...new Set(items.map(p => `- ${cell(p.where)} (${cell(p.path)})`))]
  return ['## Day One guide', '',
    r.broken.length ? `**This change puts ${r.broken.length} of ${r.total} references out of date.** Update the guide in VS Code, or ask whoever keeps it.` : `All ${r.total} places the guide points at are still there after this change.`, '',
    ...list(r.broken),
    ...(r.touched.length ? ['', '<details><summary>Code that the guide explains and that you changed: is the explanation still right?</summary>', '', ...list(r.touched).slice(0, 30), '', '</details>'] : []),
    ...(r.older ? ['', `${r.older} more were already out of date before this change.`] : []),
    ...r.unreadable.map(f => `\n**${f} can't be read.** It may hold a merge conflict.`)].join('\n') + '\n'
}

module.exports = { check, report }

if (require.main === module) {
  const root = process.cwd(), base = process.env.DAYONE_BASE ?? 'HEAD^1', r = check(root, base)
  const text = report(r), data = s => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'), prop = s => data(s).replace(/:/g, '%3A').replace(/,/g, '%2C')
  console.log(text)
  if (process.env.GITHUB_ACTIONS) {
    for (const p of r.broken.slice(0, 20)) console.log(`::warning file=${prop(p.path)},title=Day One guide::${data(`${p.where} points at code that this change removed: ${p.anchor}`)}`)
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text)
  }
  if (process.env.DAYONE_FAIL === 'true' && (r.broken.length || r.unreadable.length)) process.exitCode = 1
}
