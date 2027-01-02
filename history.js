// What git knows about a project. No AI, and nothing leaves the machine.
const { execFile } = require('node:child_process')
const os = require('node:os')

// `-C root`, not cwd: on Windows a git.exe planted in the project would be found first.
const git = (root, args, input = '') => new Promise((resolve, reject) => {
  const child = execFile('git', ['-C', root, '-c', 'core.quotepath=off', ...args], { cwd: os.homedir(), maxBuffer: 2 ** 28, windowsHide: true },
    (error, out) => error ? reject(error) : resolve(out))
  child.stdin.on('error', () => {})
  child.stdin.end(input)
})

const NOISE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|go\.sum|poetry\.lock|uv\.lock|Cargo\.lock|Gemfile\.lock|composer\.lock)$|\.(min\.js|map|snap|png|jpe?g|gif|svg|ico|pdf|woff2?)$|(^|\/)(node_modules|vendor|dist|build)\//
const REASON = /\b(because|so that|so the|instead of|in order to|to avoid|to prevent|to keep|rather than|due to|reverts?|work ?around|otherwise|no longer|too (slow|large|many|few)|decided?|trade-?offs?)\b/i
const DECISION_DOC = /(^|\/)(adrs?|decisions?|rfcs?)\/.+\.(md|adoc|rst|txt)$|(^|\/)(architecture|design|decisions?|contributing)[^/]*\.(md|adoc|rst|txt)$/i
const BOT = /\[bot\]|dependabot|renovate/i
const trailers = body => body.replace(/^(co-authored-by|signed-off-by|reviewed-by|change-id):.*$/gim, '').trim()

function parseLog(out) {
  return out.split('\x01').slice(1).map(part => {
    const [head, files] = part.split('\x02'), [hash, author, date, subject, body] = head.split('\x1f')
    return { hash, author, date, subject, body: trailers(body), files: files.split('\n').filter(Boolean) }
  })
}

const top = (map, n) => [...map].sort((a, b) => b[1] - a[1]).slice(0, n)
const count = (map, key) => map.set(key, (map.get(key) ?? 0) + 1)
const area = file => file.includes('/') ? file.slice(0, file.indexOf('/')) : '(top level)'

/** Patterns in the history: `commits` newest first, `tracked` the files that exist today. */
function findFacts(commits, tracked) {
  const exists = new Set(tracked.filter(f => !NOISE.test(f)))
  const changes = new Map(), pairs = new Map(), areas = new Map(), people = new Set()
  const recent = new Date(new Date(commits[0]?.date ?? 0) - 365 * 864e5)
  for (const c of commits) {
    const files = c.files.filter(f => exists.has(f)), human = !BOT.test(c.author)
    if (human) people.add(c.author)
    for (const f of files) count(changes, f)
    for (const name of new Set(files.map(area))) {
      if (!areas.has(name)) areas.set(name, { all: new Map(), recent: new Map() })
      if (!human) continue
      count(areas.get(name).all, c.author)
      if (new Date(c.date) >= recent) count(areas.get(name).recent, c.author)
    }
    // A commit that touches many files (a rename, a format run) says nothing about which belong together.
    if (files.length > 25) continue
    files.sort().forEach((a, i) => files.slice(i + 1).forEach(b => count(pairs, `${a}\0${b}`)))
  }
  return {
    commits: commits.length, people: people.size, since: commits.at(-1)?.date,
    hot: top(changes, 12).filter(([, n]) => n >= 3).map(([path, n]) => ({ path, changes: n })),
    together: [...pairs].map(([key, shared]) => {
      const [a, b] = key.split('\0')
      return { a, b, shared, of: Math.min(changes.get(a), changes.get(b)) }
    }).filter(p => p.shared >= 3 && p.shared / p.of >= 0.5).sort((x, y) => y.shared - x.shared).slice(0, 12),
    areas: [...areas].map(([name, a]) => {
      const total = [...a.all.values()].reduce((x, y) => x + y, 0), [most] = top(a.all, 1)
      return { name, ask: top(a.recent.size ? a.recent : a.all, 3).map(([who]) => who), only: people.size > 1 && total >= 5 && most[1] / total >= 0.8 ? most[0] : '' }
    }).filter(a => a.ask.length).sort((x, y) => x.name.localeCompare(y.name)),
    docs: tracked.filter(f => DECISION_DOC.test(f)).slice(0, 60),
    reasons: commits.filter(c => REASON.test(`${c.subject}\n${c.body}`)).slice(0, 120),
  }
}

