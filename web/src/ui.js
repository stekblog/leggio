// Everything you click or press: dock, sidebar, ⌘K palette, popovers, reading tools.
import { createElement, PanelLeft, Search, Type, Focus, ArrowLeft, ArrowRight, SquarePen, Minus, Plus, FileText, Hash, Sparkles, CornerDownLeft } from 'lucide'
import { initWrite } from './write.js'
import { toggleWriting, writingCmd } from './editor.js'
import { initChat, toggleChat } from './chat.js'
import { state, pref, setPref, native, esc, md, refreshLook, setTheme, scroller, BACKDROPS, THEMES, fieldColors } from './main.js'
import { t, lang } from './i18n.js'

const $ = s => document.querySelector(s)
const $$ = s => [...document.querySelectorAll(s)]
export const icon = (node, size = 17) => { const e = createElement(node); e.setAttribute('width', size); e.setAttribute('height', size); e.setAttribute('stroke-width', 1.7); return e.outerHTML }
const html = document.documentElement
const doc = $('#doc')

export const ui = { rendered() {}, themeChanged() {}, cmd() {}, toast() {}, findNext() {} }

export function initUI() {
  dock(); sidebar(); palette(); popovers(); reading(); clicks(); finder(); keys(); initWrite(); initChat()
  scroller.addEventListener('scroll', onScroll, { passive: true })
  addEventListener('resize', onScroll)
  // While the window is being resized, nothing eases after it (dock, panels): the layout follows the edge directly.
  let resizeT
  addEventListener('resize', () => { html.classList.add('resizing'); clearTimeout(resizeT); resizeT = setTimeout(() => html.classList.remove('resizing'), 160) })
  ui.rendered = ({ fresh, canBack, canForward }) => {
    $('#d-back').hidden = !canBack; $('#d-fwd').hidden = !canForward
    $('#d-hist').hidden = !canBack && !canForward
    buildOutline(); if (fresh) loadFiles()
    html.classList.toggle('side', pref('sidebar', true))
    onScroll()
    scroller.focus({ preventScroll: true })
  }
  ui.themeChanged = () => {
    $$('#pop-look [data-theme]').forEach(b => b.classList.toggle('sel', b.dataset.theme === pref('theme', 'grafite')))
    $$('#pop-look [data-wide]').forEach(b => b.classList.toggle('sel', (b.dataset.wide === '1') === pref('wide', true)))
    $('#motion').classList.toggle('on', pref('motion', true))
    const acc = pref('accent', '')
    $('#pop-look [data-acc]').classList.toggle('sel', !acc)
    placeKnob(acc || getComputedStyle(html).getPropertyValue('--accent').trim())
    $$('#pop-look [data-tb]').forEach(b => b.classList.toggle('sel', b.dataset.tb === pref('tables', 'scheda')))
    $$('#pop-look [data-bd]').forEach(b => b.classList.toggle('sel', b.dataset.bd === pref('backdrop', 'grafite')))
    $$('#pop-look [data-lang]').forEach(b => b.classList.toggle('sel', b.dataset.lang === lang))
  }
  ui.cmd = name => writingCmd(name) || COMMANDS[name]?.run()
}

// Layout changes that move the text column (sidebar, chat) jump once, then the page glides from where it was (FLIP):
// one transform on the compositor instead of the text reflowing frame by frame.
export function slidePage(change) {
  const page = $('.page'), x0 = $('.head').getBoundingClientRect().left
  change()
  page.classList.remove('slide'); page.style.transform = `translateX(${x0 - $('.head').getBoundingClientRect().left}px)`
  page.offsetWidth; page.classList.add('slide'); page.style.transform = ''
}

