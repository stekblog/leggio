// Writing mode: the whole file in CodeMirror 6 with live preview, like Obsidian. Markdown signs show only on the
// line the cursor is on; the rest looks like the reading page. Saves by itself; Esc (or ⌘E) goes back to reading.
// Nothing here runs at module load: main.js and ui.js import each other (see CLAUDE.md).
import { EditorState, EditorSelection, StateField } from '@codemirror/state'
import { EditorView, Decoration, ViewPlugin, WidgetType, keymap } from '@codemirror/view'
import { history, historyKeymap, defaultKeymap } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { syntaxTree, ensureSyntaxTree } from '@codemirror/language'
import { state, native, scroller, md } from './main.js'
import { ui } from './ui.js'
import { t } from './i18n.js'

let view = null, host = null, saveT = 0, conflict = false
export const isWriting = () => !!view

// ---------- widgets ----------
class Bullet extends WidgetType {
  constructor(deep) { super(); this.deep = deep }
  eq(o) { return o.deep === this.deep }
  toDOM() { const s = document.createElement('span'); s.className = 'cm-bullet'; s.textContent = this.deep ? '·' : '—'; return s }
}
class Check extends WidgetType {
  constructor(on, pos) { super(); this.on = on; this.pos = pos }
  eq(o) { return o.on === this.on && o.pos === this.pos }
  toDOM(v) {
    const i = document.createElement('input'); i.type = 'checkbox'; i.className = 'cm-check'; i.checked = this.on
    i.addEventListener('mousedown', e => { e.preventDefault(); v.dispatch({ changes: { from: this.pos + 1, to: this.pos + 2, insert: this.on ? ' ' : 'x' } }) })
    return i
  }
  ignoreEvent() { return true }
}
class Img extends WidgetType {
  constructor(src, alt) { super(); this.src = src; this.alt = alt }
  eq(o) { return o.src === this.src }
  toDOM() { const i = document.createElement('img'); i.className = 'cm-img'; i.src = this.src; i.alt = this.alt; return i }
}
// A finished table, shown until the cursor goes into it (a click on it puts the cursor there).
class Table extends WidgetType {
  constructor(src, pos) { super(); this.src = src; this.pos = pos }
  eq(o) { return o.src === this.src && o.pos === this.pos }
  toDOM(v) {
    const d = document.createElement('div'); d.className = 'cm-w'
    d.innerHTML = `<div class="table"><div class="tbl-scroll">${md.render(this.src)}</div></div>`
    d.addEventListener('mousedown', e => { e.preventDefault(); v.dispatch({ selection: { anchor: this.pos } }); v.focus() })
    return d
  }
  ignoreEvent() { return true }
}

// ---------- live preview ----------
// Signs written by the selection toolbar (and ==highlight==): styled always, their tags hidden off the cursor line.
const SIGNS = [
  { re: /==([^=\n]+?)==/g, close: '==', cls: 'cm-hl' },
  { re: /<mark style="--m:([^"]*)">(.*?)<\/mark>/g, close: '</mark>', cls: 'cm-hl', style: m => `--m:${m[1]}` },
  { re: /<u(?: style="text-decoration-color:([^"]*)")?>(.*?)<\/u>/g, close: '</u>', cls: 'cm-u', style: m => m[1] ? `text-decoration-color:${m[1]}` : '' },
  { re: /<span style="color:([^"]*)">(.*?)<\/span>/g, close: '</span>', cls: 'cm-col', style: m => `color:${m[1]}` },
]

