// Makes the two project folders for the trial: node trial/make.js <dropline folder> <output folder>
// Both have the same planted bug. Only `with-dayone` has the shared guide.
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const [from, out] = process.argv.slice(2).map(p => path.resolve(p))
if (!out) { console.error('Usage: node trial/make.js <dropline folder> <output folder>'); process.exit(1) }
if (fs.existsSync(out)) { console.error(`${out} already exists. Choose a new folder.`); process.exit(1) }

const LEAVE_OUT = /^(CLAUDE\.md|docs\/INTERVIEW\.md|\.github\/|infra\/iam\/|\.dayone\/)/
const CHANGES = {
  'api/src/checkout.ts': [
    [/^ *\/\/ REMOVE expiresAt: TTL must never.*\n/m, ''], // the bug: a bought reservation keeps its expiry, so TTL deletes it
    ["orderId = :orderId REMOVE expiresAt'", "orderId = :orderId'"]],
  // These would give the answer away.
  'api/test/integration/checkout.test.ts': [[/^.*expect\(Item!\.expiresAt\)\.toBeUndefined\(\);.*\n/m, '']],
  'docs/ARCHITECTURE.md': [[/^A bought reservation has `expiresAt` removed:.*\n/m, ''], ['now+300 while HELD; **removed on confirm**', 'now+300'], [' that checkout removes on confirm', '']],
}

const files = execFileSync('git', ['-C', from, 'ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(f => f && !LEAVE_OUT.test(f))
const copy = (base, to) => { for (const f of fs.readdirSync(base)) { fs.mkdirSync(to, { recursive: true }); fs.copyFileSync(path.join(base, f), path.join(to, f)) } }
for (const group of ['without', 'with-dayone']) {
  const to = path.join(out, group)
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(to, f)), { recursive: true })
    fs.copyFileSync(path.join(from, f), path.join(to, f))
  }
  for (const [f, edits] of Object.entries(CHANGES)) {
    let text = fs.readFileSync(path.join(to, f), 'utf8').replaceAll('\r\n', '\n')
    for (const [a, b] of edits) {
      if (text.split(a).length !== 2) throw new Error(`${f} is not the version this trial was made for: ${a}`)
      text = text.replace(a, b)
    }
    fs.writeFileSync(path.join(to, f), text)
  }
  if (group === 'with-dayone') copy(path.join(__dirname, 'dayone'), path.join(to, '.dayone'))
}
console.log(`Made ${out}. Run "npm ci" in each folder before the trial starts.`)
