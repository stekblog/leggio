// Everything you click or press: dock, sidebar, ⌘K palette, popovers, reading tools.
import { createElement, PanelLeft, Search, Type, Focus, AudioLines, ArrowLeft, ArrowRight, SquarePen, Minus, Plus, FileText, Hash, Sparkles, CornerDownLeft } from 'lucide'
import { state, pref, setPref, native, esc, md, refreshLook, setTheme, scroller, BACKDROPS, THEMES, fieldColors } from './main.js'

const $ = s => document.querySelector(s)
const $$ = s => [...document.querySelectorAll(s)]
const icon = (node, size = 17) => { const e = createElement(node); e.setAttribute('width', size); e.setAttribute('height', size); e.setAttribute('stroke-width', 1.7); return e.outerHTML }
const html = document.documentElement
const doc = $('#doc')

export const ui = { rendered() {}, themeChanged() {}, cmd() {}, toast() {}, findNext() {} }

export function initUI() {
  dock(); sidebar(); palette(); popovers(); reading(); clicks(); finder(); keys()
  scroller.addEventListener('scroll', onScroll, { passive: true })
  addEventListener('resize', onScroll)
  ui.rendered = ({ fresh, canBack, canForward }) => {
    $('#d-back').hidden = !canBack; $('#d-fwd').hidden = !canForward
    $('#d-hist').hidden = !canBack && !canForward
    buildOutline(); if (fresh) loadFiles()
    html.classList.toggle('side', pref('sidebar', true))
    stopSpeaking()
    onScroll()
    scroller.focus({ preventScroll: true })
  }
  ui.themeChanged = () => {
    $$('#pop-look [data-theme]').forEach(b => b.classList.toggle('sel', b.dataset.theme === pref('theme', 'grafite')))
    $$('#pop-look [data-wide]').forEach(b => b.classList.toggle('sel', (b.dataset.wide === '1') === pref('wide', true)))
    $('#motion').classList.toggle('on', pref('motion', true))
    $$('#pop-look [data-bd]').forEach(b => b.classList.toggle('sel', b.dataset.bd === pref('backdrop', 'grafite')))
  }
  ui.cmd = name => COMMANDS[name]?.run()
}

// ---------- Commands (menu, dock, palette and keys all land here) ----------
const COMMANDS = {
  palette: { label: 'Cerca ovunque', key: '⌘K', run: () => openPalette() },
  sidebar: { label: 'Mostra o nascondi la barra laterale', key: '⌘B', run: () => {
    // Narrow window: the sidebar floats over the text and closes on its own, the saved choice stays.
    if (innerWidth <= 1020) return html.classList.toggle('peek')
    setPref('sidebar', !pref('sidebar', true)); html.classList.toggle('side', pref('sidebar', true))
  } },
  look: { label: 'Aspetto e dimensione del testo', run: () => togglePop('look') },
  focus: { label: 'Modalità concentrazione', key: '⌘⇧F', run: () => { html.classList.toggle('focus'); $('#d-focus').classList.toggle('on', html.classList.contains('focus')); onScroll() } },
  speak: { label: 'Leggi ad alta voce', key: '⌘⇧L', run: () => toggleSpeak() },
  dark: { label: 'Tema Grafite', run: () => setTheme('grafite') },
  light: { label: 'Tema Foglio bianco', run: () => setTheme('bianco') },
  wide: { label: 'Righe più larghe o più strette', run: () => { setPref('wide', !pref('wide', true)); refreshLook() } },
  backdrop: { label: 'Cambia sfondo', run: () => { const k = Object.keys(BACKDROPS); setPref('backdrop', k[(k.indexOf(pref('backdrop', 'grafite')) + 1) % k.length]); refreshLook(); toast('Sfondo: ' + BACKDROPS[pref('backdrop')].name) } },
  motion: { label: 'Sfondo in movimento sì o no', run: () => { setPref('motion', !pref('motion', true)); refreshLook() } },
  edit: { label: "Apri nell'editor", key: '⌘E', run: () => native('edit') },
  reveal: { label: 'Mostra nel Finder', key: '⌘⇧R', run: () => native('reveal') },
  back: { label: 'Indietro', key: '⌘[', run: () => native('back') },
  forward: { label: 'Avanti', key: '⌘]', run: () => native('forward') },
  top: { label: "Torna all'inizio", run: () => scroller.scrollTo({ top: 0, behavior: 'smooth' }) },
  find: { label: 'Cerca nella pagina', key: '⌘F', run: () => openFind() },
  print: { label: 'Stampa o salva in PDF', key: '⌘P', run: () => native('print') },
  foldAll: { label: 'Chiudi tutte le sezioni', run: () => $$('.sec').forEach(s => s.classList.add('folded')) },
  unfoldAll: { label: 'Apri tutte le sezioni', run: () => $$('.sec').forEach(s => s.classList.remove('folded')) },
}
// ---------- Dock ----------
function dock() {
  const b = (id, ic, tip, cmd) => `<button id="${id}" data-cmd="${cmd}" data-tip="${tip}" type="button">${icon(ic)}</button>`
  $('#dock').innerHTML =
    b('d-side', PanelLeft, 'Barra laterale  ⌘B', 'sidebar') +
    b('d-pal', Search, 'Cerca ovunque  ⌘K', 'palette') +
    b('d-look', Type, 'Aspetto e testo', 'look') +
    b('d-focus', Focus, 'Concentrazione  ⌘⇧F', 'focus') +
    b('d-speak', AudioLines, 'Leggi ad alta voce  ⌘⇧L', 'speak') +
    '<span id="d-hist"><span class="sep"></span>' + b('d-back', ArrowLeft, 'Indietro  ⌘[', 'back') + b('d-fwd', ArrowRight, 'Avanti  ⌘]', 'forward') + '</span>' +
    '<span class="sep"></span>' + b('d-edit', SquarePen, "Apri nell'editor  ⌘E", 'edit') +
    '<span id="d-left"></span>'
}
let lastY = 0
function dockVisibility() {
  const y = scroller.scrollTop, d = $('#dock')
  if (y > lastY + 6 && y > 300 && !d.matches(':hover') && !$('.pop.on')) d.classList.add('away')
  else if (y < lastY - 6 || y < 300) d.classList.remove('away')
  lastY = y
}
addEventListener('mousemove', e => { if (e.clientY > innerHeight - 110) $('#dock').classList.remove('away') }, { passive: true })

