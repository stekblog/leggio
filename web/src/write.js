// Writing without leaving the reader: mark a passage (highlight, underline, bold, colour) and add or edit one block.
// Every change goes into the .md file itself; blocks know their source lines through data-l (see main.js).
import { Highlighter, Underline, Bold, Plus, Pencil, Sparkles } from 'lucide'
import { state, native, scroller } from './main.js'
import { ui, icon } from './ui.js'
import { openWriting, isWriting } from './editor.js'
import { toggleChat } from './chat.js'
import { t } from './i18n.js'

const $ = s => document.querySelector(s)
const doc = $('#doc')
const COLORS = ['#f0806a', '#e5b454', '#a3d65c', '#4cc9b0', '#7b93ff', '#c792ea']

let tool, gut, quietUntil = 0
export function initWrite() {
  document.body.insertAdjacentHTML('beforeend', `
    <div id="seltool">
      <button data-w="==" title="${t('Evidenzia')}">${icon(Highlighter, 16)}</button>
      <button data-w="u" title="${t('Sottolinea')}">${icon(Underline, 16)}</button>
      <button data-w="**" title="${t('Grassetto')}">${icon(Bold, 16)}</button>
      <span class="sep"></span>${COLORS.map(c => `<button class="dot" data-c="${c}" style="--c:${c}" title="${t('Colore')}"></button>`).join('')}
      <span class="sep"></span><button data-ai title="${t("Chiedi all'IA su questo pezzo")}">${icon(Sparkles, 16)}</button>
    </div>
    <div id="gutter"><button data-g="add" title="${t('Aggiungi sotto')}">${icon(Plus, 15)}</button><button data-g="edit" title="${t('Modifica questo pezzo')}">${icon(Pencil, 14)}</button></div>`)
  tool = $('#seltool'); gut = $('#gutter')

  // Selection toolbar: stays open while you work on the same selection; buttons light up for what the passage already has.
  // After the first click on the toolbar the selection stops being painted (it would tint the colours you are choosing) but stays selected.
  const html = document.documentElement
  const hideTool = () => { if (Date.now() > quietUntil) { tool.classList.remove('on'); html.classList.remove('quietsel') } }
  document.addEventListener('mousedown', e => { if (!e.target.closest('#seltool')) html.classList.remove('quietsel') })
  document.addEventListener('mouseup', e => setTimeout(() => { if (!e.target.closest?.('#seltool')) showTool() || hideTool() }))
  scroller.addEventListener('scroll', hideTool, { passive: true })
  document.addEventListener('selectionchange', () => { if (getSelection().isCollapsed) hideTool() })
  tool.addEventListener('mousedown', e => e.preventDefault())   // keep the selection while clicking
  tool.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return
    if (b.hasAttribute('data-ai')) return toggleChat(true, getSelection().toString().trim())
    html.classList.add('quietsel')
    const on = b.classList.contains('on')
    const w = b.dataset.w
    if (w === '**') markSelection(w, on ? 'remove' : 'add', '')
    else if (w && on && tgt !== w) { tgt = w; showTool(true) }   // already there: the colours now paint this one
    else if (w) { tgt = on ? 'text' : w; markSelection(w, on ? 'remove' : 'add', '') }
    else if (tgt === 'text') markSelection('color', on ? 'remove' : 'add', b.dataset.c)
    else markSelection(tgt, 'recolor', on ? '' : b.dataset.c)
  })

  // Gutter: + and pencil only when the pointer is in the left margin, beside the block at that height.
  let cur = null
  const hideGut = () => { gut.classList.remove('on'); cur = null }
  scroller.addEventListener('mousemove', e => {
    if (e.target.closest('#gutter')) return
    const d = doc.getBoundingClientRect()
    if (isWriting() || tool.classList.contains('on') || e.clientX > d.left + 6 || e.clientX < d.left - 90) return hideGut()
    const b = document.elementFromPoint(d.left + 14, e.clientY)?.closest('#doc [data-l]')
    if (!b) return hideGut()
    if (b === cur) return
    cur = b
    const r = b.getBoundingClientRect()
    gut.style.top = r.top - d.top + doc.offsetTop + Math.min(r.height, 30) / 2 + 'px'
    gut.style.left = doc.offsetLeft - 46 + 'px'
    gut.classList.add('on')
  }, { passive: true })
  scroller.addEventListener('mouseleave', hideGut)
  doc.after(gut)   // inside the scrolling page, so it moves with the text
  const layer = document.createElement('div'); layer.id = 'sel-layer'; doc.before(layer)
  let raf = 0
  const paint = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paintSelection(layer) }) }
  document.addEventListener('selectionchange', paint); addEventListener('resize', paint)
  gut.addEventListener('click', e => {
    const g = e.target.closest('[data-g]'); if (!g || !cur) return
    const line = +cur.dataset.l.split('-')[0] + state.fmLines; hideGut(); openWriting({ line, add: g.dataset.g === 'add' })
  })
}