function inline(v) {
  const s = v.state, d = s.doc, out = []
  const act = new Set()
  for (const r of s.selection.ranges) for (let l = d.lineAt(r.from).number; l <= d.lineAt(r.to).number; l++) act.add(l)
  const on = p => act.has(d.lineAt(p).number)
  const hide = (a, b) => { if (b > a) out.push(Decoration.replace({}).range(a, b)) }
  const mark = (cls, a, b, style) => { if (b > a) out.push(Decoration.mark({ class: cls, attributes: style ? { style } : undefined }).range(a, b)) }
  const lines = (cls, a, b) => { for (let p = a; p <= b;) { const ln = d.lineAt(p); out.push(Decoration.line({ class: cls }).range(ln.from)); p = ln.to + 1 } }
  for (const { from, to } of v.visibleRanges) {
    syntaxTree(s).iterate({ from, to, enter: n => {
      const name = n.name, node = n.node, parent = node.parent?.name || ''
      if (name === 'Table') return false   // drawn whole by the block field below
      if (/^ATXHeading\d$/.test(name)) lines('cm-h' + name.slice(-1), n.from, n.from)
      else if (name === 'HeaderMark' && parent.startsWith('ATXHeading')) { if (!on(n.from)) hide(n.from, Math.min(n.to + 1, d.lineAt(n.from).to)) }
      else if (name === 'Emphasis') mark('cm-em', n.from, n.to)
      else if (name === 'StrongEmphasis') mark('cm-strong', n.from, n.to)
      else if (name === 'Strikethrough') mark('cm-strike', n.from, n.to)
      else if (name === 'InlineCode') mark('cm-icode', n.from, n.to)
      else if (name === 'EmphasisMark' || name === 'StrikethroughMark' || (name === 'CodeMark' && parent === 'InlineCode')) { if (!on(n.from)) hide(n.from, n.to) }
      else if (name === 'Link') {
        mark('cm-link', n.from, n.to)
        if (!on(n.from)) for (let c = node.firstChild; c; c = c.nextSibling) if (c.name === 'LinkMark' || c.name === 'URL' || c.name === 'LinkTitle') hide(c.from, c.to)
        return false
      }
      else if (name === 'Image') {
        if (on(n.from)) return false
        const src = node.getChild('URL'), txt = d.sliceString(n.from, n.to).match(/^!\[([^\]]*)\]/)
        if (src) out.push(Decoration.replace({ widget: new Img(d.sliceString(src.from, src.to), txt?.[1] || '') }).range(n.from, n.to))
        return false
      }
      else if (name === 'Blockquote') lines('cm-quote', n.from, n.to)
      else if (name === 'QuoteMark') { if (!on(n.from)) hide(n.from, Math.min(n.to + (d.sliceString(n.to, n.to + 1) === ' ' ? 1 : 0), d.lineAt(n.from).to)) }
      else if (name === 'FencedCode') { lines('cm-code', n.from, n.to); return false }
      else if (name === 'HorizontalRule') { lines('cm-hr', n.from, n.from); if (!on(n.from)) mark('cm-hrtext', n.from, n.to) }
      else if (name === 'ListMark') {
        const item = node.parent, list = item?.parent, task = item?.getChild('Task')
        let depth = 0; for (let p = list?.parent; p; p = p.parent) if (p.name === 'BulletList' || p.name === 'OrderedList') depth++
        if (on(n.from)) mark('cm-lmark', n.from, n.to)
        else if (task) hide(n.from, task.from)
        else if (list?.name === 'BulletList') out.push(Decoration.replace({ widget: new Bullet(depth > 0) }).range(n.from, n.to))
        else mark('cm-olnum', n.from, n.to)
      }
      else if (name === 'TaskMarker') {
        const done = /x/i.test(d.sliceString(n.from, n.to))
        if (!on(n.from)) out.push(Decoration.replace({ widget: new Check(done, n.from) }).range(n.from, n.to))
        if (done) mark('cm-done', n.to, d.lineAt(n.from).to)
      }
    } })
    for (let l = d.lineAt(from).number; l <= d.lineAt(to).number; l++) {
      const ln = d.line(l), off = on(ln.from)
      const ws = ln.text.match(/^ +(?=(?:[-*+]|\d+[.)]) )/)   // nested list items: the indent spaces drawn wider, as in reading
      if (ws) mark('cm-ind', ln.from, ln.from + ws[0].length)
      for (const S of SIGNS) for (const m of ln.text.matchAll(S.re)) {
        const inner = m[m.length - 1], a = ln.from + m.index, z = a + m[0].length, o = m[0].length - inner.length - S.close.length
        mark(S.cls, a + o, z - S.close.length, S.style?.(m))
        if (!off) { hide(a, a + o); hide(z - S.close.length, z) }
      }
    }
  }
  return Decoration.set(out, true)
}
const live = ViewPlugin.fromClass(class {
  constructor(v) { this.decorations = inline(v) }
  update(u) { if (u.docChanged || u.selectionSet || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = inline(u.view) }
}, { decorations: p => p.decorations })

// Tables span lines, and CodeMirror wants multi-line replacements from a state field, not a view plugin.
function tables(s) {
  const out = [], sel = s.selection.main
  ensureSyntaxTree(s, s.doc.length, 300)?.iterate({ enter: n => {
    if (n.name !== 'Table') return
    if (sel.from <= n.to && sel.to >= n.from) return false
    const from = s.doc.lineAt(n.from).from, to = s.doc.lineAt(n.to).to
    out.push(Decoration.replace({ widget: new Table(s.doc.sliceString(from, to), from), block: true }).range(from, to))
    return false
  } })
  return Decoration.set(out)
}
const tableField = StateField.define({
  create: tables,
  update: (v, tr) => tr.docChanged || tr.selection ? tables(tr.state) : v,
  provide: f => EditorView.decorations.from(f),
})

// ---------- commands ----------
const wrap = (o, c) => v => {
  v.dispatch(v.state.changeByRange(r => ({ changes: [{ from: r.from, insert: o }, { from: r.to, insert: c }], range: EditorSelection.range(r.from + o.length, r.to + o.length) })))
  return true
}
const bold = wrap('**', '**')
const ITEM = /^( *)([-*+]|\d+[.)])( +\[[ xX]\])? +/
// Tab: the lines go under the item above, aligned with its text (2 spaces under "- ", 3 under "1. "); Shift-Tab: back one level.
const shift = out => v => {
  const d = v.state.doc, r = v.state.selection.main, first = d.lineAt(r.from), last = d.lineAt(r.to)
  const ind0 = first.text.match(/^ */)[0].length
  let prev = ''
  for (let l = first.number - 1; l >= 1 && !prev; l--) if (d.line(l).text.trim()) prev = d.line(l).text
  let target
  if (out) {
    target = 0
    for (let l = first.number - 1; l >= 1; l--) { const t = d.line(l).text, i = t.match(/^ */)[0].length; if (t.trim() && i < ind0) { target = i; break } }
  } else {
    const m = prev.match(ITEM)
    target = m ? m[1].length + m[2].length + 1 : ind0 + 2
    if (target <= ind0) target = ind0 + 2
  }
  const delta = target - ind0
  if (!delta) return true
  const changes = []
  for (let l = first.number; l <= last.number; l++) {
    const ln = d.line(l)
    if (delta > 0) changes.push({ from: ln.from, insert: ' '.repeat(delta) })
    else changes.push({ from: ln.from, to: ln.from + Math.min(-delta, ln.text.match(/^ */)[0].length) })
  }
  const num = delta > 0 && first.text.match(/^( *)(\d+)[.)]/)   // a nested numbered list starts again from 1
  if (num && num[2] !== '1') changes.push({ from: first.from + num[1].length, to: first.from + num[1].length + num[2].length, insert: '1' })
  v.dispatch({ changes, scrollIntoView: true })
  return true
}