// ---------- Sidebar: outline + files in the same folder ----------
function sidebar() {
  $('#side').innerHTML = `
    <div class="tabs"><button data-tab="outline" class="sel" type="button">Indice</button><button data-tab="files" type="button">Cartella</button></div>
    <div id="outline" class="pane"></div><div id="files" class="pane" hidden></div>`
  document.body.insertAdjacentHTML('beforeend', '<div id="tagmenu"></div>')
  $('#side').addEventListener('contextmenu', tagMenu)
  addEventListener('click', e => { if (!e.target.closest('#tagmenu')) $('#tagmenu').classList.remove('on') })
  new ResizeObserver(() => requestAnimationFrame(drawMap)).observe($('#side'))
  $$('#side .tabs button').forEach(t => t.onclick = () => {
    $$('#side .tabs button').forEach(x => x.classList.toggle('sel', x === t))
    $('#outline').hidden = t.dataset.tab !== 'outline'; $('#files').hidden = t.dataset.tab !== 'files'
    if (t.dataset.tab === 'outline') requestAnimationFrame(drawMap)
  })
}
// ---------- Index as a map: one station per heading, arcs between chapters that point at each other ----------
const TAGS = { fatto: '#6fcf97', 'da rivedere': '#f2c94c', importante: '#f28fad', dubbio: '#7ab8ff' }
const ARC = ['#f2c94c', '#7ab8ff', '#f28fad', '#b38cff', '#6fcf97']
const headText = h => h.textContent.replace(/^\d{2}/, '').trim()
const fileTags = () => (pref('tags', {})[state.path] || {})
let links = []

function buildOutline() {
  const hs = $$('#doc h2, #doc h3'), tags = fileTags()
  if (!hs.length) { $('#outline').innerHTML = '<p class="empty">Nessun titolo in questo file.</p>'; return }
  let n = 0, html_ = '', open = false
  const tag = h => tags[h.id] ? `<span class="tag" style="--c:${TAGS[tags[h.id]]}">${tags[h.id]}</span>` : ''
  hs.forEach((h, i) => {
    const row = `<span class="t">${esc(headText(h))}</span>${tag(h)}`
    if (h.tagName === 'H2') {
      if (open) { html_ += '</div>'; open = false }
      html_ += `<a class="r h2" href="#${h.id}" data-i="${i}"><span class="n">${String(++n).padStart(2, '0')}</span>${row}</a>`
    } else {
      if (!open) { html_ += '<div class="grp">'; open = true }
      html_ += `<a class="r h3" href="#${h.id}" data-i="${i}">${row}</a>`
    }
  })
  if (open) html_ += '</div>'
  links = findLinks(hs)
  const legend = links.slice(0, 3).map(l => `<span><i style="background:${l.c}${l.shared ? ';opacity:.7' : ''}"></i>${esc(headText(hs[l.a]))} ${l.shared ? '↔' : '→'} ${esc(headText(hs[l.b]))}</span>`).join('')
  $('#outline').innerHTML = `
    <div class="where"><svg viewBox="0 0 38 38"><circle cx="19" cy="19" r="15" class="ring-bg"/><circle cx="19" cy="19" r="15" class="ring" id="o-ring" pathLength="100"/></svg>
      <div><b id="o-cur"></b><span id="o-sub"></span></div></div>
    <div class="map"><svg id="o-map"></svg>${html_}</div>
    ${legend ? `<div class="legend">${legend}</div>` : ''}
    ${Object.keys(tags).length ? '' : '<p class="hint">Clic destro su un capitolo per dargli un\'etichetta</p>'}`
  requestAnimationFrame(drawMap)
}

