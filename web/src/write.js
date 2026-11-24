// Writing without leaving the reader: mark a passage (highlight, underline, bold, colour) and add or edit one block.
// Every change goes into the .md file itself; blocks know their source lines through data-l (see main.js).
import { Highlighter, Underline, Bold, Plus, Pencil } from 'lucide'
import { state, native, scroller } from './main.js'
import { ui, icon } from './ui.js'

const $ = s => document.querySelector(s)
const doc = $('#doc')
const COLORS = ['#f0806a', '#e5b454', '#a3d65c', '#4cc9b0', '#7b93ff', '#c792ea']
let editing = null

export function initWrite() {
  document.body.insertAdjacentHTML('beforeend', `
    <div id="seltool">
      <button data-w="==" title="Evidenzia">${icon(Highlighter, 16)}</button>
      <button data-w="u" title="Sottolinea">${icon(Underline, 16)}</button>
      <button data-w="**" title="Grassetto">${icon(Bold, 16)}</button>
      <span class="sep"></span>${COLORS.map(c => `<button class="dot" data-c="${c}" style="--c:${c}" title="Colora"></button>`).join('')}
    </div>
    <div id="gutter"><button data-g="add" title="Aggiungi sotto">${icon(Plus, 15)}</button><button data-g="edit" title="Modifica questo pezzo">${icon(Pencil, 14)}</button></div>`)
  const tool = $('#seltool'), gut = $('#gutter')

  // Selection toolbar: appears over a selection that sits inside one block (code excluded).
  const hideTool = () => tool.classList.remove('on')
  document.addEventListener('mouseup', e => setTimeout(() => {
    if (e.target.closest?.('#seltool')) return
    const s = getSelection(), blk = selBlock(s)
    if (!blk) return hideTool()
    const r = s.getRangeAt(0).getBoundingClientRect()
    tool.style.left = Math.max(12, Math.min(innerWidth - 12, r.left + r.width / 2)) + 'px'
    tool.style.top = r.top - 10 + 'px'
    tool.classList.add('on'); gut.classList.remove('on')
  }))
  scroller.addEventListener('scroll', hideTool, { passive: true })
  document.addEventListener('selectionchange', () => { if (getSelection().isCollapsed) hideTool() })
  tool.addEventListener('mousedown', e => e.preventDefault())   // keep the selection while clicking
  tool.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return
    markSelection(b.dataset.w || { color: b.dataset.c }); hideTool()
  })

  // Gutter: + and pencil beside the block under the pointer.
  let cur = null
  doc.addEventListener('mousemove', e => {
    if (editing || tool.classList.contains('on')) return
    const b = e.target.closest('[data-l]')
    if (!b || b === cur) return
    cur = b
    const d = doc.getBoundingClientRect(), r = b.getBoundingClientRect()
    gut.style.top = r.top - d.top + doc.offsetTop + Math.min(r.height, 30) / 2 + 'px'
    gut.style.left = doc.offsetLeft - 46 + 'px'
    gut.classList.add('on')
  })
  doc.parentElement.addEventListener('mouseleave', () => { gut.classList.remove('on'); cur = null })
  doc.after(gut)   // inside the scrolling page, so it moves with the text
  gut.addEventListener('click', e => {
    const g = e.target.closest('[data-g]'); if (!g || !cur) return
    gut.classList.remove('on'); openEditor(cur, g.dataset.g === 'add')
  })
}

// ---------- source helpers ----------
const lines = () => state.text.split('\n')
const range = el => el.dataset.l.split('-').map(n => +n + state.fmLines)

function selBlock(s) {
  if (!s.rangeCount || s.isCollapsed || !s.toString().trim()) return null
  const a = s.anchorNode?.parentElement?.closest('[data-l]'), b = s.focusNode?.parentElement?.closest('[data-l]')
  return a && a === b && doc.contains(a) && !a.matches('.code') && !s.anchorNode.parentElement.closest('pre, code') ? a : null
}