// ---------- open, save, close ----------
function save() {
  clearTimeout(saveT)
  if (!view || conflict) return Promise.resolve()
  const text = view.state.doc.toString()
  if (text === state.text) return Promise.resolve()
  return native('write', { text, base: state.text }).then(ok => {
    if (ok === false) { conflict = true; return ui.toast(t('Il file è cambiato fuori da Leggio: smetto di salvare per non perdere niente')) }
    state.text = text
  })
}

// line: 0-based line of the file to start at. add: open a new empty line after that block.
export function openWriting({ line, add } = {}) {
  if (view) return
  const bs = [...document.querySelectorAll('#doc [data-l]')]
  const b = line == null ? bs.find(x => x.getBoundingClientRect().bottom > 100) : null
  const off = b ? b.getBoundingClientRect().top : 160
  if (line == null) line = b ? +b.dataset.l.split('-')[0] + state.fmLines : 0
  conflict = false
  host = document.createElement('div'); host.id = 'editor'
  document.getElementById('doc').before(host)
  document.documentElement.classList.add('writing')
  view = new EditorView({
    parent: host,
    state: EditorState.create({
      doc: state.text,
      extensions: [
        keymap.of([
          { key: 'Escape', run: () => { closeWriting(); return true } },
          { key: 'Mod-e', run: () => { closeWriting(); return true } },
          { key: 'Mod-b', run: bold }, { key: 'Mod-i', run: wrap('*', '*') }, { key: 'Mod-u', run: wrap('<u>', '</u>') },
          { key: 'Tab', run: shift(false) }, { key: 'Shift-Tab', run: shift(true) },
        ]),
        history(), keymap.of([...historyKeymap, ...defaultKeymap]),
        markdown({ base: markdownLanguage }),   // GFM: tables, task lists, strikethrough; Enter continues lists
        EditorView.lineWrapping, live, tableField,
        EditorView.contentAttributes.of({ spellcheck: 'true', autocorrect: 'off' }),
        EditorView.updateListener.of(u => { if (u.docChanged) { clearTimeout(saveT); saveT = setTimeout(save, 500) } }),
      ],
    }),
  })
  const d = view.state.doc, ln = d.line(Math.min(line + 1, d.lines))
  let pos = ln.from
  if (add) {
    let end = ln.number; while (end < d.lines && d.line(end + 1).text.trim()) end++
    pos = d.line(end).to
    view.dispatch({ changes: { from: pos, insert: '\n\n' } }); pos += 2
  }
  view.dispatch({ selection: { anchor: pos } })
  view.focus()
  // Keep the passage where it was on screen.
  requestAnimationFrame(() => { if (view) scroller.scrollTop += host.getBoundingClientRect().top + view.lineBlockAt(pos).top - off })
}

