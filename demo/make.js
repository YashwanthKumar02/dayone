// Makes the data for a walkthrough in the browser, from a project that already has a guide with Play:
//   node demo/make.js <project folder> <owner/repo> "<name>" "<licence of its code>" > demo/<name>.json
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process')
const { playRefs, layout } = require('../scene')
const [root, repo, name, licence] = process.argv.slice(2)
if (!licence) throw Error('Usage: node demo/make.js <project folder> <owner/repo> "<name>" "<licence>"')
const { play } = JSON.parse(fs.readFileSync(path.join(root, '.dayone/guide.json'), 'utf8')).guide
const commit = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const code = {}
for (const { key, item: { path: file, line, anchor } } of playRefs(play)) {
  if (!anchor) continue
  const lines = fs.readFileSync(path.join(root, file), 'utf8').split(/\r?\n/), from = Math.max(0, line - 6)
  if (!lines[line - 1]?.includes(anchor.split('\n')[0].trim())) throw Error(`${key}: ${file}:${line} is not the line the walkthrough quotes`)
  code[`${file}:${line}`] = { from: from + 1, lines: lines.slice(from, line + 5) }
}
console.log(JSON.stringify({ name, repo, commit, licence, play, layout: layout(play), code }))
