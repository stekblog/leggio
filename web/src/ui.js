// Everything you click or press: dock, sidebar, ⌘K palette, popovers, reading tools.
import { createElement, PanelLeft, Search, Palette, Type, Focus, AudioLines, ArrowLeft, ArrowRight, SquarePen, Check, Minus, Plus, FileText, Hash, Sparkles, CornerDownLeft } from 'lucide'
import { state, pref, setPref, native, esc, md, refreshTheme, refreshFont, currentTheme } from './main.js'
import { THEMES, FONTS } from './themes.js'

const $ = s => document.querySelector(s)
const $$ = s => [...document.querySelectorAll(s)]
const icon = (node, size = 17) => { const e = createElement(node); e.setAttribute('width', size); e.setAttribute('height', size); e.setAttribute('stroke-width', 1.7); return e.outerHTML }
const html = document.documentElement
const doc = $('#doc')

export const ui = { rendered() {}, themeChanged() {}, cmd() {}, toast() {}, findNext() {} }

export function initUI() {
  dock(); sidebar(); palette(); popovers(); reading(); clicks(); finder(); keys()
  addEventListener('scroll', onScroll, { passive: true })
  addEventListener('resize', onScroll)
  ui.rendered = ({ fresh, canBack, canForward }) => {
    $('#d-back').hidden = !canBack; $('#d-fwd').hidden = !canForward
    $('#d-hist').hidden = !canBack && !canForward
    buildOutline(); if (fresh) loadFiles()
    html.classList.toggle('side', pref('sidebar', true))
    stopSpeaking()
    onScroll()
  }
  ui.themeChanged = () => {
    const auto = pref('theme', 'auto') === 'auto'
    const n = $('#ctx-name'); if (n) n.textContent = THEMES[currentTheme()].name + (auto ? ' · dal testo' : '')
    $$('#pop-theme [data-theme]').forEach(b => b.classList.toggle('sel', b.dataset.theme === pref('theme', 'auto')))
    const autoLbl = $('#pop-theme [data-theme="auto"] small'); if (autoLbl) autoLbl.textContent = THEMES[state.context].name
    $('#motion').classList.toggle('on', pref('motion', true))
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
  theme: { label: 'Cambia tema', run: () => togglePop('theme') },
  font: { label: 'Cambia font e dimensione', run: () => togglePop('font') },
  focus: { label: 'Modalità concentrazione', key: '⌘⇧F', run: () => { html.classList.toggle('focus'); $('#d-focus').classList.toggle('on', html.classList.contains('focus')); onScroll() } },
  speak: { label: 'Leggi ad alta voce', key: '⌘⇧L', run: () => toggleSpeak() },
  nextTheme: { label: 'Tema successivo', key: '⌘T', run: () => cycle('theme', ['auto', ...Object.keys(THEMES)], refreshTheme) },
  nextFont: { label: 'Font successivo', key: '⌘⇧T', run: () => cycle('font', Object.keys(FONTS), refreshFont) },
  wide: { label: 'Righe più larghe o più strette', run: () => { setPref('wide', !pref('wide', false)); refreshFont() } },
  motion: { label: 'Sfondo animato sì o no', run: () => { setPref('motion', !pref('motion', true)); refreshTheme() } },
  edit: { label: "Apri nell'editor", key: '⌘E', run: () => native('edit') },
  reveal: { label: 'Mostra nel Finder', key: '⌘⇧R', run: () => native('reveal') },
  back: { label: 'Indietro', key: '⌘[', run: () => native('back') },
  forward: { label: 'Avanti', key: '⌘]', run: () => native('forward') },
  top: { label: "Torna all'inizio", run: () => scrollTo({ top: 0, behavior: 'smooth' }) },
  find: { label: 'Cerca nella pagina', key: '⌘F', run: () => openFind() },
  print: { label: 'Stampa o salva in PDF', key: '⌘P', run: () => native('print') },
  foldAll: { label: 'Chiudi tutte le sezioni', run: () => $$('.sec').forEach(s => s.classList.add('folded')) },
  unfoldAll: { label: 'Apri tutte le sezioni', run: () => $$('.sec').forEach(s => s.classList.remove('folded')) },
}
function cycle(key, list, after) {
  const i = list.indexOf(pref(key, list[0]))
  setPref(key, list[(i + 1) % list.length]); after()
  toast((key === 'theme' ? 'Tema: ' : 'Font: ') + (key === 'theme' ? (pref('theme') === 'auto' ? 'automatico' : THEMES[pref('theme')].name) : FONTS[pref('font')].name))
}

// ---------- Dock ----------
function dock() {
  const b = (id, ic, tip, cmd) => `<button id="${id}" data-cmd="${cmd}" data-tip="${tip}" type="button">${icon(ic)}</button>`
  $('#dock').innerHTML =
    b('d-side', PanelLeft, 'Barra laterale  ⌘B', 'sidebar') +
    b('d-pal', Search, 'Cerca ovunque  ⌘K', 'palette') +
    '<span class="sep"></span>' +
    b('d-theme', Palette, 'Tema', 'theme') +
    b('d-font', Type, 'Font e dimensione', 'font') +
    b('d-focus', Focus, 'Concentrazione  ⌘⇧F', 'focus') +
    b('d-speak', AudioLines, 'Leggi ad alta voce  ⌘⇧L', 'speak') +
    '<span id="d-hist"><span class="sep"></span>' + b('d-back', ArrowLeft, 'Indietro  ⌘[', 'back') + b('d-fwd', ArrowRight, 'Avanti  ⌘]', 'forward') + '</span>' +
    '<span class="sep"></span>' + b('d-edit', SquarePen, "Apri nell'editor  ⌘E", 'edit') +
    '<span id="d-left"></span>'
}
let lastY = 0
function dockVisibility() {
  const y = scrollY, d = $('#dock')
  if (y > lastY + 6 && y > 300 && !d.matches(':hover') && !$('.pop.on')) d.classList.add('away')
  else if (y < lastY - 6 || y < 300) d.classList.remove('away')
  lastY = y
}
addEventListener('mousemove', e => { if (e.clientY > innerHeight - 110) $('#dock').classList.remove('away') }, { passive: true })

// ---------- Sidebar: outline + files in the same folder ----------
function sidebar() {
  $('#side').innerHTML = `
    <div class="tabs"><button data-tab="outline" class="sel" type="button">Indice</button><button data-tab="files" type="button">Cartella</button></div>
    <div id="outline" class="pane"></div><div id="files" class="pane" hidden></div>
    <div class="side-ft"><div class="ring"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15.5"/><circle id="ring" cx="18" cy="18" r="15.5"/></svg></div><div><b id="left-min"></b><span id="left-pct"></span></div></div>`
  $$('#side .tabs button').forEach(t => t.onclick = () => {
    $$('#side .tabs button').forEach(x => x.classList.toggle('sel', x === t))
    $('#outline').hidden = t.dataset.tab !== 'outline'; $('#files').hidden = t.dataset.tab !== 'files'
  })
}
function buildOutline() {
  const hs = $$('#doc h2, #doc h3')
  $('#outline').innerHTML = hs.length ? '<div class="rail"><i id="rail-fill"></i></div>' + hs.map((h, i) =>
    `<a href="#${h.id}" data-i="${i}" class="${h.tagName.toLowerCase()}">${esc(h.textContent.replace(/^\d{2}/, ''))}</a>`).join('')
    : '<p class="empty">Nessun titolo in questo file.</p>'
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
  const max = document.documentElement.scrollHeight - innerHeight
  const p = max > 0 ? Math.min(1, scrollY / max) : 1
  $('#progress').style.transform = `scaleX(${p})`
  const hs = $$('#doc h2, #doc h3')
  let k = 0
  hs.forEach((h, i) => { if (h.getBoundingClientRect().top < innerHeight * .3) k = i })
  $$('#outline a').forEach((a, i) => { a.classList.toggle('on', i === k); a.classList.toggle('read', i < k) })
  const fill = $('#rail-fill'); if (fill) fill.style.height = (p * 100) + '%'
  const left = Math.round(state.words * (1 - p) / 220)
  $('#left-min').textContent = p > .985 ? 'Finito' : left < 1 ? 'Meno di un minuto' : `Ancora ${left} min`
  $('#left-pct').textContent = Math.round(p * 100) + '% letto'
  $('#ring').style.strokeDashoffset = 97.4 * (1 - p)
  $('#d-left').textContent = p > .985 ? '✓ finito' : left >= 1 ? `${left} min` : ''
  dockVisibility()
  if (html.classList.contains('focus')) markCurrent()
  clearTimeout(saveT); saveT = setTimeout(() => native('scroll', { y: scrollY }), 400)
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
  const themes = Object.entries(THEMES).map(([k, t]) => ({ group: 'Temi', icon: Palette, label: 'Tema ' + t.name, go: () => { setPref('theme', k); refreshTheme() } }))
  palItems = [...heads, ...files, ...acts, ...(f ? themes : [])].filter(x => match(x.label))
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

// ---------- Theme and font popovers ----------
function popovers() {
  const sw = (k, t, label, sub) => {
    const [a, b, c] = t.fluid.map(v => `rgb(${v.map(x => Math.round(x * 255)).join(',')})`)
    return `<button data-theme="${k}" type="button"><i style="background:radial-gradient(120% 90% at 80% 10%, ${c}, transparent 60%), linear-gradient(160deg, ${b}, ${a})"><span style="color:${t.text}">Aa</span>${icon(Check, 13)}</i><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</button>`
  }
  $('#pop-theme').innerHTML = `<div class="pop-h">Tema</div><div class="swatches">${sw('auto', { fluid: THEMES.appunti.fluid.map((c, i) => [THEMES.elettronica.fluid, THEMES.musica.fluid, THEMES.soldi.fluid][i][2]), text: '#fff' }, 'Automatico', '…')}${Object.entries(THEMES).map(([k, t]) => sw(k, t, t.name)).join('')}</div>
    <button id="motion" class="toggle" data-cmd="motion" type="button"><span>Sfondo animato</span><i></i></button>`
  $('#pop-font').innerHTML = `<div class="pop-h">Font</div>${Object.entries(FONTS).map(([k, f]) =>
    `<button class="font-row" data-font="${k}" type="button"><span class="aa" style="font-family:${f.head};font-weight:${f.hw}">Aa</span><span><b style="font-family:${f.head};font-weight:${f.hw}">${f.name}</b><small style="font-family:${f.body}">Il numero che conta è la costante di tempo.</small></span>${icon(Check, 14)}</button>`).join('')}
    <div class="pop-h">Dimensione</div><div class="seg"><button data-size="-1" type="button">${icon(Minus, 14)}</button><span id="size-lbl">100%</span><button data-size="1" type="button">${icon(Plus, 14)}</button></div>
    <div class="pop-h">Larghezza delle righe</div><div class="seg two"><button data-wide="0" type="button">Comoda</button><button data-wide="1" type="button">Larga</button></div>`
  $('#pop-theme').addEventListener('click', e => {
    const b = e.target.closest('[data-theme]'); if (!b) return
    setPref('theme', b.dataset.theme); refreshTheme()
  })
  $('#pop-font').addEventListener('click', async e => {
    const f = e.target.closest('[data-font]'), s = e.target.closest('[data-size]'), w = e.target.closest('[data-wide]')
    if (f) { setPref('font', f.dataset.font); refreshFont() }
    if (s) { const z = await native('zoom', { step: +s.dataset.size }); if (z) $('#size-lbl').textContent = Math.round(z * 100) + '%' }
    if (w) { setPref('wide', w.dataset.wide === '1'); refreshFont() }
    paintFontPop()
  })
}
async function paintFontPop() {
  $$('#pop-font [data-font]').forEach(b => b.classList.toggle('sel', b.dataset.font === pref('font', 'editoriale')))
  $$('#pop-font [data-wide]').forEach(b => b.classList.toggle('sel', (b.dataset.wide === '1') === pref('wide', false)))
  const z = await native('zoom', { step: 0 }); if (z) $('#size-lbl').textContent = Math.round(z * 100) + '%'
}
function togglePop(name) {
  const p = $('#pop-' + name), open = !p.classList.contains('on')
  closePops()
  if (!open) return
  const anchor = name === 'theme' ? $('#d-theme') : $('#d-font')
  p.classList.add('on'); $('#dock').classList.remove('away')
  const r = anchor.getBoundingClientRect()
  p.style.left = Math.max(12, Math.min(innerWidth - p.offsetWidth - 12, r.left + r.width / 2 - p.offsetWidth / 2)) + 'px'
  anchor.classList.add('on')
  if (name === 'font') paintFontPop(); else ui.themeChanged()
}
function closePops() { $$('.pop.on').forEach(p => p.classList.remove('on')); $$('#d-theme, #d-font').forEach(b => b.classList.remove('on')) }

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
  pop.style.top = (r.bottom + scrollY + 10) + 'px'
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
  rows.forEach(r => body.appendChild(r))
  body.animate([{ opacity: .35 }, { opacity: 1 }], { duration: 260 })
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
  scrollTo({ top: scrollY + r.top - innerHeight / 3, behavior: 'smooth' })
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
