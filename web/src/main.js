import MarkdownIt from 'markdown-it'
import footnote from 'markdown-it-footnote'
import tasks from 'markdown-it-task-lists'
import alerts from 'markdown-it-github-alerts'
import anchor from 'markdown-it-anchor'
import katexPlugin from '@vscode/markdown-it-katex'
import hljs from 'highlight.js/lib/common'
import matlab from 'highlight.js/lib/languages/matlab'
import '@fontsource-variable/literata/opsz.css'
import '@fontsource-variable/literata/opsz-italic.css'
import '@fontsource-variable/fraunces/opsz.css'
import '@fontsource-variable/fraunces/opsz-italic.css'
import '@fontsource-variable/jetbrains-mono/index.css'
import '@fontsource-variable/geist/index.css'
import '@fontsource-variable/geist-mono/index.css'
import '@fontsource/instrument-serif/400.css'
import '@fontsource/instrument-serif/400-italic.css'
import '@fontsource-variable/instrument-sans/index.css'
import '@fontsource-variable/ibm-plex-sans/index.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import 'katex/dist/katex.min.css'
import './style.css'
import { THEMES, FONTS, detectContext, applyTheme, applyFont, startFluid, fluid } from './themes.js'
import { initUI, ui } from './ui.js'

hljs.registerLanguage('matlab', matlab)
hljs.registerAliases(['octave'], { languageName: 'matlab' })

export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
export const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-')

export const md = new MarkdownIt({ html: true, linkify: true, typographer: true })
  .use(footnote)
  .use(tasks, { label: true })
  .use(alerts, { titles: { note: 'Nota', tip: 'Suggerimento', important: 'Importante', warning: 'Attenzione', caution: 'Pericolo' } })
  .use(anchor, { slugify: slug })
  .use(katexPlugin.default || katexPlugin, { throwOnError: false })