let last = null   // the passage the toolbar is working on, so a click still lands if the page was redrawn meanwhile
let tgt = 'text'  // what the one row of colours paints: the text, the highlight ('==') or the underline ('u')
function showTool(keep) {
  const s = getSelection(), info = selInfo(s)
  if (!info) return false
  last = info
  const rng = s.getRangeAt(0), r = rng.getBoundingClientRect()
  tool.style.left = Math.max(12, Math.min(innerWidth - 12, r.left + r.width / 2)) + 'px'
  tool.style.top = r.top - 10 + 'px'
  // What the selected passage already has (touching it is enough): those buttons are lit straight away.
  const touch = q => [...info.blk.querySelectorAll(q)].find(el => rng.intersectsNode(el)) || null
  const rgb = c => { const d = document.createElement('i'); d.style.color = c; return d.style.color }
  const mk = touch('mark'), u = touch('u'), span = touch('span[style*="color"]'), has = { '==': mk, u }
  if (!keep || (tgt !== 'text' && !has[tgt])) tgt = mk ? '==' : u ? 'u' : 'text'
  for (const [w, el] of [['==', mk], ['u', u], ['**', touch('strong')]]) {
    const b = tool.querySelector(`[data-w="${w}"]`); b.classList.toggle('on', !!el); b.classList.toggle('tgt', tgt === w)
  }
  const cur = tgt === '==' ? mk.style.getPropertyValue('--m').trim() : tgt === 'u' ? u.style.textDecorationColor : span?.style.color
  tool.querySelectorAll('[data-c]').forEach(d => d.classList.toggle('on', !!cur && rgb(d.dataset.c) === rgb(cur)))
  tool.classList.add('on'); gut.classList.remove('on')
  return true
}

// One soft rectangle per line of selected text, cut to the height of the letters (plus a hair).
function paintSelection(layer) {
  const s = getSelection()
  if (!s.rangeCount || s.isCollapsed || document.activeElement?.tagName === 'TEXTAREA' || !doc.contains(s.getRangeAt(0).commonAncestorContainer)) return layer.replaceChildren()
  const r = s.getRangeAt(0), base = layer.getBoundingClientRect(), out = []
  const w = document.createTreeWalker(r.commonAncestorContainer.nodeType === 3 ? r.commonAncestorContainer.parentNode : r.commonAncestorContainer, NodeFilter.SHOW_TEXT)
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (!r.intersectsNode(n) || !n.data.trim()) continue
    const t = document.createRange(); t.selectNodeContents(n)
    if (n === r.startContainer) t.setStart(n, r.startOffset)
    if (n === r.endContainer) t.setEnd(n, r.endOffset)
    for (const b of t.getClientRects()) if (b.width > 1) out.push([b.left, b.top, b.right, b.bottom])
  }
  // Pieces on the same line become one rectangle, so formatting inside the selection leaves no seams.
  const lines = []
  for (const q of out.sort((x, y) => x[1] - y[1] || x[0] - y[0])) {
    const l = lines.find(z => Math.abs(z[1] + z[3] - q[1] - q[3]) < 12 && q[0] <= z[2] + 6)
    if (l) { l[0] = Math.min(l[0], q[0]); l[1] = Math.min(l[1], q[1]); l[2] = Math.max(l[2], q[2]); l[3] = Math.max(l[3], q[3]) } else lines.push(q)
  }
  layer.replaceChildren(...lines.map(([l, t, r, b]) => {
    const d = document.createElement('i')
    d.style.cssText = `left:${l - base.left - 1}px;top:${t - base.top - 1}px;width:${r - l + 2}px;height:${b - t + 2}px`
    return d
  }))
}