/** Everything about `root`, or null when it is not in git or has no commits yet. */
async function readHistory(root) {
  try {
    const [log, files, shallow] = await Promise.all([
      // shortcut: only the last 3,000 commits are read, page through more if older decisions matter
      git(root, ['log', '-n', '3000', '--no-merges', '--no-renames', '--relative', '--name-only', '--format=%x01%H%x1f%an%x1f%aI%x1f%s%x1f%b%x02', '--', '.']),
      git(root, ['ls-files']), git(root, ['rev-parse', '--is-shallow-repository'])])
    const commits = parseLog(log)
    return commits.length ? { log: commits, ...findFacts(commits, files.split('\n').filter(Boolean)), shallow: shallow.trim() === 'true' } : null
  } catch { return null }
}

/** The commit that last changed a line (1-based) of the text in the editor, or null if that is not committed. */
async function lineOrigin(root, file, line, text) {
  try {
    const out = await git(root, ['blame', '-w', '--porcelain', '-L', `${line},${line}`, '--contents', '-', '--', file], text)
    const hash = out.slice(0, 40), field = name => out.match(new RegExp(`^${name} (.*)$`, 'm'))?.[1] ?? ''
    if (/^0+$/.test(hash)) return null
    return { hash, author: field('author'), date: new Date(field('author-time') * 1000).toISOString(), subject: field('summary'),
      body: trailers(await git(root, ['show', '-s', '--format=%b', hash])) }
  } catch { return null }
}

/** Who has worked on a file most, or failing that on its folder. Never `except`, who is asking. */
function whoKnows(h, file, except) {
  const counts = new Map()
  for (const c of h?.log ?? []) if (c.files.includes(file) && !BOT.test(c.author) && c.author !== except) count(counts, c.author)
  return counts.size ? top(counts, 2).map(([who]) => who) : (h?.areas.find(a => a.name === area(file))?.ask ?? []).filter(who => who !== except).slice(0, 2)
}

/** What changed since commit `base`, committed or not. Secret files are left out. */
async function changesSince(root, base) {
  const only = ['--', '.', ...['.env*', '*.pem', '*.key'].map(n => `:(exclude,icase,glob)**/${n}`)]
  const [names, diff, fresh] = await Promise.all([git(root, ['diff', '--relative', '--name-only', '--no-renames', base, ...only]),
    git(root, ['diff', '--relative', '--no-ext-diff', '--no-textconv', base, ...only]), git(root, ['ls-files', '-o', '--exclude-standard', ...only])])
  const added = fresh.split('\n').filter(f => f && !f.startsWith('.dayone/'))
  return { files: [...names.split('\n').filter(f => f && !f.startsWith('.dayone/')), ...added], added, diff }
}
const head = async root => { try { return (await git(root, ['rev-parse', 'HEAD'])).trim() } catch { return '' } }
/** The project's page on GitHub, or ''. */
const githubPage = async root => { try { const m = (await git(root, ['remote', 'get-url', 'origin'])).trim().match(/github\.com[:/]([\w.-]+\/[\w.-]+?)(\.git)?$/); return m ? `https://github.com/${m[1]}` : '' } catch { return '' } }

const userName = async root => { try { return (await git(root, ['config', 'user.name'])).trim() } catch { return '' } }

/** The history as text for a prompt. It names no people. */
function historyText(h) {
  if (!h) return 'This project has no git history to read.'
  const rows = (title, items, draw) => `${title}:\n${items.length ? items.map(draw).join('\n') : 'none found'}`
  return [`${h.commits} commits since ${h.since.slice(0, 10)}${h.shallow ? ' (a shallow clone, so older history is missing)' : ''}.`,
    rows('Files changed most often', h.hot, f => `${f.path}: ${f.changes} commits`),
    rows('Files that usually change together', h.together, p => `${p.a} + ${p.b}: ${p.shared} of ${p.of} commits`),
    rows('Documents that may record decisions', h.docs, f => f),
    rows('Commits whose message may give a reason', h.reasons, c => `commit ${c.hash.slice(0, 10)} (${c.date.slice(0, 10)}): ${c.subject}${c.body ? '\n' + c.body.slice(0, 1200).replace(/^/gm, '    ') : ''}`),
  ].join('\n\n')
}

module.exports = { git, NOISE, BOT, parseLog, findFacts, readHistory, lineOrigin, userName, historyText, whoKnows, changesSince, head, githubPage }