md.renderer.rules.footnote_caption = (tokens, i) => String(tokens[i].meta.id + 1) + (tokens[i].meta.subId > 0 ? ':' + tokens[i].meta.subId : '')
md.renderer.rules.fence = (tokens, i) => {
  const t = tokens[i], info = t.info.trim().split(/\s+/), lang = (info[0] || '').toLowerCase()
  if (lang === 'mermaid') return `<div class="mermaid-src" data-src="${esc(t.content)}"></div>`
  const src = t.content.replace(/\n$/, '')
  let body
  try { body = lang && hljs.getLanguage(lang) ? hljs.highlight(src, { language: lang }).value : esc(src) }
  catch { body = esc(src) }
  const lines = splitLines(body)
  const file = info.slice(1).join(' ').replace(/^title=/, '').replace(/^["']|["']$/g, '')
  return `<div class="code${lines.length > 4 ? ' numbered' : ''}"><div class="code-hd"><span class="lang">${esc(lang || 'testo')}</span>${file ? `<span class="file">${esc(file)}</span>` : ''}<button class="wrap" type="button">A capo</button><button class="copy" type="button">Copia</button></div><pre><code>${lines.map(l => `<span class="ln">${l}</span>`).join('')}</code></pre></div>`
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

// Bridge to the Mac app. Outside the app (tests in a browser) every call resolves to null.
export const native = (cmd, args = {}) => window.webkit?.messageHandlers?.leggio
  ? window.webkit.messageHandlers.leggio.postMessage({ cmd, ...args }).catch(() => null)
  : Promise.resolve(null)

export const state = { prefs: {}, path: '', name: '', text: '', context: 'appunti', words: 0, first: true }
export const pref = (k, d) => state.prefs[k] ?? d
export function setPref(k, v) { state.prefs[k] = v; native('setPref', { key: k, value: v }) }

const $ = s => document.querySelector(s)
const doc = $('#doc')

export function currentTheme() { return pref('theme', 'auto') === 'auto' ? state.context : pref('theme') }
export function refreshTheme() {
  const key = currentTheme()
  applyTheme(key)
  fluid.on = pref('motion', true)
  document.documentElement.classList.toggle('still', !pref('motion', true))
  native('theme', { bg: THEMES[key].bg, light: !!THEMES[key].light })
  ui.themeChanged()
  clearTimeout(refreshTheme.t)
  refreshTheme.t = setTimeout(renderMermaid, 700) // after the colour fade
}
export function refreshFont() {
  applyFont(pref('font', 'editoriale'))
  document.documentElement.style.setProperty('--measure', pref('wide', false) ? '860px' : '690px')
  document.fonts.ready.then(renderMermaid)
}

// Called by the app on open, on every save, and when following a link.
window.leggio = {
  render(a) {
    const fresh = a.fresh || state.first
    const keepY = scrollY
    Object.assign(state, { prefs: a.prefs || state.prefs, path: a.path || '', name: a.name || '', text: a.text })
    const b = document.querySelector('base') || document.head.appendChild(document.createElement('base'))
    b.href = a.base

    let fm = null
    const text = a.text.replace(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/, (_, y) => { fm = y; return '' })
    const fmTitle = fm && (fm.match(/^title:\s*["']?(.+?)["']?\s*$/m) || [])[1]
    state.words = text.split(/\s+/).filter(Boolean).length
    state.context = detectContext(text, state.path)

    doc.innerHTML = md.render(text)
    hero(fmTitle, a.modified)
    polish()
    refreshFont()
    refreshTheme()
    ui.rendered({ fresh, canBack: a.canBack, canForward: a.canForward })

    const html = document.documentElement
    if (fresh) {
      html.classList.remove('go', 'settled'); void html.offsetWidth; html.classList.add('go')
      clearTimeout(window.leggio.t)
      window.leggio.t = setTimeout(() => html.classList.add('settled'), 1700)
      if (a.find) setTimeout(() => window.leggioFind(a.find), 400)
      else if (a.anchor) setTimeout(() => document.getElementById(a.anchor)?.scrollIntoView({ block: 'start' }), 60)
      else if (a.savedY > 400) {
        scrollTo(0, a.savedY)
        ui.toast('Ripreso da dove eri', "Torna all'inizio", () => scrollTo({ top: 0, behavior: 'smooth' }))
      } else scrollTo(0, 0)
    } else { html.classList.add('settled'); scrollTo(0, keepY) }
    state.first = false
  },
  cmd: name => ui.cmd(name),
  find: () => ui.cmd('find'),
  findNext: back => ui.findNext(back),
}

function hero(fmTitle, modified) {
  const h1 = doc.firstElementChild?.tagName === 'H1' ? doc.firstElementChild : null
  const title = h1 ? h1.innerHTML : esc(fmTitle || state.name.replace(/\.(md|markdown|mdown|mkd|mkdn)$/i, ''))
  h1?.remove()
  // The part after a colon goes italic, like a magazine deck.
  $('#title').innerHTML = title.replace(/^([^<:]{4,}):\s+([^<]+)$/, '$1: <em>$2</em>')
  const dirs = decodeURIComponent(state.path.replace(/^file:\/\//, '')).split('/').slice(-3, -1)
  $('#crumb').innerHTML = dirs.map(d => `<span>${esc(d)}</span><i>/</i>`).join('') + `<b>${esc(state.name)}</b>`
  const sections = doc.querySelectorAll('h2').length
  $('#meta').innerHTML =
    '<button class="chip ctx" data-cmd="theme" type="button"><span class="dot"></span><span id="ctx-name"></span></button>' +
    (sections ? `<span class="chip">${sections} sezion${sections === 1 ? 'e' : 'i'}</span>` : '') +
    `<span class="chip">${Math.max(1, Math.round(state.words / 220))} min di lettura</span>` +
    (modified ? `<span class="chip">${esc(modified)}</span>` : '')
}

function polish() {
  // Each h2 opens a numbered section that can be folded.
  let n = 0
  ;[...doc.querySelectorAll(':scope > h2')].forEach(h => {
    const sec = document.createElement('section'); sec.className = 'sec'
    h.before(sec)
    const body = document.createElement('div'); body.className = 'sec-body'
    let el = h.nextSibling
    sec.appendChild(h)
    while (el && !(el.nodeType === 1 && el.tagName === 'H2')) { const nx = el.nextSibling; body.appendChild(el); el = nx }
    sec.appendChild(body)
    h.insertAdjacentHTML('afterbegin', `<button class="fold" title="Chiudi o apri la sezione" type="button"></button><span class="secnum">${String(++n).padStart(2, '0')}</span>`)
  })

  doc.querySelectorAll('table').forEach(t => {
    t.querySelectorAll('td code').forEach(c => { c.innerHTML = c.innerHTML.replace(/([/_])/g, '$1<wbr>') })
    const wrap = document.createElement('div'); wrap.className = 'table'
    t.replaceWith(wrap); wrap.appendChild(t)
    wrap.insertAdjacentHTML('afterbegin', '<div class="tbl-tools"><button data-tbl="csv" type="button">Copia CSV</button><button data-tbl="max" type="button">Espandi</button></div>')
    const rows = [...(t.tBodies[0]?.rows || [])], head = t.tHead?.rows[0]
    if (!rows.length || !head) return
    for (let c = 0; c < head.cells.length; c++) {
      head.cells[c].classList.add('sortable')
      const cells = rows.map(r => r.cells[c]).filter(Boolean)
      const vals = cells.map(td => td.textContent.trim()).filter(v => v && v !== '-' && v !== '—')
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
  const t = THEMES[currentTheme()], f = FONTS[pref('font', 'editoriale')]
  window.mermaid.initialize({
    startOnLoad: false, theme: 'base', securityLevel: 'strict',
    themeVariables: {
      darkMode: !t.light, background: t.bg, primaryColor: t.surface, primaryTextColor: t.text,
      primaryBorderColor: t.accent2, lineColor: t.accent, secondaryColor: t.surface, tertiaryColor: t.surface,
      edgeLabelBackground: t.bg, fontFamily: f.body.replace(/'/g, ''), fontSize: '15px',
    },
    flowchart: { curve: 'basis', padding: 14 },
  })
  for (const [i, el] of els.entries()) {
    const src = el.dataset.src
    const keep = el.classList.contains('blk') ? ' blk' : ''
    try {
      el.innerHTML = (await window.mermaid.render('m' + Date.now() + i, src)).svg
      el.className = 'mermaid' + keep; el.title = 'Clic per ingrandire'
    } catch (e) {
      el.className = 'mermaid err' + keep
      el.innerHTML = `<pre>${esc(src)}</pre><div class="err-msg">Diagramma non valido: ${esc(String(e.message || e).split('\n')[0])}</div>`
    }
  }
}

startFluid($('#fluid'))
initUI()