// ---------- source helpers ----------
const lines = () => state.text.split('\n')
const range = el => el.dataset.l.split('-').map(n => +n + state.fmLines)

function selBlock(s) {
  if (!s.rangeCount || s.isCollapsed || !s.toString().trim()) return null
  const a = s.anchorNode?.parentElement?.closest('[data-l]'), b = s.focusNode?.parentElement?.closest('[data-l]')
  return a && a === b && doc.contains(a) && !a.matches('.code') && !s.anchorNode.parentElement.closest('pre, code') ? a : null
}

export { save as saveFile }
async function save(text, msg) {
  const old = state.text
  const ok = await native('write', { text, base: old })
  if (ok === false) return ui.toast(t('Il file è cambiato su disco: riaprilo e riprova'))
  window.leggio.render({ ...state.last, text, fresh: false, find: null, anchor: null })   // instant; the file watcher confirms
  if (msg) ui.toast(msg, t('Annulla'), () => save(old, t('Annullato')))
}

// Rendered text → source: same characters, with markup allowed in between and typographic quotes matched loosely.
const MARKUP = '(?:\\*\\*|__|==|~~|<\\/?u(?: [^>]*)?>|<mark[^>]*>|<\\/mark>|<span[^>]*>|<\\/span>|[*_`])*'
const LOOSE = { '’': "['’‘]", '‘': "['’‘]", '“': '["“”]', '”': '["“”]', '…': '(?:…|\\.\\.\\.)', '–': '(?:–|--)', '—': '(?:—|---)' }
function sourceRegex(txt) {
  return new RegExp([...txt.replace(/\s+/g, ' ')].map(c => c === ' ' ? '\\s+' : LOOSE[c] || c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(MARKUP), 'g')
}

const WORD = /[\p{L}\p{N}]/u
// The selection as "the k-th occurrence of txt inside block blk", grown to whole words.
function selInfo(s) {
  const blk = selBlock(s); if (!blk) return null
  const pre = document.createRange(); pre.selectNodeContents(blk); pre.setEnd(s.getRangeAt(0).startContainer, s.getRangeAt(0).startOffset)
  const full = blk.textContent, raw = s.toString()
  let at = pre.toString().length + (raw.length - raw.trimStart().length), end = at + raw.trim().length
  while (at > 0 && WORD.test(full[at - 1])) at--
  while (end < full.length && WORD.test(full[end])) end++
  const txt = full.slice(at, end)
  let k = 0; for (let i = full.indexOf(txt); i !== -1 && i < at; i = full.indexOf(txt, i + 1)) k++
  return { blk, txt, k, start: blk.dataset.l.split('-')[0] }
}

// Wrappers written into the file. "re" finds an opening tag already there.
// Each kind of mark as written in the file. "tok" finds its tags; a pair of the same token toggles (== and **).
const KINDS = {
  '==': { tok: /==|<mark[^>]*>|<\/mark>/g, open: v => v ? `<mark style="--m:${v}">` : '==', close: v => v ? '</mark>' : '==' },
  '**': { tok: /\*\*/g, open: () => '**', close: () => '**' },
  u: { tok: /<u(?: [^>]*)?>|<\/u>/g, open: v => v ? `<u style="text-decoration-color:${v}">` : '<u>', close: () => '</u>' },
  color: { tok: /<span style="color:[^"]*">|<\/span>/g, open: v => `<span style="color:${v}">`, close: () => '</span>' },
}
// Pairs of tags of one kind in the block: [start of opener, end of closer].
function pairs(src, K) {
  const out = [], stack = []
  for (const t of src.matchAll(K.tok)) {
    const top = stack[stack.length - 1], closing = t[0].startsWith('</') || (t[0] === '==' || t[0] === '**') && top?.[0] === t[0]
    if (closing && top) { stack.pop(); out.push([top.index, t.index + t[0].length]) } else if (!closing) stack.push(t)
  }
  return out
}
// mode "add" (also used to change a colour) or "remove". The passage first grows over any mark of the same kind it
// overlaps, then those marks are dropped and, for "add", one clean mark wraps the whole: never nested, never interleaved.
async function markSelection(kind, mode, value) {
  let info = selInfo(getSelection())
  if (!info && last) { reselect(last); info = selInfo(getSelection()) }
  if (!info) return
  const { blk, txt, k } = info, K = KINDS[kind]
  const [a, b] = range(blk), L = lines(), src = L.slice(a, b).join('\n')
  const hits = [...src.matchAll(sourceRegex(txt))], m = hits[Math.min(k, hits.length - 1)]
  if (!m) return ui.toast(t('Questo pezzo non si riesce a trovare nel file'))
  let i = m.index, j = i + m[0].length, grew = true
  const ps = pairs(src, K)
  // Animation: remember the colour it had (so the new one slides from it); a removed mark fades out before the redraw.
  const rng = getSelection().rangeCount ? getSelection().getRangeAt(0) : null
  const touched = rng ? [...blk.querySelectorAll(SEL[kind])].filter(el => rng.intersectsNode(el)) : []
  touched.forEach(el => el.classList.remove('just', 'shift'))   // an animation still running would report its start colour
  const from = touched[0] && PROP[kind] ? getComputedStyle(touched[0])[PROP[kind]] : ''
  const done = () => { reselect(info); if (mode !== 'remove') flash(kind, from) }
  if (mode === 'remove' && touched.length) { touched.forEach(el => el.classList.add('leaving')); await new Promise(r => setTimeout(r, 140)) }
  if (mode === 'recolor') {
    // Only the marks the passage touches change colour; their extent stays as it is.
    let out = src
    for (const [o, c] of ps.filter(([o, c]) => o < j && c > i).reverse()) {
      const t = [...out.slice(o, c).matchAll(K.tok)], f = t[0][0].length, l = t[t.length - 1][0].length
      out = out.slice(0, o) + K.open(value) + out.slice(o + f, c - l) + K.close(value) + out.slice(c)
    }
    L.splice(a, b - a, ...out.split('\n'))
    quietUntil = Date.now() + 600
    return save(L.join('\n')).then(done)
  }
  while (grew) { grew = false; for (const [o, c] of ps) if (o < j && c > i && (o < i || c > j)) { i = Math.min(i, o); j = Math.max(j, c); grew = true } }
  const inner = src.slice(i, j).replace(K.tok, '')
  const out = src.slice(0, i) + (mode === 'remove' ? inner : K.open(value) + inner + K.close(value)) + src.slice(j)
  L.splice(a, b - a, ...out.split('\n'))
  quietUntil = Date.now() + 600
  save(L.join('\n')).then(done)
}
const SEL = { '==': 'mark', '**': 'strong', u: 'u', color: 'span[style*="color"]' }
const PROP = { '==': 'backgroundColor', u: 'textDecorationColor', color: 'color' }
function flash(kind, from) {
  const s = getSelection(), blk = s.rangeCount && selBlock(s); if (!blk) return
  const r = s.getRangeAt(0)
  for (const el of blk.querySelectorAll(SEL[kind])) if (r.intersectsNode(el)) {
    if (from) el.style.setProperty('--from', from)
    el.classList.add(from ? 'shift' : 'just')
    el.addEventListener('animationend', () => el.classList.remove('shift', 'just'), { once: true })
  }
}
// After the page is redrawn, select the same passage again so the toolbar stays on it.
function reselect({ start, txt, k }) {
  const blk = doc.querySelector(`[data-l^="${start}-"]`); if (!blk) return
  const full = blk.textContent
  let at = -1; for (let n = 0; n <= k; n++) { const x = full.indexOf(txt, at + 1); if (x < 0) break; at = x }
  if (at < 0) return
  const w = document.createTreeWalker(blk, NodeFilter.SHOW_TEXT), r = document.createRange()
  let pos = 0, node, set = 0
  while ((node = w.nextNode())) {
    const n = node.length
    if (!set && at < pos + n) { r.setStart(node, at - pos); set = 1 }
    if (set && at + txt.length <= pos + n) { r.setEnd(node, at + txt.length - pos); break }
    pos += n
  }
  const s = getSelection(); s.removeAllRanges(); s.addRange(r)
  quietUntil = Date.now() + 300
  showTool(true)
}
