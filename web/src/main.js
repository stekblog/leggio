import MarkdownIt from 'markdown-it'
import footnote from 'markdown-it-footnote'
import tasks from 'markdown-it-task-lists'
import mark from 'markdown-it-mark'
import alerts from 'markdown-it-github-alerts'
import anchor from 'markdown-it-anchor'
import katexPlugin from '@vscode/markdown-it-katex'
import hljs from 'highlight.js/lib/common'
import matlab from 'highlight.js/lib/languages/matlab'
import 'katex/dist/katex.min.css'
import './style.css'
import { detectContext, applyLook, startFluid, fluid, isDark, onSchemeChange, CONTEXT_NAMES, BACKDROPS, THEMES, fieldColors, ACCENTS } from './themes.js'
export { BACKDROPS, THEMES, fieldColors, ACCENTS }
import { initUI, ui } from './ui.js'
import { writingSync } from './editor.js'
import { createElement, Folder, FileText, AppWindow } from 'lucide'
import { t } from './i18n.js'

hljs.registerLanguage('matlab', matlab)
hljs.registerAliases(['octave'], { languageName: 'matlab' })

export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
export const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-')

export const md = new MarkdownIt({ html: true, linkify: true, typographer: true })
  .use(footnote)
  .use(mark)
  .use(tasks, { label: true })
  .use(alerts, { titles: { note: t('Nota'), tip: t('Suggerimento'), important: t('Importante'), warning: t('Attenzione'), caution: t('Pericolo') } })
  .use(anchor, { slugify: slug })
  .use(katexPlugin.default || katexPlugin, { throwOnError: false })

// Top-level blocks remember their source lines (data-l="start-end"), so a block can be edited or a passage marked in the file itself.
md.core.ruler.push('src_lines', st => { for (const t of st.tokens) if (t.map && t.level === 0 && t.nesting === 1) t.attrSet('data-l', t.map.join('-')) })

