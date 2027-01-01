// node trial/score.js results.csv
// Columns: person, group (dayone or without), minutes, fixed (yes or no), questions. Limit: the time limit in minutes.
const LIMIT = 90
const median = xs => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length

function read(text) {
  const [head, ...rows] = text.trim().split(/\r?\n/).map(l => l.split(',').map(c => c.trim()))
  return rows.filter(r => r.some(Boolean)).map((r, i) => {
    const p = Object.fromEntries(head.map((h, j) => [h, r[j]])), minutes = Number(p.minutes), questions = Number(p.questions)
    if (!['dayone', 'without'].includes(p.group) || !['yes', 'no'].includes(p.fixed) || !p.minutes || !(minutes > 0) || !p.questions || !(questions >= 0)) throw new Error(`Row ${i + 2} is incomplete or wrong: ${r.join(',')}`)
    // Someone who did not fix it took at least the whole time.
    return { group: p.group, fixed: p.fixed === 'yes', minutes: p.fixed === 'yes' ? Math.min(minutes, LIMIT) : LIMIT, questions }
  })
}

/** How often would dealing the same people into two groups at random give a gap at least this big? Tries every way to split them. */
function chance(a, b) {
  const all = [...a, ...b], total = all.reduce((x, y) => x + y, 0), gap = Math.abs(mean(a) - mean(b)) - 1e-9
  let hits = 0, tries = 0
  const pick = (from, left, sum) => {
    if (!left) { tries++; if (Math.abs(sum / a.length - (total - sum) / b.length) >= gap) hits++; return }
    for (let i = from; i <= all.length - left; i++) pick(i + 1, left - 1, sum + all[i])
  }
  pick(0, a.length, 0)
  return hits / tries
}

function score(people) {
  const [a, b] = ['dayone', 'without'].map(g => people.filter(p => p.group === g))
  if (!a.length || !b.length) throw new Error('Both groups need at least one person.')
  const line = (name, key) => `${name}: ${median(a.map(p => p[key]))} with Day One, ${median(b.map(p => p[key]))} without (medians). A gap this big would come up by luck ${Math.round(chance(a.map(p => p[key]), b.map(p => p[key])) * 100)}% of the time.`
  return [`People: ${a.length} with Day One, ${b.length} without`,
    `Fixed it: ${a.filter(p => p.fixed).length} of ${a.length} with Day One, ${b.filter(p => p.fixed).length} of ${b.length} without`,
    line('Minutes to a correct fix', 'minutes'), line('Questions asked', 'questions'),
    'With so few people, treat anything above 5% as not shown either way. Report the result whichever way it goes.'].join('\n')
}

module.exports = { read, chance, score }
if (require.main === module) console.log(score(read(require('node:fs').readFileSync(process.argv[2], 'utf8'))))