// Which heading each link lives under; internal "#x" links make solid arcs, two chapters linking the same file a dashed one.
function findLinks(hs) {
  const idx = new Map(hs.map((h, i) => [h, i])), out = [], seen = new Set(), shared = new Map()
  let cur = -1
  for (const el of $$('#doc h2, #doc h3, #doc a[href], #doc .path')) {
    if (idx.has(el)) { cur = idx.get(el); continue }
    if (cur < 0) continue
    const href = el.getAttribute('href') || '', key = el.dataset.path || (href.startsWith('#') ? '' : href)
    if (href.startsWith('#')) {
      const t = document.getElementById(decodeURIComponent(href.slice(1)))
      const h = t && (idx.has(t) ? t : t.closest('.sec')?.querySelector('h2'))
      const j = idx.get(h)
      if (j != null && j !== cur && !seen.has(cur + '>' + j)) { seen.add(cur + '>' + j); out.push({ a: cur, b: j }) }
    } else if (key) {
      const set = shared.get(key) || new Set(); set.add(cur); shared.set(key, set)
    }
  }
  for (const set of shared.values()) {
    const [a, b] = [...set]
    if (b != null && !seen.has(a + '>' + b)) { seen.add(a + '>' + b); out.push({ a, b, shared: true }) }
  }
  return out.slice(0, ARC.length).map((l, i) => ({ ...l, c: ARC[i] }))
}

function drawMap() {
  const map = $('#o-map'); if (!map || !map.parentNode.offsetParent) return
  const box = map.parentNode.getBoundingClientRect(), rows = $$('#outline .r')
  const y = rows.map(r => { const b = r.getBoundingClientRect(); return b.top - box.top + b.height / 2 })
  const x = 12, last = y[y.length - 1]
  map.setAttribute('height', last + 8)
  let s = `<line x1="${x}" y1="${y[0]}" x2="${x}" y2="${last}" class="m-rail"/><line x1="${x}" y1="${y[0]}" x2="${x}" y2="${y[0]}" class="m-fill" id="o-fill"/>`
  for (const l of links) {
    const ya = y[l.a], yb = y[l.b], w = 6 + Math.min(10, Math.abs(yb - ya) / 14)
    s += `<path d="M${x} ${ya} C ${x + w * 1.6} ${ya}, ${x + w * 1.6} ${yb}, ${x} ${yb}" stroke="${l.c}" class="m-arc${l.shared ? ' dash' : ''}"/>`
  }
  s += rows.map((r, i) => `<circle cx="${x}" cy="${y[i]}" r="${r.classList.contains('h3') ? 2.5 : 4}" class="st" data-i="${i}"/>`).join('')
  map.innerHTML = s
  map.ys = y
  onScroll()
}

function updateOutline(k, p) {
  const rows = $$('#outline .r'); if (!rows.length) return
  rows.forEach((a, i) => { a.classList.toggle('on', i === k); a.classList.toggle('read', i < k) })
  $$('#o-map .st').forEach((c, i) => { c.classList.toggle('on', i === k); c.classList.toggle('read', i < k); c.setAttribute('r', i === k ? 5 : rows[i].classList.contains('h3') ? 2.5 : 4) })
  const ys = $('#o-map')?.ys; if (ys) $('#o-fill')?.setAttribute('y2', ys[k])
  const h2s = $$('#outline .r.h2'), cur = rows[k], chap = cur.classList.contains('h2') ? cur : cur.parentNode.previousElementSibling
  const ci = h2s.indexOf(chap) + 1
  const left = Math.round(state.words * (1 - p) / 220)
  $('#o-cur').textContent = cur.querySelector('.t').textContent
  $('#o-sub').textContent = [ci && `capitolo ${ci} di ${h2s.length}`, p > .985 ? 'finito' : `ancora ${Math.max(1, left)} min`].filter(Boolean).join(' · ')
  $('#o-ring').style.strokeDasharray = `${Math.max(1, p * 100)} 100`
}