// ---------- Commands (menu, dock, palette and keys all land here) ----------
const COMMANDS = {
  palette: { label: t('Cerca ovunque'), key: '⌘K', run: () => openPalette() },
  sidebar: { label: t('Mostra o nascondi la barra laterale'), key: '⌘B', run: () => {
    // Narrow window: the sidebar floats over the text and closes on its own, the saved choice stays.
    if (innerWidth <= 1020) return html.classList.toggle('peek')
    slidePage(() => { setPref('sidebar', !pref('sidebar', true)); html.classList.toggle('side', pref('sidebar', true)) })
  } },
  look: { label: t('Aspetto e dimensione del testo'), run: () => togglePop('look') },
  focus: { label: t('Modalità concentrazione'), key: '⌘⇧F', run: () => { html.classList.toggle('focus'); $('#d-focus').classList.toggle('on', html.classList.contains('focus')); onScroll() } },
  dark: { label: t('Tema Grafite'), run: () => setTheme('grafite') },
  light: { label: t('Tema Foglio bianco'), run: () => setTheme('bianco') },
  wide: { label: t('Righe più larghe o più strette'), run: () => { setPref('wide', !pref('wide', true)); refreshLook() } },
  backdrop: { label: t('Cambia sfondo'), run: () => { const k = Object.keys(BACKDROPS); setPref('backdrop', k[(k.indexOf(pref('backdrop', 'grafite')) + 1) % k.length]); refreshLook(); toast(t('Sfondo: {name}', { name: BACKDROPS[pref('backdrop')].name })) } },
  motion: { label: t('Sfondo in movimento sì o no'), run: () => { setPref('motion', !pref('motion', true)); refreshLook() } },
  edit: { label: t('Scrivi'), key: '⌘E', run: () => toggleWriting() },
  chat: { label: t("Chat con l'IA"), key: '⌘J', run: () => toggleChat() },
  editElsewhere: { label: t('Apri in un altro editor'), run: () => native('edit') },
  reveal: { label: t('Mostra nel Finder'), key: '⌘⇧R', run: () => native('reveal') },
  back: { label: t('Indietro'), key: '⌘[', run: () => native('back') },
  forward: { label: t('Avanti'), key: '⌘]', run: () => native('forward') },
  top: { label: t("Torna all'inizio"), run: () => glide(0) },
  find: { label: t('Cerca nella pagina'), key: '⌘F', run: () => openFind() },
  print: { label: t('Stampa o salva in PDF'), key: '⌘P', run: () => native('print') },
  foldAll: { label: t('Chiudi tutte le sezioni'), run: () => $$('.sec').forEach(s => s.classList.add('folded')) },
  unfoldAll: { label: t('Apri tutte le sezioni'), run: () => $$('.sec').forEach(s => s.classList.remove('folded')) },
}
// ---------- Dock ----------
function dock() {
  const b = (id, ic, tip, cmd) => `<button id="${id}" data-cmd="${cmd}" data-tip="${tip}" type="button">${icon(ic)}</button>`
  $('#dock').innerHTML =
    b('d-side', PanelLeft, t('Barra laterale') + '  ⌘B', 'sidebar') +
    b('d-pal', Search, t('Cerca ovunque') + '  ⌘K', 'palette') +
    b('d-look', Type, t('Aspetto e testo'), 'look') +
    b('d-chat', Sparkles, t("Chat con l'IA") + '  ⌘J', 'chat') +
    b('d-focus', Focus, t('Concentrazione') + '  ⌘⇧F', 'focus') +
    '<span id="d-hist"><span class="sep"></span>' + b('d-back', ArrowLeft, t('Indietro') + '  ⌘[', 'back') + b('d-fwd', ArrowRight, t('Avanti') + '  ⌘]', 'forward') + '</span>' +
    '<span class="sep"></span>' + b('d-edit', SquarePen, t('Scrivi') + '  ⌘E', 'edit') +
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
    <div class="tabs"><button data-tab="outline" class="sel" type="button">${t('Indice')}</button><button data-tab="files" type="button">${t('Cartella')}</button></div>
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
// ---------- Index as a map: one station per heading, filled up to where you are ----------
const TAGS = { fatto: '#6fcf97', 'da rivedere': '#f2c94c', importante: '#f28fad', dubbio: '#7ab8ff' }
const headText = h => h.textContent.replace(/^\d{2}/, '').trim()
const fileTags = () => (pref('tags', {})[state.path] || {})

function buildOutline() {
  const hs = $$('#doc h2, #doc h3'), tags = fileTags()
  if (!hs.length) { $('#outline').innerHTML = `<p class="empty">${t('Nessun titolo in questo file.')}</p>`; return }
  let n = 0, html_ = '', open = false
  const tag = h => tags[h.id] ? `<span class="tag" style="--c:${TAGS[tags[h.id]]}">${t(tags[h.id])}</span>` : ''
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
  $('#outline').innerHTML = `
    <div class="where"><svg viewBox="0 0 38 38"><circle cx="19" cy="19" r="17.5" class="ticks" pathLength="100"/><circle cx="19" cy="19" r="13" class="ring-bg"/><circle cx="19" cy="19" r="13" class="ring" id="o-ring" pathLength="100"/></svg>
      <div><b id="o-cur"></b><span id="o-sub"></span></div></div>
    <div class="map"><svg id="o-map"></svg>${html_}</div>
    ${Object.keys(tags).length ? '' : `<p class="hint">${t("Clic destro su un capitolo per dargli un'etichetta")}</p>`}`
  heads = hs; lastK = -1; countWords()
  requestAnimationFrame(drawMap)
}
// Words left from each heading to the end, counted on the rendered text (what you actually read).
let heads = [], wordsFrom = [], total = 0, lastK = -1
function countWords() {
  const r = document.createRange(), n = s => (s.match(/\S+/g) || []).length
  r.selectNodeContents(doc); total = n(r.toString())
  wordsFrom = heads.map(h => { r.setStartBefore(h); return n(r.toString()) })
}

function drawMap() {
  const map = $('#o-map'); if (!map || !map.parentNode.offsetParent) return
  const box = map.parentNode.getBoundingClientRect(), rows = $$('#outline .r')
  const y = rows.map(r => { const b = r.getBoundingClientRect(); return b.top - box.top + b.height / 2 })
  const x = 8, last = y[y.length - 1]
  map.setAttribute('height', last + 8)
  let s = `<line x1="${x}" y1="${y[0]}" x2="${x}" y2="${last}" class="m-rail"/><line x1="${x}" y1="${y[0]}" x2="${x}" y2="${y[0]}" class="m-fill" id="o-fill"/>`
  s += rows.map((r, i) => `<circle cx="${x}" cy="${y[i]}" r="${r.classList.contains('h3') ? 1.75 : 3}" class="st" data-i="${i}"/>`).join('')
  map.innerHTML = s
  map.ys = y; lastK = -1
  onScroll()
}

function updateOutline(k, f, left, done, ahead) {
  const rows = $$('#outline .r'); if (!rows.length) return
  if (k !== lastK) {
    lastK = k
    rows.forEach((a, i) => { a.classList.toggle('on', i === k); a.classList.toggle('read', i < k) })
    $$('#o-map .st').forEach((c, i) => { c.classList.toggle('on', i === k); c.classList.toggle('read', i < k); c.setAttribute('r', i === k ? 3.5 : rows[i].classList.contains('h3') ? 1.75 : 3) })
    const h2s = $$('#outline .r.h2'), cur = rows[k], chap = cur.classList.contains('h2') ? cur : cur.parentNode.previousElementSibling
    $('#o-cur').textContent = cur.querySelector('.t').textContent
    $('#o-cur').dataset.ch = h2s.indexOf(chap) + 1 ? t('capitolo {a} di {b}', { a: h2s.indexOf(chap) + 1, b: h2s.length }) : ''
  }
  // the fill glides between stations as you read, instead of jumping from one to the next
  const ys = $('#o-map')?.ys; if (ys) $('#o-fill')?.setAttribute('y2', ys[k] + (ys[k + 1] != null ? f * (ys[k + 1] - ys[k]) : 0))
  const sub = [$('#o-cur').dataset.ch, done && t('finito')].filter(Boolean).join(' · ')
  if ($('#o-sub').textContent !== sub) $('#o-sub').textContent = sub
  $('#o-ring').style.strokeDasharray = `${done ? 100 : Math.max(1, total ? 100 - ahead / total * 100 : 0)} 100`
}

// Right click on a chapter: pick a label (saved per file, the .md is never touched).
function tagMenu(e) {
  const r = e.target.closest('#outline .r'); if (!r) return
  e.preventDefault()
  const id = r.getAttribute('href').slice(1), now = fileTags()[id]
  const m = $('#tagmenu')
  m.innerHTML = Object.entries(TAGS).map(([k, c]) => `<button data-tag="${k}" class="${k === now ? 'sel' : ''}"><i style="background:${c}"></i>${t(k)}</button>`).join('') +
    (now ? `<button data-tag="">${t('Togli etichetta')}</button>` : '')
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
  const ago = ms => { const m = (Date.now() - ms) / 60000; return m < 60 ? Math.max(1, Math.round(m)) + ' min' : m < 1440 ? Math.round(m / 60) + ' h' : t('{n} g', { n: Math.round(m / 1440) }) }
  $('#files').innerHTML = files.length ? files.map(f =>
    `<a class="file${f.current ? ' cur' : ''}" data-open="${esc(f.path)}" href="#">${icon(FileText, 14)}<span>${esc(f.name.replace(/\.(md|markdown)$/i, ''))}</span><small>${ago(f.modified)}</small></a>`).join('')
    : `<p class="empty">${t('Solo questo file qui.')}</p>`
  state.files = files
}

// ---------- Scroll: progress, outline, time left, saved position, focus ----------
// All the work happens once per frame, reading positions first and writing after (no layout thrash).
let saveT, ticking = false
function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(frame) } }
function frame() {
  ticking = false
  const line = innerHeight * .3, tops = heads.map(h => h.getBoundingClientRect().top)
  const end = doc.getBoundingClientRect().bottom
  const done = scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 4
  let k = 0
  tops.forEach((t, i) => { if (t < line) k = i })
  const next = tops[k + 1] ?? end, f = tops.length && tops[k] < line ? Math.min(1, Math.max(0, (line - tops[k]) / (next - tops[k] || 1))) : 0
  // words still ahead: those from the next heading on, plus the unread part of this section
  const ahead = !tops.length || tops[0] >= line ? total : wordsFrom[k] - f * (wordsFrom[k] - (wordsFrom[k + 1] ?? 0))
  const left = Math.max(1, Math.ceil(ahead / 200)) // ~200 words a minute, a calm reading pace
  updateOutline(k, f, left, done, ahead)
  $('#d-left').innerHTML = done ? '✓ ' + t('finito') : `<b>${left}</b> min`
  dockVisibility()
  if (html.classList.contains('focus')) markCurrent()
  clearTimeout(saveT); saveT = setTimeout(() => native('scroll', { y: scroller.scrollTop }), 400)
}