async function save(text, msg) {
  const old = state.text
  const ok = await native('write', { text, base: old })
  if (ok === false) return ui.toast('Il file è cambiato su disco: riaprilo e riprova')
  window.leggio.render({ ...state.last, text, fresh: false, find: null, anchor: null })   // instant; the file watcher confirms
  ui.toast(msg, 'Annulla', () => save(old, 'Annullato'))
}

// Rendered text → source: same characters, with markup allowed in between and typographic quotes matched loosely.
const MARKUP = '(?:\\*\\*|__|==|~~|<\\/?u>|<\\/?mark>|<span[^>]*>|<\\/span>|[*_`])*'
const LOOSE = { '’': "['’‘]", '‘': "['’‘]", '“': '["“”]', '”': '["“”]', '…': '(?:…|\\.\\.\\.)', '–': '(?:–|--)', '—': '(?:—|---)' }
function sourceRegex(txt) {
  return new RegExp([...txt.replace(/\s+/g, ' ')].map(c => c === ' ' ? '\\s+' : LOOSE[c] || c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(MARKUP), 'g')
}

function markSelection(kind) {
  const s = getSelection(), blk = selBlock(s); if (!blk) return
  const raw = s.toString(), txt = raw.trim(), lead = raw.length - raw.trimStart().length
  // Which occurrence of the text inside the block was selected.
  const pre = document.createRange(); pre.selectNodeContents(blk); pre.setEnd(s.getRangeAt(0).startContainer, s.getRangeAt(0).startOffset)
  const at = pre.toString().length + lead, full = blk.textContent
  let k = 0; for (let i = full.indexOf(txt); i !== -1 && i < at; i = full.indexOf(txt, i + 1)) k++
  const [a, b] = range(blk), L = lines(), src = L.slice(a, b).join('\n')
  const hits = [...src.matchAll(sourceRegex(txt))]
  const m = hits[Math.min(Math.max(k - 1, 0), hits.length - 1)]
  if (!m) return ui.toast('Questo pezzo non si riesce a trovare nel file')
  const i = m.index, j = i + m[0].length
  const [open, close] = typeof kind === 'object' ? [`<span style="color:${kind.color}">`, '</span>'] : kind === 'u' ? ['<u>', '</u>'] : [kind, kind]
  let out
  if (src.slice(i - open.length, i) === open && src.slice(j, j + close.length) === close) out = src.slice(0, i - open.length) + m[0] + src.slice(j + close.length)   // already there: remove it
  else {
    const span = src.slice(0, i).match(/<span style="color:[^"]*">$/)   // recolouring: swap the colour instead of nesting
    out = span && typeof kind === 'object' && src.slice(j, j + 7) === '</span>' ? src.slice(0, i - span[0].length) + open + m[0] + src.slice(j) : src.slice(0, i) + open + m[0] + close + src.slice(j)
  }
  L.splice(a, b - a, ...out.split('\n'))
  getSelection().removeAllRanges()
  save(L.join('\n'), 'Salvato nel file')
}

// ---------- block editor ----------
function openEditor(blk, add) {
  closeEditor()
  const [a, b] = range(blk), L = lines(), orig = L.slice(a, b)
  let tail = 0; while (!add && tail < orig.length && orig[orig.length - 1 - tail].trim() === '') tail++
  const ed = document.createElement('div'); ed.className = 'editor'
  ed.innerHTML = `<textarea spellcheck="true" placeholder="Scrivi qui. - per un elenco, Tab per rientrare, - [ ] per una cosa da fare"></textarea>
    <div class="ed-bar"><span>⌘↵ salva · esc annulla · Tab rientra</span><button data-x="no" type="button">Annulla</button><button data-x="ok" class="ok" type="button">${add ? 'Aggiungi' : 'Salva'}</button></div>`
  const ta = ed.querySelector('textarea')
  ta.value = add ? '' : orig.slice(0, orig.length - tail).join('\n')
  blk.after(ed); if (!add) blk.hidden = true
  editing = { ed, blk }
  const grow = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px' }
  ta.addEventListener('input', grow); grow(); ta.focus()
  const done = () => {
    const v = ta.value.replace(/\s+$/, '')
    const M = lines()
    if (add) { if (!v) return closeEditor(); M.splice(b, 0, '', ...v.split('\n')); if ((M[b + 1 + v.split('\n').length] ?? '').trim()) M.splice(b + 1 + v.split('\n').length, 0, '') }
    else M.splice(a, b - a, ...(v ? [...v.split('\n'), ...Array(tail).fill('')] : []))
    closeEditor(); save(M.join('\n'), add ? 'Aggiunto al file' : v ? 'Salvato nel file' : 'Tolto dal file')
  }
  ed.addEventListener('click', e => { const x = e.target.closest('[data-x]'); if (x) x.dataset.x === 'ok' ? done() : closeEditor() })
  ta.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.metaKey) { e.preventDefault(); return done() }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return closeEditor() }
    if (e.metaKey && /^[biu]$/.test(e.key)) { e.preventDefault(); wrap(ta, ...({ b: ['**', '**'], i: ['*', '*'], u: ['<u>', '</u>'] })[e.key]); return grow() }
    if (e.key === 'Tab') { e.preventDefault(); indent(ta, e.shiftKey); return grow() }
    if (e.key === 'Enter' && !e.shiftKey && continueList(ta)) { e.preventDefault(); grow() }
  })
}
function closeEditor() {
  if (!editing) return
  editing.ed.remove(); editing.blk.hidden = false; editing = null
}