// Right click on a chapter: pick a label (saved per file, the .md is never touched).
function tagMenu(e) {
  const r = e.target.closest('#outline .r'); if (!r) return
  e.preventDefault()
  const id = r.getAttribute('href').slice(1), now = fileTags()[id]
  const m = $('#tagmenu')
  m.innerHTML = Object.entries(TAGS).map(([k, c]) => `<button data-tag="${k}" class="${k === now ? 'sel' : ''}"><i style="background:${c}"></i>${k}</button>`).join('') +
    (now ? '<button data-tag="">Togli etichetta</button>' : '')
  m.style.left = Math.min(e.clientX, innerWidth - 190) + 'px'; m.style.top = Math.min(e.clientY, innerHeight - 200) + 'px'
  m.classList.add('on')
  m.onclick = ev => {
    const b = ev.target.closest('[data-tag]'); if (!b) return
    const all = { ...pref('tags', {}) }, mine = { ...(all[state.path] || {}) }
    if (b.dataset.tag) mine[id] = b.dataset.tag; else delete mine[id]
    all[state.path] = mine; setPref('tags', all)
    m.classList.remove('on'); buildOutline()
  }
}

async function loadFiles() {
  const files = await native('folder') || []
  const ago = ms => { const m = (Date.now() - ms) / 60000; return m < 60 ? Math.max(1, Math.round(m)) + ' min' : m < 1440 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' g' }
  $('#files').innerHTML = files.length ? files.map(f =>
    `<a class="file${f.current ? ' cur' : ''}" data-open="${esc(f.path)}" href="#">${icon(FileText, 14)}<span>${esc(f.name.replace(/\.(md|markdown)$/i, ''))}</span><small>${ago(f.modified)}</small></a>`).join('')
    : '<p class="empty">Solo questo file qui.</p>'
  state.files = files
}

// ---------- Scroll: progress, outline, time left, saved position, focus ----------
let saveT
function onScroll() {
  const max = scroller.scrollHeight - scroller.clientHeight
  const p = max > 0 ? Math.min(1, scroller.scrollTop / max) : 1
  const hs = $$('#doc h2, #doc h3')
  let k = 0
  hs.forEach((h, i) => { if (h.getBoundingClientRect().top < innerHeight * .3) k = i })
  updateOutline(k, p)
  const left = Math.round(state.words * (1 - p) / 220)
  $('#d-left').textContent = p > .985 ? '✓ finito' : left >= 1 ? `${left} min` : ''
  dockVisibility()
  if (html.classList.contains('focus')) markCurrent()
  clearTimeout(saveT); saveT = setTimeout(() => native('scroll', { y: scroller.scrollTop }), 400)
}
function markCurrent() {
  const line = innerHeight * .42
  let best = null
  for (const b of $$('#doc .blk')) { const r = b.getBoundingClientRect(); if (r.top < line && r.bottom > line - 40) best = b; if (r.top > line) break }
  $$('#doc .blk.cur').forEach(b => b !== best && b.classList.remove('cur'))
  best?.classList.add('cur')
}