// Programmatic scrolls ease in and out like a camera move; a wheel or trackpad touch takes over at once.
let glideRaf = 0
function glide(top) {
  cancelAnimationFrame(glideRaf)
  const from = scroller.scrollTop, to = Math.max(0, Math.min(top, scroller.scrollHeight - scroller.clientHeight)), d = to - from
  if (Math.abs(d) < 2) return
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { scroller.scrollTop = to; return }
  const dur = Math.min(1100, 380 + Math.sqrt(Math.abs(d)) * 9)
  let t0 // first frame's own clock, so the move starts exactly when it can be drawn
  const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
  const step = now => { t0 ??= now; const t = Math.min(1, (now - t0) / dur); scroller.scrollTop = from + d * ease(t); if (t < 1) glideRaf = requestAnimationFrame(step) }
  glideRaf = requestAnimationFrame(step)
}
// A jump from the search lights up where it landed for a moment.
const glow = el => { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash') }
const glideTo = el => glide(scroller.scrollTop + el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 40)
addEventListener('wheel', () => cancelAnimationFrame(glideRaf), { passive: true })
addEventListener('keydown', () => cancelAnimationFrame(glideRaf))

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
  $('#palette').innerHTML = `<div class="pal-box"><div class="pal-in">${icon(Search, 18)}<input placeholder="${t('Vai a una sezione, apri un file, cerca nei file, cambia tema…')}" spellcheck="false"><kbd>esc</kbd></div><div class="pal-list"></div><div class="pal-ft"><span>${icon(CornerDownLeft, 12)} ${t('apri')}</span><span>↑↓ ${t('scegli')}</span><span>${t('tre lettere cercano dentro tutti i file della cartella')}</span></div></div>`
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
  const heads = $$('#doc h2, #doc h3').map(h => ({ group: t('Sezioni'), icon: Hash, label: h.textContent.replace(/^\d{2}/, ''), go: () => { glideTo(h); glow(h) } }))
  const files = (state.files || []).filter(x => !x.current).map(x => ({ group: t('File nella cartella'), icon: FileText, label: x.name, go: () => native('open', { path: x.path }) }))
  const acts = Object.entries(COMMANDS).filter(([k]) => !['palette', 'find'].includes(k)).map(([k, c]) => ({ group: t('Azioni'), icon: Sparkles, label: c.label, hint: c.key, go: () => setTimeout(() => c.run(), 30) }))
  palItems = [...heads, ...files, ...acts].filter(x => match(x.label))
  paintPal()
  clearTimeout(searchT)
  if (f.length >= 3) searchT = setTimeout(async () => {
    const res = await native('search', { q: q.trim() }) || []
    if (fold($('#palette input').value.trim()) !== f) return
    palItems = palItems.filter(x => x.group !== t('Nei file')).concat(res.map(r => ({ group: t('Nei file'), icon: FileText, label: r.text, hint: `${r.name}:${r.line}`, q, go: () => native('open', { path: r.path, find: q.trim() }) })))
    paintPal()
  }, 180)
}
function paintPal() {
  let g = ''
  $('.pal-list').innerHTML = palItems.length ? palItems.slice(0, 60).map((x, i) => {
    const head = x.group !== g ? `<div class="pal-g">${(g = x.group)}</div>` : ''
    const label = x.q ? esc(x.label).replace(new RegExp(esc(x.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), m => `<mark>${m}</mark>`) : esc(x.label)
    return `${head}<div class="pal-i${i === palAt ? ' on' : ''}" data-i="${i}">${icon(x.icon, 15)}<span>${label}</span>${x.hint ? `<small>${esc(x.hint)}</small>` : ''}</div>`
  }).join('') : `<div class="pal-empty">${t('Niente da mostrare')}</div>`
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
    <div class="pop-h">${t('Tema')}</div>
    <div class="swatches four">${Object.entries(THEMES).map(themeSw).join('')}</div>
    <div class="pop-h">${t('Colore')}</div>
    <div class="wheel-row"><div id="wheel" title="${t('Trascina per scegliere il colore')}"><i></i></div><button data-acc="" type="button" title="${t('Quello scelto dal testo')}">Auto</button></div>
    <div class="pop-h">${t('Sfondo intorno')}</div>
    <div class="swatches">${Object.entries(BACKDROPS).map(fieldSw).join('')}</div>
    <div class="pop-h">${t('Dimensione del testo')}</div>
    <div class="seg"><button data-size="-1" type="button">${icon(Minus, 14)}</button><span id="size-lbl">100%</span><button data-size="1" type="button">${icon(Plus, 14)}</button></div>
    <div class="pop-h">${t('Tabelle')}</div>
    <div class="seg"><button data-tb="scheda" type="button">${t('Scheda')}</button><button data-tb="righe" type="button">${t('Righe|tabelle')}</button><button data-tb="rivista" type="button">${t('Rivista')}</button></div>
    <div class="pop-h">${t('Righe')}</div>
    <div class="seg two"><button data-wide="0" type="button">${t('Comode')}</button><button data-wide="1" type="button">${t('Larghe')}</button></div>
    <div class="pop-h">${t('Lingua / Language')}</div>
    <div class="seg two"><button data-lang="en" type="button">English</button><button data-lang="it" type="button">Italiano</button></div>
    <button id="motion" class="toggle" data-cmd="motion" type="button"><span>${t('Sfondo in movimento')}</span><i></i></button>`
  // Colour wheel: angle = hue (red at the top, clockwise), distance from the centre = saturation. Live while dragging, saved on release.
  const wheel = $('#wheel'), pick = e => {
    const b = wheel.getBoundingClientRect(), R = b.width / 2, dx = e.clientX - b.left - R, dy = e.clientY - b.top - R
    const c = hsv2hex((Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360, Math.min(1, Math.hypot(dx, dy) / R))
    html.style.setProperty('--accent', c); placeKnob(c); return c
  }
  wheel.addEventListener('pointerdown', e => { wheel.setPointerCapture(e.pointerId); pick(e) })
  wheel.addEventListener('pointermove', e => { if (wheel.hasPointerCapture(e.pointerId)) pick(e) })
  wheel.addEventListener('pointerup', e => { setPref('accent', pick(e)); refreshLook(); ui.themeChanged() })
  $('#pop-look').addEventListener('click', async e => {
    const ac = e.target.closest('[data-acc]')
    if (ac) { setPref('accent', ac.dataset.acc); refreshLook() }
    const m = e.target.closest('[data-theme]'), s = e.target.closest('[data-size]'), w = e.target.closest('[data-wide]'), bd = e.target.closest('[data-bd]')
    if (m) setTheme(m.dataset.theme)
    if (bd) { setPref('backdrop', bd.dataset.bd); refreshLook() }
    if (s) { const z = await native('zoom', { step: +s.dataset.size }); if (z) $('#size-lbl').textContent = Math.round(z * 100) + '%' }
    if (w) { setPref('wide', w.dataset.wide === '1'); refreshLook() }
    const tb = e.target.closest('[data-tb]'); if (tb) { setPref('tables', tb.dataset.tb); refreshLook() }
    const lg = e.target.closest('[data-lang]'); if (lg && lg.dataset.lang !== lang) native('lang', { lang: lg.dataset.lang })   // the app reloads every window
    ui.themeChanged()
  })
}
const hsv2hex = (h, s) => '#' + [5, 3, 1].map(n => { const k = (n + h / 60) % 6; return Math.round(255 * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0') }).join('')
function placeKnob(hex) {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex); if (!m) return
  const [r, g, b] = m.slice(1).map(x => parseInt(x, 16) / 255), mx = Math.max(r, g, b), d = mx - Math.min(r, g, b), s = mx ? d / mx : 0
  const h = !d ? 0 : mx === r ? 60 * (((g - b) / d + 6) % 6) : mx === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4), a = h * Math.PI / 180
  const k = $('#wheel i'); k.style.left = 50 + 50 * s * Math.sin(a) + '%'; k.style.top = 50 - 50 * s * Math.cos(a) + '%'; k.style.background = hex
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
function closePops() { $$('.pop.on').forEach(p => p.classList.remove('on')); $$('#dock button.on:not(#d-focus)').forEach(b => b.classList.remove('on')) }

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
    const el = e.target
    const cmd = el.closest('[data-cmd]'); if (cmd) { COMMANDS[cmd.dataset.cmd].run(); return }
    if (!el.closest('.pop') && !el.closest('#dock')) closePops()
    if (!el.closest('#side') && !el.closest('#dock')) html.classList.remove('peek')

    const open = el.closest('[data-open]'); if (open) { e.preventDefault(); native('open', { path: open.dataset.open }); return }

    const copy = el.closest('.copy')
    if (copy) { native('copy', { text: [...copy.closest('.code').querySelectorAll('.ln')].map(l => l.textContent).join('\n') }); flash(copy, t('Copiato ✓')); return }
    const wrap = el.closest('.wrap'); if (wrap) { wrap.closest('.code').classList.toggle('wrapped'); wrap.classList.toggle('on'); return }

    const fold = el.closest('.fold'); if (fold) { fold.closest('.sec').classList.toggle('folded'); return }

    const th = el.closest('th.sortable'); if (th) { sortTable(th); return }
    const path = el.closest('.path')
    if (path) { Promise.resolve(native('finder', { path: path.dataset.path })).then(ok => ok || toast(t('Non trovato: {path}', { path: path.dataset.path }))); return }
    const tb = el.closest('[data-tbl]')
    if (tb) {
      const table = tb.closest('.table').querySelector('table')
      if (tb.dataset.tbl === 'csv') { native('copy', { text: toCSV(table) }); flash(tb, t('Copiata ✓')) }
      else openViewer(table.cloneNode(true), 'table')
      return
    }

    const mer = el.closest('.mermaid:not(.err)'); if (mer && !el.closest('#viewer')) { openViewer(mer.querySelector('svg').cloneNode(true), 'diagram'); return }

    const img = el.closest('#doc img'); if (img) { openGallery(img); return }
    if (el.closest('#lightbox')) { if (el.closest('.lb-nav')) return; $('#lightbox').classList.remove('on'); return }
    if (el.closest('#viewer') && (el.id === 'viewer' || el.closest('.v-close'))) { $('#viewer').classList.remove('on'); return }

    // With <base> set, "#x" would resolve to another URL: scroll in place instead.
    const a = el.closest('a[href^="#"]')
    if (a) {
      e.preventDefault()
      const target = document.getElementById(decodeURIComponent(a.getAttribute('href').slice(1)))
      target?.closest('.sec')?.classList.remove('folded')
      if (target) glideTo(target)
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
        showPop(link, `<div class="peek">${md.render(body)}</div><div class="peek-ft">${esc(decodeURIComponent(link.getAttribute('href')))} · ${t('clic per aprire, ⌘clic in una nuova finestra')}</div>`, true)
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
// Hits are wrapped in <span class="find-hit">: WebKit's CSS highlight API leaves text inside lists and quotes unpainted.
let hits = [], at = -1
function finder() {
  const input = $('#find input')
  input.placeholder = t('Cerca nella pagina'); $('#viewer .v-close').textContent = t('Chiudi') + '  esc'
  input.addEventListener('input', search)
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); findNext(e.shiftKey) }
    if (e.key === 'Escape') closeFind()
  })
}
function openFind(q) { const i = $('#find input'); $('#find').classList.add('on'); if (q) i.value = q; i.focus(); i.select(); if (i.value) search() }
function closeFind() { $('#find').classList.remove('on'); clearHits(); $('#find input').blur() }
function clearHits() {
  for (const h of hits) { const p = h.parentNode; if (!p) continue; h.replaceWith(...h.childNodes); p.normalize() }
  hits = []; at = -1
}
function search() {
  clearHits()
  const q = $('#find input').value.toLowerCase()
  if (q) {
    const found = []
    const w = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT)
    for (let n; (n = w.nextNode());) {
      const s = n.data.toLowerCase()
      for (let i = s.indexOf(q); i >= 0; i = s.indexOf(q, i + q.length)) found.push([n, i])
    }
    // Wrap from the last hit backwards so the offsets of earlier hits in the same text node stay right.
    for (const [n, i] of found.reverse()) {
      const r = new Range(); r.setStart(n, i); r.setEnd(n, i + q.length)
      const m = document.createElement('span'); m.className = 'find-hit'; r.surroundContents(m); hits.unshift(m)
    }
  }
  $('#find .n').textContent = q ? (hits.length ? `${hits.length}` : t('nessuno')) : ''
  if (hits.length) findNext(false)
}
function findNext(back) {
  if (!hits.length) return
  hits[at]?.classList.remove('cur')
  at = (at + (back ? -1 : 1) + hits.length) % hits.length
  hits[at].classList.add('cur')
  $('#find .n').textContent = t('{a} di {b}', { a: at + 1, b: hits.length })
  hits[at].closest('.sec')?.classList.remove('folded')
  const r = hits[at].getBoundingClientRect()
  glide(scroller.scrollTop + r.top - innerHeight / 3)
}
ui.findNext = findNext
window.leggioFind = openFind // the app calls this after opening a palette search hit

// ---------- Keys without modifiers ----------
function keys() {
  // Windows and Linux have no menu bar on the window: the page takes the Ctrl shortcuts the Mac menu gives.
  if (!/Mac/.test(navigator.platform)) addEventListener('keydown', e => {
    if (!e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
    const k = e.key.toLowerCase(), page = { b: 'sidebar', k: 'palette', e: 'edit', j: 'chat', f: e.shiftKey ? 'focus' : 'find' }[k]
    const app = { o: 'openDialog', p: 'print', '[': 'back', ']': 'forward' }[k]
    if (page) ui.cmd(page)
    else if (app) native(app)
    else if (k === 'g') ui.findNext(e.shiftKey)
    else if (k === '+' || k === '=' || k === '-') native('zoom', { step: k === '-' ? -1 : 1 })
    else if (k === '0') native('zoom', { reset: true })
    else return
    e.preventDefault()
  })
  // ⌘ / Ctrl-click on a link to another Markdown file: a new window.
  addEventListener('click', e => {
    const a = e.target.closest('#doc a[href]')
    if (!a || !(e.metaKey || e.ctrlKey) || !/\.(md|markdown|mdown|mkdn?)(#|$)/i.test(a.getAttribute('href'))) return
    e.preventDefault(); e.stopPropagation(); native('openWindow', { path: a.href.split('#')[0] })
  }, true)
  addEventListener('keydown', e => {
    if (e.target.closest('input, textarea, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return
    const hs = $$('#doc h2, #doc h3')
    const cur = hs.findIndex(h => h.getBoundingClientRect().top > 80)
    if (e.key === 'j' || e.key === 'k') {
      const i = e.key === 'j' ? (cur < 0 ? hs.length - 1 : cur) : Math.max(0, (cur < 0 ? hs.length : cur) - 2)
      if (hs[i]) glideTo(hs[i])
    }
    if (e.key === 'Escape') { closePops(); closePalette(); closeFind(); $('#lightbox').classList.remove('on'); $('#viewer').classList.remove('on'); html.classList.remove('focus'); $('#d-focus').classList.remove('on') }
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