export async function closeWriting() {
  if (!view) return
  await save()
  const head = view.state.selection.main.head, at = view.coordsAtPos(head)?.top ?? 200
  const line = view.state.doc.lineAt(head).number - 1 - state.fmLines
  view.destroy(); host.remove(); view = host = null
  document.documentElement.classList.remove('writing')
  window.leggio.render({ ...state.last, text: state.text, fresh: false, force: true, find: null, anchor: null })
  const b = [...document.querySelectorAll('#doc [data-l]')].filter(x => +x.dataset.l.split('-')[0] <= line).pop()
  if (b) scroller.scrollTop += b.getBoundingClientRect().top - at
  scroller.focus({ preventScroll: true })
}

export const toggleWriting = () => view ? closeWriting() : openWriting()

// The file watcher, while writing: our own save echoing back is ignored; a change made elsewhere is taken in
// if nothing is waiting to be saved, otherwise saving stops so neither version is lost.
export function writingSync(text) {
  if (!view) return false
  const mine = view.state.doc.toString()
  if (text === mine) { state.text = text; return true }
  if (mine === state.text) {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
    state.text = text
    ui.toast(t('Il file è cambiato fuori da Leggio: aggiornato'))
  } else { conflict = true; ui.toast(t('Il file è cambiato fuori da Leggio: smetto di salvare per non perdere niente')) }
  return true
}

// Menu shortcuts that mean something else while writing (⌘B is the sidebar in reading, bold in writing).
export function writingCmd(name) {
  if (!view) return false
  if (name === 'sidebar') { bold(view); return true }
  return false
}