const ITEM = /^(\s*)([-*+]|\d+[.)])(\s+\[[ xX]\])?\s+/
function wrap(ta, o, c) {
  const { selectionStart: s, selectionEnd: e, value: v } = ta
  ta.setRangeText(o + v.slice(s, e) + c, s, e, 'end')
  if (s === e) ta.selectionStart = ta.selectionEnd = s + o.length
}
// Tab: the lines move under the item above, aligned with its text; Shift-Tab: back one level. Works on several selected lines.
function indent(ta, out) {
  const v = ta.value, s = v.lastIndexOf('\n', ta.selectionStart - 1) + 1, eRaw = v.indexOf('\n', ta.selectionEnd), e = eRaw < 0 ? v.length : eRaw
  const above = v.slice(0, s).split('\n').slice(0, -1).reverse().filter(l => l.trim())
  const block = v.slice(s, e).split('\n'), ind0 = block[0].match(/^ */)[0].length
  let target
  if (out) target = (above.find(l => l.match(/^ */)[0].length < ind0) || '').match(/^ */)[0].length
  else {
    const m = above[0]?.match(ITEM)
    target = m ? m[1].length + m[2].length + 1 : ind0 + 2
    if (target <= ind0) target = ind0 + 2
  }
  const d = target - ind0
  const res = block.map((l, n) => {
    const x = d > 0 ? ' '.repeat(d) + l : l.slice(Math.min(-d, l.match(/^ */)[0].length))
    return n === 0 && d > 0 ? x.replace(/^( *)\d+([.)])/, '$11$2') : x   // a nested numbered list starts again from 1
  }).join('\n')
  const cur = ta.selectionStart
  ta.setRangeText(res, s, e, 'preserve')
  ta.selectionStart = ta.selectionEnd = Math.max(s, cur + d)
}
// Enter inside a list item opens the next item; Enter on an empty item ends the list, or goes up a level if nested.
function continueList(ta) {
  const v = ta.value, p = ta.selectionStart, s = v.lastIndexOf('\n', p - 1) + 1, line = v.slice(s, p)
  const m = line.match(ITEM); if (!m || ta.selectionEnd !== p) return false
  if (line.trim() === m[0].trim()) { m[1].length ? indent(ta, true) : ta.setRangeText('', s, p, 'end'); return true }
  const num = m[2].match(/^(\d+)([.)])$/)
  ta.setRangeText('\n' + m[1] + (num ? +num[1] + 1 + num[2] : m[2]) + (m[3] ? ' [ ]' : '') + ' ', p, p, 'end')
  return true
}
