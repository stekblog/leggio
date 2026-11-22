import MarkdownIt from 'markdown-it'
import footnote from 'markdown-it-footnote'
import tasks from 'markdown-it-task-lists'
import alerts from 'markdown-it-github-alerts'
import anchor from 'markdown-it-anchor'
import katexPlugin from '@vscode/markdown-it-katex'
import hljs from 'highlight.js/lib/common'
import matlab from 'highlight.js/lib/languages/matlab'
hljs.registerLanguage('matlab', matlab)
hljs.registerAliases(['octave'], { languageName: 'matlab' })
import '@fontsource-variable/literata/opsz.css'
import '@fontsource-variable/literata/opsz-italic.css'
import '@fontsource-variable/fraunces/opsz.css'
import '@fontsource-variable/fraunces/opsz-italic.css'
import '@fontsource-variable/jetbrains-mono/index.css'
import 'katex/dist/katex.min.css'
import './style.css'

const md = new MarkdownIt({ html: true, linkify: true, typographer: true })
  .use(footnote)
  .use(tasks, { label: true })
  .use(alerts, { titles: { note: 'Nota', tip: 'Suggerimento', important: 'Importante', warning: 'Attenzione', caution: 'Pericolo' } })
  .use(anchor, { slugify: s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-') })
  .use(katexPlugin.default || katexPlugin, { throwOnError: false })

// Footnote markers as a bare number, not [1].
md.renderer.rules.footnote_caption = (tokens, i) => String(tokens[i].meta.id + 1) + (tokens[i].meta.subId > 0 ? ':' + tokens[i].meta.subId : '')

const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
md.renderer.rules.fence = (tokens, i) => {
  const t = tokens[i], lang = t.info.trim().split(/\s+/)[0].toLowerCase()
  if (lang === 'mermaid') return `<div class="mermaid-src" data-src="${esc(t.content)}"></div>`
  let body
  try { body = lang && hljs.getLanguage(lang) ? hljs.highlight(t.content, { language: lang }).value : esc(t.content) }
  catch { body = esc(t.content) }
  return `<div class="code"><div class="code-hd"><span class="lang">${esc(lang || 'testo')}</span><button class="copy" type="button">Copia</button></div><pre><code>${body}</code></pre></div>`
}

const $ = s => document.querySelector(s)
const doc = $('#doc'), toc = $('#toc')
let first = true

// Called from Swift on open and on every save of the file.
window.leggio = {
  render({ text, base, name, modified }) {
    const keepY = first ? 0 : scrollY
    // <base> makes relative images and links resolve next to the .md file.
    let b = document.querySelector('base') || document.head.appendChild(document.createElement('base'))
    b.href = base

    let fm = null
    text = text.replace(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/, (_, y) => { fm = y; return '' })
    const fmTitle = fm && (fm.match(/^title:\s*["']?(.+?)["']?\s*$/m) || [])[1]

    doc.innerHTML = md.render(text)
    polish(name, fmTitle, text, modified)
    buildToc()
    renderMermaid()
    if (first) { document.documentElement.classList.add('go'); first = false }
    else { document.documentElement.classList.add('settled'); scrollTo(0, keepY) }
  },
  find: () => finder.open(),
  findNext: back => finder.next(back),
}

function polish(name, fmTitle, text, modified) {
  // Title block: first h1, or front-matter title, or the file name.
  let h1 = doc.firstElementChild?.tagName === 'H1' ? doc.firstElementChild : null
  if (!h1) { h1 = document.createElement('h1'); h1.textContent = fmTitle || name.replace(/\.(md|markdown|mdown|mkd)$/i, ''); doc.prepend(h1) }
  h1.classList.add('title')
  const words = text.split(/\s+/).length
  const meta = document.createElement('div')
  meta.className = 'meta'
  meta.innerHTML = `<span>${esc(name)}</span><span>${Math.max(1, Math.round(words / 220))} min di lettura</span>${modified ? `<span>${esc(modified)}</span>` : ''}`
  h1.after(meta)

  // Wide tables scroll inside their own box; numeric columns align right.
  doc.querySelectorAll('table').forEach(t => {
    // Paths in cells break after / and _ instead of mid-word.
    t.querySelectorAll('td code').forEach(c => { c.innerHTML = c.innerHTML.replace(/([/_])/g, '$1<wbr>') })
    const wrap = document.createElement('div'); wrap.className = 'table'
    t.replaceWith(wrap); wrap.appendChild(t)
    const rows = [...(t.tBodies[0]?.rows || [])], head = t.tHead?.rows[0]
    if (!rows.length || !head) return
    for (let c = 0; c < head.cells.length; c++) {
      const cells = rows.map(r => r.cells[c]).filter(Boolean)
      const vals = cells.map(td => td.textContent.trim()).filter(v => v && v !== '-' && v !== '—')
      if (vals.length && vals.every(v => /^[~≈<>±+\-−]?\s?[€$£]?\s?\d[\d.,'\s]*\s?(%|[a-zA-Zµμ€$£Ω°/]{0,5})$/.test(v))) {
        head.cells[c]?.classList.add('num'); cells.forEach(td => td.classList.add('num'))
      }
    }
  })

  // A paragraph holding only an image becomes a figure; the title (or a real alt text) is the caption.
  doc.querySelectorAll('p > img:only-child').forEach(img => {
    const p = img.parentElement
    if (p.textContent.trim()) return
    const fig = document.createElement('figure'); p.replaceWith(fig); fig.appendChild(img)
    const cap = img.title || (/\s/.test(img.alt) ? img.alt : '')
    if (cap) { const fc = document.createElement('figcaption'); fc.textContent = cap; fig.appendChild(fc) }
  })

  // Links that leave the document get a small arrow.
  doc.querySelectorAll('a[href]').forEach(a => { if (/^https?:/.test(a.getAttribute('href'))) a.classList.add('ext') })

  // Entrance: each top-level block fades in, staggered, only on first open.
  ;[...doc.children].slice(0, 14).forEach((el, i) => el.style.setProperty('--i', i))
}

function buildToc() {
  const hs = [...doc.querySelectorAll('h2, h3')]
  toc.innerHTML = hs.length < 2 ? '' : '<div class="toc-lbl">In questa pagina</div>' +
    hs.map(h => `<a href="#${h.id}" class="${h.tagName.toLowerCase()}">${esc(h.textContent)}</a>`).join('')
  document.documentElement.classList.toggle('has-toc', hs.length >= 2)
  spy()
}

function spy() {
  const hs = [...doc.querySelectorAll('h2, h3')], links = [...toc.querySelectorAll('a')]
  let k = 0
  hs.forEach((h, i) => { if (h.getBoundingClientRect().top < innerHeight * 0.3) k = i })
  links.forEach((a, i) => a.classList.toggle('on', i === k))
  const max = document.documentElement.scrollHeight - innerHeight
  $('#progress').style.transform = `scaleX(${max > 0 ? scrollY / max : 0})`
}
addEventListener('scroll', spy, { passive: true })
addEventListener('resize', spy)

// ---------- Mermaid: loaded only when a document has a diagram ----------
let mermaidReady
const dark = matchMedia('(prefers-color-scheme: dark)')
async function renderMermaid() {
  const els = [...doc.querySelectorAll('.mermaid-src')]
  if (!els.length) return
  mermaidReady ||= new Promise((ok, ko) => {
    const s = document.createElement('script'); s.src = MERMAID_URL; s.onload = ok; s.onerror = ko; document.head.appendChild(s)
  })
  try { await mermaidReady } catch { return }
  const cs = getComputedStyle(document.documentElement), v = k => cs.getPropertyValue(k).trim()
  window.mermaid.initialize({
    startOnLoad: false, theme: 'base', securityLevel: 'strict',
    themeVariables: {
      darkMode: dark.matches, background: v('--bg'), primaryColor: v('--panel'), primaryTextColor: v('--text'),
      primaryBorderColor: v('--line-strong'), lineColor: v('--muted'), secondaryColor: v('--panel'), tertiaryColor: v('--panel'),
      edgeLabelBackground: v('--bg'), fontFamily: 'Literata Variable, serif', fontSize: '15px',
    },
    flowchart: { curve: 'basis' },
  })
  for (const [i, el] of els.entries()) {
    try { el.innerHTML = (await window.mermaid.render('m' + Date.now() + i, el.dataset.src)).svg; el.className = 'mermaid' }
    catch (e) { el.className = 'mermaid err'; el.innerHTML = `<pre>${esc(el.dataset.src)}</pre><div class="err-msg">Diagramma non valido: ${esc(String(e.message || e).split('\n')[0])}</div>` }
  }
}
// Base href changes how relative URLs resolve, so pin the script URL at load time.
const MERMAID_URL = new URL('mermaid.min.js', document.currentScript?.src || location.href).href
dark.addEventListener('change', () => {
  doc.querySelectorAll('.mermaid').forEach(el => { el.className = 'mermaid-src'; el.innerHTML = '' })
  renderMermaid()
})

// ---------- Clicks: copy, anchors, footnote previews, image zoom ----------
document.addEventListener('click', e => {
  const copy = e.target.closest('.copy')
  if (copy) {
    navigator.clipboard.writeText(copy.closest('.code').querySelector('code').innerText)
    copy.textContent = 'Copiato ✓'; setTimeout(() => (copy.textContent = 'Copia'), 1400); return
  }
  // With <base> set, "#x" would resolve to another URL: scroll in place instead.
  const a = e.target.closest('a[href^="#"]')
  if (a) {
    e.preventDefault()
    const t = document.getElementById(decodeURIComponent(a.getAttribute('href').slice(1)))
    t?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return
  }
  const img = e.target.closest('#doc figure img, #doc p img')
  if (img) { const lb = $('#lightbox'); lb.querySelector('img').src = img.src; lb.classList.add('on'); return }
  if (e.target.closest('#lightbox')) $('#lightbox').classList.remove('on')
})

const pop = $('#pop')
document.addEventListener('mouseover', e => {
  const ref = e.target.closest('.footnote-ref a')
  if (!ref) return
  const note = document.getElementById(ref.getAttribute('href').slice(1))
  if (!note) return
  pop.innerHTML = note.innerHTML.replace(/<a[^>]*class="footnote-backref"[^>]*>.*?<\/a>/g, '')
  const r = ref.getBoundingClientRect()
  pop.style.left = Math.max(12, Math.min(r.left - 160, innerWidth - 360)) + 'px'
  pop.style.top = (r.bottom + scrollY + 10) + 'px'
  pop.classList.add('on')
  ref.addEventListener('mouseleave', () => pop.classList.remove('on'), { once: true })
})

// ---------- Find bar (⌘F / ⌘G), uses the CSS Custom Highlight API ----------
const finder = (() => {
  const bar = $('#find'), input = bar.querySelector('input'), count = bar.querySelector('.n')
  let hits = [], at = -1
  const all = new Highlight(), cur = new Highlight()
  CSS.highlights.set('find', all); CSS.highlights.set('find-cur', cur)
  function search() {
    all.clear(); cur.clear(); hits = []; at = -1
    const q = input.value.toLowerCase()
    if (q.length) {
      const w = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT)
      for (let n; (n = w.nextNode());) {
        const s = n.data.toLowerCase()
        for (let i = s.indexOf(q); i >= 0; i = s.indexOf(q, i + q.length)) {
          const r = new Range(); r.setStart(n, i); r.setEnd(n, i + q.length); hits.push(r); all.add(r)
        }
      }
    }
    count.textContent = q ? (hits.length ? `${hits.length}` : 'nessuno') : ''
    if (hits.length) next(false)
  }
  function next(back) {
    if (!hits.length) return
    at = (at + (back ? -1 : 1) + hits.length) % hits.length
    cur.clear(); cur.add(hits[at])
    count.textContent = `${at + 1} di ${hits.length}`
    const r = hits[at].getBoundingClientRect()
    scrollTo({ top: scrollY + r.top - innerHeight / 3, behavior: 'smooth' })
  }
  function close() { bar.classList.remove('on'); all.clear(); cur.clear(); input.blur() }
  input.addEventListener('input', search)
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); next(e.shiftKey) }
    if (e.key === 'Escape') close()
  })
  return { open() { bar.classList.add('on'); input.focus(); input.select(); if (input.value) search() }, next }
})()
