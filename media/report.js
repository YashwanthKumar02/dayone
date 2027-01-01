const vscode = acquireVsCodeApi()
const content = document.body.appendChild(document.createElement('main'))
addEventListener('message', e => {
  if (e.data.html !== undefined) content.innerHTML = e.data.html
  if (e.data.item !== undefined) document.querySelectorAll('section')[e.data.item]?.scrollIntoView()
})
document.addEventListener('click', async e => {
  const d = e.target.closest('button')?.dataset
  if (!d) return
  if (d.review) vscode.postMessage({ type: 'review', key: d.review, verdict: d.verdict })
  else if (d.path) vscode.postMessage({ type: 'open', path: d.path, line: +d.line, anchor: d.anchor })
  else if (d.do === 'png') {
    const svg = document.querySelector('figure svg'), image = new Image()
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg))
    await image.decode()
    const canvas = document.createElement('canvas'), scale = 2
    canvas.width = image.naturalWidth * scale; canvas.height = image.naturalHeight * scale
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    vscode.postMessage({ type: 'png', data: canvas.toDataURL('image/png').split(',')[1] })
  } else if (d.do) vscode.postMessage({ type: d.do })
})
vscode.postMessage({ type: 'ready' })