md.renderer.rules.footnote_caption = (tokens, i) => String(tokens[i].meta.id + 1) + (tokens[i].meta.subId > 0 ? ':' + tokens[i].meta.subId : '')
md.renderer.rules.fence = (tokens, i) => {
  const tk = tokens[i], info = tk.info.trim().split(/\s+/), lang = (info[0] || '').toLowerCase()
  if (lang === 'mermaid') return `<div class="mermaid-src" data-src="${esc(tk.content)}"></div>`
  const src = tk.content.replace(/\n$/, '')
  let body
  try { body = lang && hljs.getLanguage(lang) ? hljs.highlight(src, { language: lang }).value : esc(src) }
  catch { body = esc(src) }
  const lines = splitLines(body)
  const file = info.slice(1).join(' ').replace(/^title=/, '').replace(/^["']|["']$/g, '')
  return `<div class="code${lines.length > 4 ? ' numbered' : ''}"${tk.map && tk.level === 0 ? ` data-l="${tk.map.join('-')}"` : ''}><div class="code-hd"><span class="lang">${esc(lang || t('testo'))}</span>${file ? `<span class="file">${esc(file)}</span>` : ''}<button class="wrap" type="button">${t('A capo')}</button><button class="copy" type="button">${t('Copia')}</button></div><pre><code>${lines.map(l => `<span class="ln">${l}</span>`).join('')}</code></pre></div>`
}

// One <span class="ln"> per line; highlight spans that cross a newline are closed and reopened.
function splitLines(html) {
  const out = [], stack = []
  let cur = ''
  for (const [t] of html.matchAll(/<span[^>]*>|<\/span>|[^<]+|</g)) {
    if (t.startsWith('<span')) { stack.push(t); cur += t }
    else if (t === '</span>') { stack.pop(); cur += t }
    else {
      const parts = t.split('\n'); cur += parts[0]
      for (const p of parts.slice(1)) { out.push(cur + '</span>'.repeat(stack.length)); cur = stack.join('') + p }
    }
  }
  out.push(cur)
  return out
}

// Bridge to the app: Tauri (Mac, Windows, Linux) or the old Swift app. Outside an app (tests in a browser) every call resolves to null.
// The reading panel is the scroller; the window itself never scrolls.
export const scroller = document.getElementById('panel')
export const native = (cmd, args = {}) => window.__TAURI_INTERNALS__
  ? window.__TAURI_INTERNALS__.invoke('bridge', { cmd, args }).catch(() => null)
  : window.webkit?.messageHandlers?.leggio
    ? window.webkit.messageHandlers.leggio.postMessage({ cmd, ...args }).catch(() => null)
    : Promise.resolve(null)

export const state = { prefs: {}, path: '', name: '', text: '', context: 'appunti', words: 0, first: true }
export const pref = (k, d) => state.prefs[k] ?? d
export function setPref(k, v) { state.prefs[k] = v; native('setPref', { key: k, value: v }) }

const $ = s => document.querySelector(s)
const doc = $('#doc')

export function refreshLook() {
  applyLook(state.context, pref('theme', 'grafite'), pref('backdrop', 'grafite'), pref('accent', ''))
  fluid.on = pref('motion', true); document.documentElement.classList.toggle('still', !fluid.on); fluid.drawn = false
  document.documentElement.style.setProperty('--measure', pref('wide', true) ? '820px' : '680px')
  for (const t of ['righe', 'rivista']) document.documentElement.classList.toggle('tb-' + t, pref('tables', 'scheda') === t)
  ui.themeChanged()
  clearTimeout(refreshLook.t)
  refreshLook.t = setTimeout(renderMermaid, 200)
}
// The Mac's light/dark choice (or the one forced from the menu) drives the page.
export function setTheme(k) {
  setPref('theme', k)
  const m = THEMES[k]?.light ? 'light' : 'dark'
  setPref('mode', m)
  native('mode', { mode: m }).then(() => setTimeout(refreshLook, 60))
}
onSchemeChange(refreshLook)

// Called by the app on open, on every save, and when following a link.
window.leggio = {
  render(a) {
    if (!a.force && writingSync(a.text)) return   // while writing, the editor owns the text
    const fresh = a.fresh || state.first
    if (!fresh && !a.force && a.text === state.text && (a.path || '') === state.path) return   // the file watcher echoing our own save: nothing to redraw
    const keepY = scroller.scrollTop
    Object.assign(state, { prefs: a.prefs || state.prefs, path: a.path || '', name: a.name || '', text: a.text, last: a })
    const b = document.querySelector('base') || document.head.appendChild(document.createElement('base'))
    b.href = a.base

    let fm = null
    state.fmLines = 0
    const text = a.text.replace(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/, (m, y) => { fm = y; state.fmLines = m.split('\n').length - 1; return '' })
    const fmTitle = fm && (fm.match(/^title:\s*["']?(.+?)["']?\s*$/m) || [])[1]
    state.words = text.split(/\s+/).filter(Boolean).length
    state.context = detectContext(text, state.path)

    doc.innerHTML = md.render(text)
    hero(fmTitle, a.modified)
    polish()
    pickCover()
    refreshLook()
    ui.rendered({ fresh, canBack: a.canBack, canForward: a.canForward })

    const html = document.documentElement
    if (fresh) {
      html.classList.remove('go', 'settled'); void html.offsetWidth; html.classList.add('go')
      clearTimeout(window.leggio.t)
      window.leggio.t = setTimeout(() => html.classList.add('settled'), 1700)
      if (a.find) setTimeout(() => window.leggioFind(a.find), 400)
      else if (a.anchor) setTimeout(() => document.getElementById(a.anchor)?.scrollIntoView({ block: 'start' }), 60)
      else if (a.savedY > 400) {
        scroller.scrollTo(0, a.savedY)
        ui.toast(t('Ripreso da dove eri'), t("Torna all'inizio"), () => scroller.scrollTo({ top: 0, behavior: 'smooth' }))
      } else scroller.scrollTo(0, 0)
    } else { html.classList.add('settled'); scroller.scrollTo(0, keepY) }
    state.first = false
  },
  cmd: name => ui.cmd(name),
  find: () => ui.cmd('find'),
  findNext: back => ui.findNext(back),
}

function hero(fmTitle, modified) {
  const first = doc.firstElementChild
  const h1 = first?.tagName === 'H1' ? first : null
  $('#title').innerHTML = h1 ? h1.innerHTML : esc(fmTitle || state.name.replace(/\.(md|markdown|mdown|mkd|mkdn)$/i, ''))
  h1?.remove()
  // A short plain opening paragraph becomes the subtitle, as on Raycast or Apple Newsroom.
  const p = doc.firstElementChild
  const lead = p?.tagName === 'P' && p.textContent.length < 420 && !p.querySelector('img, code, kbd, sup, .katex') ? p : null
  $('#lead').innerHTML = lead ? lead.innerHTML : ''
  lead?.remove()

  const dirs = decodeURIComponent(state.path.replace(/^file:\/\//, '')).split('/').slice(-3, -1)
  $('#crumb').innerHTML = dirs.map(d => `<span>${esc(d)}</span><i>›</i>`).join('') + `<b>${esc(state.name)}</b>`
  $('#meta').innerHTML = [
    `<span class="ctx"><i></i>${t(CONTEXT_NAMES[state.context])}</span>`,
    t('{n} min di lettura', { n: Math.max(1, Math.round(state.words / 220)) }),
    modified ? esc(modified) : '',
  ].filter(Boolean).map(x => `<span>${x}</span>`).join('')
}

// The document's first picture becomes the cover when it has a photo-like shape; otherwise the moving smoke stays.
function pickCover() {
  const cover = $('#cover-img'), html = document.documentElement
  const fig = doc.querySelector('figure')
  const img = fig?.querySelector('img')
  if (!img || img.src === cover.src) { if (!img) { html.classList.remove('has-photo'); cover.hidden = true } else fig.remove(); return }
  html.classList.remove('has-photo'); cover.hidden = true
  const probe = new Image()
  probe.onload = () => {
    const r = probe.naturalWidth / probe.naturalHeight
    if (r < 1.2 || r > 3.2 || probe.naturalWidth < 700) return
    cover.src = probe.src; cover.alt = img.alt; cover.hidden = false
    html.classList.add('has-photo'); fig.remove()
  }
  probe.src = img.src
}

function polish() {
  doc.querySelectorAll('ol[start]').forEach(o => { o.style.counterReset = `n ${o.start - 1}` })
  // Each h2 opens a section that can be folded.
  ;[...doc.querySelectorAll(':scope > h2')].forEach(h => {
    const sec = document.createElement('section'); sec.className = 'sec'
    h.before(sec)
    const body = document.createElement('div'); body.className = 'sec-body'
    let el = h.nextSibling
    sec.appendChild(h)
    while (el && !(el.nodeType === 1 && el.tagName === 'H2')) { const nx = el.nextSibling; body.appendChild(el); el = nx }
    sec.appendChild(body)
    h.insertAdjacentHTML('afterbegin', `<button class="fold" title="${t('Chiudi o apri la sezione')}" type="button"></button>`)
  })

  doc.querySelectorAll('table').forEach(tbl => {
    tbl.querySelectorAll('td code').forEach(c => {
      const p = c.textContent.trim()
      if (/^[~/]?[\w.\- ]+(\/[\w.\- ]*)+$|^[\w\-]+\.(pdf|app|md|png|jpe?g|zip|csv|xlsx?|docx?|kicad_\w+|step|stl)$/i.test(p)) c.replaceWith(pathChip(p))
      else c.innerHTML = c.innerHTML.replace(/([/_])/g, '$1<wbr>')
    })
    const wrap = document.createElement('div'); wrap.className = 'table'
    tbl.replaceWith(wrap); const sc = document.createElement('div'); sc.className = 'tbl-scroll'; sc.appendChild(tbl); wrap.appendChild(sc)
    wrap.insertAdjacentHTML('afterbegin', `<div class="tbl-tools"><button data-tbl="csv" type="button">${t('Copia CSV')}</button><button data-tbl="max" type="button">${t('Espandi')}</button></div>`)
    const rows = [...(tbl.tBodies[0]?.rows || [])], head = tbl.tHead?.rows[0]
    if (!rows.length || !head) return
    for (let c = 0; c < head.cells.length; c++) {
      head.cells[c].classList.add('sortable')
      const cells = rows.map(r => r.cells[c]).filter(Boolean)
      const vals = cells.map(td => td.textContent.trim()).filter(v => v && v !== '-' && v !== '—')
      if (c > 0 && vals.every(v => v.length <= 16)) cells.forEach(td => td.classList.add('short'))
      if (vals.length && vals.every(v => /^[~≈<>±+\-−]?\s?[€$£]?\s?\d[\d.,'\s]*\s?(%|[a-zA-Zµμ€$£Ω°/]{0,5})$/.test(v))) {
        head.cells[c].classList.add('num'); cells.forEach(td => td.classList.add('num'))
      }
    }
  })

  doc.querySelectorAll('p > img:only-child').forEach(img => {
    const p = img.parentElement
    if (p.textContent.trim()) return
    const fig = document.createElement('figure'); p.replaceWith(fig); fig.appendChild(img)
    const cap = img.title || (/\s/.test(img.alt) ? img.alt : '')
    if (cap) { const fc = document.createElement('figcaption'); fc.textContent = cap; fig.appendChild(fc) }
  })

  doc.querySelectorAll('a[href]').forEach(a => {
    const h = a.getAttribute('href')
    if (/^https?:/.test(h)) a.classList.add('ext')
    else if (/\.(md|markdown|mdown|mkd|mkdn)(#.*)?$/i.test(h)) a.classList.add('mdlink')
  })

  // The blocks the entrance, focus mode and read-aloud walk through.
  let i = 0
  doc.querySelectorAll(':scope > *:not(.sec), .sec > h2, .sec-body > *').forEach(el => {
    el.classList.add('blk'); el.style.setProperty('--i', Math.min(i++, 16))
  })
}

// A file path in a table becomes a small label: icon by kind, parent folder dimmed, name; click shows it in Finder.
const pretty = s => s.replace(/_/g, ' ').trim()
function pathChip(p) {
  const parts = p.replace(/\/$/, '').split('/').filter(Boolean), name = parts.pop() || p
  const kind = /\.app$/i.test(name) ? 'app' : /\.\w{2,10}$/.test(name) && !p.endsWith('/') ? 'file' : 'dir'
  const b = document.createElement('button'); b.type = 'button'; b.className = 'path is-' + kind; b.dataset.path = p; b.title = p
  b.append(createElement({ dir: Folder, file: FileText, app: AppWindow }[kind]))
  if (parts.length) b.insertAdjacentHTML('beforeend', `<span class="par">${esc(pretty(parts.at(-1)))}</span><span class="sep">›</span>`)
  b.insertAdjacentHTML('beforeend', `<span>${esc(pretty(kind === 'dir' ? name : name.replace(/\.\w+$/, '')))}</span>`)
  return b
}

// ---------- Mermaid: loaded only when a document has a diagram ----------
let mermaidReady
const MERMAID_URL = new URL('mermaid.min.js', document.currentScript?.src || location.href).href
export async function renderMermaid() {
  const els = [...doc.querySelectorAll('.mermaid-src, .mermaid:not(.err)')]
  if (!els.length) return
  mermaidReady ||= new Promise((ok, ko) => {
    const s = document.createElement('script'); s.src = MERMAID_URL; s.onload = ok; s.onerror = ko; document.head.appendChild(s)
  })
  try { await mermaidReady } catch { return }
  const cs = getComputedStyle(document.documentElement), v = k => cs.getPropertyValue(k).trim()
  window.mermaid.initialize({
    startOnLoad: false, theme: 'base', securityLevel: 'strict',
    themeVariables: {
      darkMode: isDark(), background: v('--bg'), primaryColor: v('--surface'), primaryTextColor: v('--text'),
      primaryBorderColor: v('--line-strong'), lineColor: v('--muted'), secondaryColor: v('--surface'), tertiaryColor: v('--surface'),
      edgeLabelBackground: v('--surface'), fontFamily: '-apple-system, SF Pro Text, system-ui, sans-serif', fontSize: '15px',
    },
    flowchart: { curve: 'basis', padding: 14 },
  })
  for (const [i, el] of els.entries()) {
    const src = el.dataset.src
    const keep = el.classList.contains('blk') ? ' blk' : ''
    try {
      el.innerHTML = (await window.mermaid.render('m' + Date.now() + i, src)).svg
      el.className = 'mermaid' + keep; el.title = t('Clic per ingrandire')
    } catch (e) {
      el.className = 'mermaid err' + keep
      el.innerHTML = `<pre>${esc(src)}</pre><div class="err-msg">${esc(t('Diagramma non valido: {e}', { e: String(e.message || e).split('\n')[0] }))}</div>`
    }
  }
}

startFluid($('#bg'), scroller)
initUI()