// ---------- ⌘K palette ----------
let palItems = [], palAt = 0, searchT
function palette() {
  $('#palette').innerHTML = `<div class="pal-box"><div class="pal-in">${icon(Search, 18)}<input placeholder="Vai a una sezione, apri un file, cerca nei file, cambia tema…" spellcheck="false"><kbd>esc</kbd></div><div class="pal-list"></div><div class="pal-ft"><span>${icon(CornerDownLeft, 12)} apri</span><span>↑↓ scegli</span><span>tre lettere cercano dentro tutti i file della cartella</span></div></div>`
  const input = $('#palette input')
  input.addEventListener('input', () => { palAt = 0; fillPalette(input.value) })
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); palAt = (palAt + (e.key === 'ArrowDown' ? 1 : -1) + palItems.length) % Math.max(1, palItems.length); paintPal() }
    if (e.key === 'Enter') { e.preventDefault(); palItems[palAt]?.go(); closePalette() }
    if (e.key === 'Escape') closePalette()
  })
  $('#palette').addEventListener('mousedown', e => { if (e.target.id === 'palette') closePalette() })
}
function openPalette() { closePops(); $('#palette').classList.add('on'); const i = $('#palette input'); i.value = ''; palAt = 0; fillPalette(''); setTimeout(() => i.focus(), 20) }
function closePalette() { $('#palette').classList.remove('on') }
const fold = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
function fillPalette(q) {
  const f = fold(q.trim())
  const match = s => !f || fold(s).includes(f)
  const heads = $$('#doc h2, #doc h3').map(h => ({ group: 'Sezioni', icon: Hash, label: h.textContent.replace(/^\d{2}/, ''), go: () => h.scrollIntoView({ behavior: 'smooth', block: 'start' }) }))
  const files = (state.files || []).filter(x => !x.current).map(x => ({ group: 'File nella cartella', icon: FileText, label: x.name, go: () => native('open', { path: x.path }) }))
  const acts = Object.entries(COMMANDS).filter(([k]) => !['palette', 'find'].includes(k)).map(([k, c]) => ({ group: 'Azioni', icon: Sparkles, label: c.label, hint: c.key, go: () => setTimeout(() => c.run(), 30) }))
  palItems = [...heads, ...files, ...acts].filter(x => match(x.label))
  paintPal()
  clearTimeout(searchT)
  if (f.length >= 3) searchT = setTimeout(async () => {
    const res = await native('search', { q: q.trim() }) || []
    if (fold($('#palette input').value.trim()) !== f) return
    palItems = palItems.filter(x => x.group !== 'Nei file').concat(res.map(r => ({ group: 'Nei file', icon: FileText, label: r.text, hint: `${r.name}:${r.line}`, q, go: () => native('open', { path: r.path, find: q.trim() }) })))
    paintPal()
  }, 180)
}
function paintPal() {
  let g = ''
  $('.pal-list').innerHTML = palItems.length ? palItems.slice(0, 60).map((x, i) => {
    const head = x.group !== g ? `<div class="pal-g">${(g = x.group)}</div>` : ''
    const label = x.q ? esc(x.label).replace(new RegExp(esc(x.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), m => `<mark>${m}</mark>`) : esc(x.label)
    return `${head}<div class="pal-i${i === palAt ? ' on' : ''}" data-i="${i}">${icon(x.icon, 15)}<span>${label}</span>${x.hint ? `<small>${esc(x.hint)}</small>` : ''}</div>`
  }).join('') : '<div class="pal-empty">Niente da mostrare</div>'
  $('.pal-i.on')?.scrollIntoView({ block: 'nearest' })
  $$('.pal-i').forEach(el => {
    el.onmousemove = () => { if (palAt !== +el.dataset.i) { palAt = +el.dataset.i; $$('.pal-i').forEach(x => x.classList.toggle('on', x === el)) } }
    el.onclick = () => { palItems[+el.dataset.i].go(); closePalette() }
  })
}

// ---------- Look popover: light/dark, size, line width, moving cover ----------
function popovers() {
  // theme swatch: the panel with two lines of text; backdrop swatch: the field around the current panel
  const themeSw = ([k, t]) => `<button data-theme="${k}" type="button"><b class="sw-theme" style="background:${t.base};color:${t.light ? '#1d1d1f' : '#f2f2f2'}"><i></i><i></i></b>${t.name}</button>`
  const fieldSw = ([k, b]) => { const f = fieldColors(b)
    return `<button data-bd="${k}" type="button"><b style="background:linear-gradient(135deg,${f[0]},${f[1]} 55%,${f[2]})"><i class="sw-panel"></i></b>${b.name}</button>` }
  $('#pop-look').innerHTML = `
    <div class="pop-h">Tema</div>
    <div class="swatches four">${Object.entries(THEMES).map(themeSw).join('')}</div>
    <div class="pop-h">Sfondo intorno</div>
    <div class="swatches">${Object.entries(BACKDROPS).map(fieldSw).join('')}</div>
    <div class="pop-h">Dimensione del testo</div>
    <div class="seg"><button data-size="-1" type="button">${icon(Minus, 14)}</button><span id="size-lbl">100%</span><button data-size="1" type="button">${icon(Plus, 14)}</button></div>
    <div class="pop-h">Righe</div>
    <div class="seg two"><button data-wide="0" type="button">Comode</button><button data-wide="1" type="button">Larghe</button></div>
    <button id="motion" class="toggle" data-cmd="motion" type="button"><span>Sfondo in movimento</span><i></i></button>`
  $('#pop-look').addEventListener('click', async e => {
    const m = e.target.closest('[data-theme]'), s = e.target.closest('[data-size]'), w = e.target.closest('[data-wide]'), bd = e.target.closest('[data-bd]')
    if (m) setTheme(m.dataset.theme)
    if (bd) { setPref('backdrop', bd.dataset.bd); refreshLook() }
    if (s) { const z = await native('zoom', { step: +s.dataset.size }); if (z) $('#size-lbl').textContent = Math.round(z * 100) + '%' }
    if (w) { setPref('wide', w.dataset.wide === '1'); refreshLook() }
    ui.themeChanged()
  })
}
async function togglePop(name) {
  const p = $('#pop-' + name), open = !p.classList.contains('on')
  closePops()
  if (!open) return
  const anchor = $('#d-' + name)
  p.classList.add('on'); $('#dock').classList.remove('away'); anchor.classList.add('on')
  const r = anchor.getBoundingClientRect()
  p.style.left = Math.max(12, Math.min(innerWidth - p.offsetWidth - 12, r.left + r.width / 2 - p.offsetWidth / 2)) + 'px'
  ui.themeChanged()
  const z = await native('zoom', { step: 0 }); if (z) $('#size-lbl').textContent = Math.round(z * 100) + '%'
}
function closePops() { $$('.pop.on').forEach(p => p.classList.remove('on')); $$('#dock button.on:not(#d-focus):not(#d-speak)').forEach(b => b.classList.remove('on')) }

// ---------- Read aloud ----------
let speaking = false
function voiceFor() {
  const it = /\b(il|che|della|sono|per|una|non)\b/gi
  const lang = (state.text.match(it) || []).length > state.words * .03 ? 'it' : 'en'
  const vs = speechSynthesis.getVoices().filter(v => v.lang.startsWith(lang))
  // Natural voices first; macOS also ships novelty ones (Grandpa, Rocko…) that sound robotic.
  const liked = lang === 'it' ? ['Federica', 'Alice', 'Luca', 'Paola', 'Emma'] : ['Ava', 'Samantha', 'Allison', 'Daniel', 'Karen', 'Moira']
  return vs.find(v => /premium|enhanced/i.test(v.voiceURI)) || liked.map(n => vs.find(v => v.name.startsWith(n))).find(Boolean) || vs[0]
}
function toggleSpeak() { speaking ? stopSpeaking() : startSpeaking() }
function startSpeaking() {
  if (!window.speechSynthesis) return toast('La lettura ad alta voce non è disponibile')
  const blocks = $$('#doc .blk').filter(b => b.textContent.trim() && !b.matches('.code, .mermaid, .table, figure'))
  let i = blocks.findIndex(b => b.getBoundingClientRect().bottom > innerHeight * .25)
  if (i < 0) i = 0
  speaking = true; $('#d-speak').classList.add('on'); html.classList.add('reading')
  const voice = voiceFor()
  const next = () => {
    $$('#doc .speaking').forEach(b => b.classList.remove('speaking'))
    if (!speaking || i >= blocks.length) return stopSpeaking()
    const b = blocks[i++]
    b.classList.add('speaking')
    b.scrollIntoView({ behavior: 'smooth', block: 'center' })
    const u = new SpeechSynthesisUtterance(b.innerText.replace(/\s+/g, ' '))
    if (voice) { u.voice = voice; u.lang = voice.lang }
    u.rate = 1.02
    u.onend = next; u.onerror = next
    speechSynthesis.speak(u)
  }
  speechSynthesis.cancel(); next()
}
function stopSpeaking() {
  speaking = false
  window.speechSynthesis?.cancel()
  $('#d-speak')?.classList.remove('on'); html.classList.remove('reading')
  $$('#doc .speaking').forEach(b => b.classList.remove('speaking'))
}

// ---------- Toast ----------
let toastT
function toast(msg, action, fn) {
  const t = $('#toast')
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`
  if (action) t.querySelector('button').onclick = () => { fn(); t.classList.remove('on') }
  t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), action ? 6000 : 2200)
}
ui.toast = toast

// ---------- Everything clickable inside the page ----------
function clicks() {
  document.addEventListener('click', e => {
    const t = e.target
    const cmd = t.closest('[data-cmd]'); if (cmd) { COMMANDS[cmd.dataset.cmd].run(); return }
    if (!t.closest('.pop') && !t.closest('#dock')) closePops()
    if (!t.closest('#side') && !t.closest('#dock')) html.classList.remove('peek')

    const open = t.closest('[data-open]'); if (open) { e.preventDefault(); native('open', { path: open.dataset.open }); return }

    const copy = t.closest('.copy')
    if (copy) { native('copy', { text: [...copy.closest('.code').querySelectorAll('.ln')].map(l => l.textContent).join('\n') }); flash(copy, 'Copiato ✓'); return }
    const wrap = t.closest('.wrap'); if (wrap) { wrap.closest('.code').classList.toggle('wrapped'); wrap.classList.toggle('on'); return }

    const fold = t.closest('.fold'); if (fold) { fold.closest('.sec').classList.toggle('folded'); return }

    const th = t.closest('th.sortable'); if (th) { sortTable(th); return }
    const path = t.closest('.path')
    if (path) { Promise.resolve(native('finder', { path: path.dataset.path })).then(ok => ok || toast('Non trovato: ' + path.dataset.path)); return }
    const tb = t.closest('[data-tbl]')
    if (tb) {
      const table = tb.closest('.table').querySelector('table')
      if (tb.dataset.tbl === 'csv') { native('copy', { text: toCSV(table) }); flash(tb, 'Copiata ✓') }
      else openViewer(table.cloneNode(true), 'table')
      return
    }

    const mer = t.closest('.mermaid:not(.err)'); if (mer && !t.closest('#viewer')) { openViewer(mer.querySelector('svg').cloneNode(true), 'diagram'); return }

    const img = t.closest('#doc img'); if (img) { openGallery(img); return }
    if (t.closest('#lightbox')) { if (t.closest('.lb-nav')) return; $('#lightbox').classList.remove('on'); return }
    if (t.closest('#viewer') && (t.id === 'viewer' || t.closest('.v-close'))) { $('#viewer').classList.remove('on'); return }

    // With <base> set, "#x" would resolve to another URL: scroll in place instead.
    const a = t.closest('a[href^="#"]')
    if (a) {
      e.preventDefault()
      const target = document.getElementById(decodeURIComponent(a.getAttribute('href').slice(1)))
      target?.closest('.sec')?.classList.remove('folded')
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  })

  // Footnote previews and Markdown-link previews.
  let peekT
  document.addEventListener('mouseover', e => {
    const ref = e.target.closest('.footnote-ref a')
    if (ref) {
      const note = document.getElementById(ref.getAttribute('href').slice(1))
      if (note) showPop(ref, note.innerHTML.replace(/<a[^>]*class="footnote-backref"[^>]*>.*?<\/a>/g, ''))
      return
    }
    const link = e.target.closest('a.mdlink')
    if (link) {
      clearTimeout(peekT)
      peekT = setTimeout(async () => {
        const text = await native('read', { path: link.href.split('#')[0] })
        if (text == null || !link.matches(':hover')) return
        const body = text.replace(/^---[\s\S]*?---\s*/, '').slice(0, 1400)
        showPop(link, `<div class="peek">${md.render(body)}</div><div class="peek-ft">${esc(decodeURIComponent(link.getAttribute('href')))} · clic per aprire, ⌘clic in una nuova finestra</div>`, true)
      }, 380)
    }
  })
  document.addEventListener('mouseout', e => { if (e.target.closest('.footnote-ref a, a.mdlink')) { clearTimeout(peekT); $('#pop').classList.remove('on') } })
}
function flash(el, txt) { const o = el.textContent; el.textContent = txt; setTimeout(() => (el.textContent = o), 1400) }
function showPop(anchor, inner, wide) {
  const pop = $('#pop'), r = anchor.getBoundingClientRect()
  pop.innerHTML = inner; pop.classList.toggle('wide', !!wide)
  const w = wide ? 420 : 340
  pop.style.left = Math.max(12, Math.min(r.left - w / 2 + r.width / 2, innerWidth - w - 12)) + 'px'
  pop.style.top = (r.bottom + 10) + 'px'
  pop.classList.add('on')
}

// ---------- Tables: sort, CSV ----------
const numVal = s => parseFloat(s.replace(/[^\d,.\-−]/g, '').replace('−', '-').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'))
function sortTable(th) {
  const table = th.closest('table'), body = table.tBodies[0], c = th.cellIndex
  const dir = th.dataset.dir === 'asc' ? 'desc' : 'asc'
  table.querySelectorAll('th').forEach(x => delete x.dataset.dir); th.dataset.dir = dir
  const rows = [...body.rows], num = th.classList.contains('num')
  rows.forEach((r, i) => r.dataset.orig ??= i)
  rows.sort((a, b) => {
    const x = a.cells[c]?.textContent.trim() || '', y = b.cells[c]?.textContent.trim() || ''
    const v = num ? (numVal(x) || 0) - (numVal(y) || 0) : x.localeCompare(y, 'it', { numeric: true })
    return dir === 'asc' ? v : -v
  })
  // Rows glide from their old place to the new one.
  const before = new Map([...body.rows].map(r => [r, r.getBoundingClientRect().top]))
  rows.forEach(r => body.appendChild(r))
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  rows.forEach(r => { const d = before.get(r) - r.getBoundingClientRect().top; if (d) r.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 520, easing: 'cubic-bezier(.2,.8,.2,1)' }) })
}
const toCSV = t => [...t.rows].map(r => [...r.cells].map(c => { const v = c.innerText.trim(); return /[",;\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v }).join(',')).join('\n')

// ---------- Full-window viewer: tables and diagrams (drag to move, scroll to zoom) ----------
function openViewer(node, kind) {
  const v = $('#viewer'), stage = v.querySelector('.v-stage')
  stage.innerHTML = ''; stage.appendChild(node); v.dataset.kind = kind
  let s = 1, x = 0, y = 0
  const apply = () => { if (kind === 'diagram') node.style.transform = `translate(${x}px,${y}px) scale(${s})` }
  node.style.transformOrigin = 'center'; apply()
  v.onwheel = kind === 'diagram' ? e => { e.preventDefault(); s = Math.min(6, Math.max(.4, s * (e.deltaY < 0 ? 1.08 : .93))); apply() } : null
  v.onpointerdown = kind === 'diagram' ? e => {
    if (e.target.closest('.v-close')) return
    const sx = e.clientX - x, sy = e.clientY - y
    const mv = ev => { x = ev.clientX - sx; y = ev.clientY - sy; apply() }
    addEventListener('pointermove', mv); addEventListener('pointerup', () => removeEventListener('pointermove', mv), { once: true })
  } : null
  v.classList.add('on')
}

// ---------- Image gallery ----------
function openGallery(img) {
  const imgs = $$('#doc img'), lb = $('#lightbox')
  let i = imgs.indexOf(img)
  const show = () => { lb.querySelector('img').src = imgs[i].src; lb.querySelector('.lb-cap').textContent = imgs[i].title || imgs[i].alt || ''; lb.querySelector('.lb-n').textContent = imgs.length > 1 ? `${i + 1} / ${imgs.length}` : '' }
  lb.querySelectorAll('.lb-nav').forEach(b => b.onclick = () => { i = (i + +b.dataset.d + imgs.length) % imgs.length; show() })
  lb.classList.toggle('multi', imgs.length > 1)
  show(); lb.classList.add('on')
}

// ---------- Find in page (⌘F / ⌘G) ----------
let hits = [], at = -1
const hlAll = new Highlight(), hlCur = new Highlight()
function finder() {
  CSS.highlights.set('find', hlAll); CSS.highlights.set('find-cur', hlCur)
  const input = $('#find input')
  input.addEventListener('input', search)
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); findNext(e.shiftKey) }
    if (e.key === 'Escape') closeFind()
  })
}
function openFind(q) { const i = $('#find input'); $('#find').classList.add('on'); if (q) i.value = q; i.focus(); i.select(); if (i.value) search() }
function closeFind() { $('#find').classList.remove('on'); hlAll.clear(); hlCur.clear(); $('#find input').blur() }
function search() {
  hlAll.clear(); hlCur.clear(); hits = []; at = -1
  const q = $('#find input').value.toLowerCase()
  if (q) {
    const w = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT)
    for (let n; (n = w.nextNode());) {
      const s = n.data.toLowerCase()
      for (let i = s.indexOf(q); i >= 0; i = s.indexOf(q, i + q.length)) { const r = new Range(); r.setStart(n, i); r.setEnd(n, i + q.length); hits.push(r); hlAll.add(r) }
    }
  }
  $('#find .n').textContent = q ? (hits.length ? `${hits.length}` : 'nessuno') : ''
  if (hits.length) findNext(false)
}
function findNext(back) {
  if (!hits.length) return
  at = (at + (back ? -1 : 1) + hits.length) % hits.length
  hlCur.clear(); hlCur.add(hits[at])
  $('#find .n').textContent = `${at + 1} di ${hits.length}`
  hits[at].startContainer.parentElement.closest('.sec')?.classList.remove('folded')
  const r = hits[at].getBoundingClientRect()
  scroller.scrollBy({ top: r.top - innerHeight / 3, behavior: 'smooth' })
}
ui.findNext = findNext
window.leggioFind = openFind // the app calls this after opening a palette search hit

// ---------- Keys without modifiers ----------
function keys() {
  addEventListener('keydown', e => {
    if (e.target.closest('input') || e.metaKey || e.ctrlKey || e.altKey) return
    const hs = $$('#doc h2, #doc h3')
    const cur = hs.findIndex(h => h.getBoundingClientRect().top > 80)
    if (e.key === 'j' || e.key === 'k') {
      const i = e.key === 'j' ? (cur < 0 ? hs.length - 1 : cur) : Math.max(0, (cur < 0 ? hs.length : cur) - 2)
      hs[i]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    if (e.key === 'Escape') { closePops(); closePalette(); closeFind(); stopSpeaking(); $('#lightbox').classList.remove('on'); $('#viewer').classList.remove('on'); html.classList.remove('focus'); $('#d-focus').classList.remove('on') }
    if (e.key === 'ArrowLeft' && $('#lightbox.on.multi')) $('.lb-nav[data-d="-1"]').click()
    if (e.key === 'ArrowRight' && $('#lightbox.on.multi')) $('.lb-nav[data-d="1"]').click()
  })
}

// ---------- Small polish: hover tips on the dock ----------
function reading() {
  const tip = $('#tip')
  document.addEventListener('mouseover', e => {
    const b = e.target.closest('#dock [data-tip]')
    if (!b) return tip.classList.remove('on')
    const r = b.getBoundingClientRect()
    tip.textContent = b.dataset.tip
    tip.style.left = r.left + r.width / 2 + 'px'; tip.style.top = r.top - 10 + 'px'
    tip.classList.add('on')
  })
}
