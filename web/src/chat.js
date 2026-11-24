// Chat with an AI about the open document (⌘J). Claude with your API key, or a local / OpenAI-compatible model.
// It knows the whole file; a selection becomes the focus of the next question. Edits come back as
// <edit><find>…</find><replace>…</replace></edit> and are shown as before/after cards, applied only on "Applica".
// Nothing here runs at module load: main.js and ui.js import each other (see CLAUDE.md).
import { state, native, pref, setPref, md, esc } from './main.js'
import { ui, icon, slidePage } from './ui.js'
import { saveFile } from './write.js'
import { isWriting, closeWriting } from './editor.js'
import { Plus, Settings2, X, ArrowUp, Square } from 'lucide'
import { t, lang } from './i18n.js'

const $ = s => document.querySelector(s)
const DEFAULT_MODEL = { anthropic: 'claude-opus-5-5', openai: '' }
const CLAUDE = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2']   // when the Models API can't be asked yet
// claude-opus-5-5 -> Claude Opus 5.5; other ids stay as they are.
const nice = id => /^claude-/.test(id) ? id.replace(/^claude-(\w+)-(\d+)(?:-(\d))?(-\d{8})?$/, (_, n, a, b, d) => `Claude ${n[0].toUpperCase() + n.slice(1)} ${a}${b ? '.' + b : ''}${d ? ' (' + d.slice(1) + ')' : ''}`) : id
let box, msgs = [], busy = null, focus = ''

const provider = () => pref('chatProvider', 'anthropic')
const model = () => pref('chatModel_' + provider(), '') || DEFAULT_MODEL[provider()]

export function initChat() {
  box = document.createElement('aside'); box.id = 'chat'
  box.innerHTML = `
    <header><b>Chat</b><span class="model"></span>
      <button data-x="new" title="${t('Nuova chat')}">${icon(Plus, 15)}</button><button data-x="set" title="${t('Impostazioni')}">${icon(Settings2, 15)}</button><button data-x="close" title="${t('Chiudi')}  ⌘J">${icon(X, 15)}</button></header>
    <div class="settings" hidden>
      <div class="pop-h">${t('Modello')}</div>
      <div class="seg"><button data-p="anthropic" type="button">Claude</button><button data-p="openai" type="button">${t('Locale o altro')}</button></div>
      <label class="f url"><span>${t('Indirizzo')}</span><input name="url" placeholder="http://localhost:11434/v1" spellcheck="false"><small>Ollama: localhost:11434/v1 · LM Studio: localhost:1234/v1</small></label>
      <label class="f"><span>${t('Modello')}</span><select name="model"></select><small class="modelhint"></small></label>
      <label class="f"><span>${t("Le tue regole per l'IA")}</span><textarea name="rules" rows="3" placeholder="${t('Es. rispondi in modo informale, usa esempi di elettronica')}"></textarea><small>${t('Valgono in ogni chat, insieme a quelle di Leggio: andare al punto, scrivere semplice, niente muri di testo.')}</small></label>
      <label class="f"><span>${t('Chiave API')}</span><input name="key" type="password" spellcheck="false" autocomplete="off"><small class="keyhint"></small></label>
      <button class="done" type="button">${t('Fatto')}</button>
    </div>
    <div class="msgs"></div>
    <form class="composer">
      <div class="focus" hidden><span></span><button type="button" title="${t('Togli')}">${icon(X, 12)}</button></div>
      <textarea rows="1" placeholder="${t('Chiedi qualcosa sul documento…')}"></textarea>
      <button class="send" type="submit" title="${t('Invia')}  ↵">${icon(ArrowUp, 16)}</button>
    </form>`
  document.body.append(box)

  box.querySelector('header').addEventListener('click', e => {
    const x = e.target.closest('[data-x]')?.dataset.x
    if (x === 'close') toggleChat(false)
    if (x === 'new') { stop(); msgs = []; draw() }
    if (x === 'set') showSettings(box.querySelector('.settings').hidden)
  })
  const ta = box.querySelector('.composer textarea')
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 180) + 'px' })
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send() } if (e.key === 'Escape') toggleChat(false) })
  box.querySelector('.composer').addEventListener('submit', e => { e.preventDefault(); busy ? stop() : send() })
  box.querySelector('.focus button').addEventListener('click', () => setFocus(''))
  box.querySelector('.msgs').addEventListener('click', e => {
    const b = e.target.closest('[data-apply]'); if (b) apply(b)
  })
  settingsUI()
  // A selection in the page becomes the focus of the next question.
  document.addEventListener('selectionchange', () => {
    const s = getSelection()
    if (s.rangeCount && !s.isCollapsed && document.getElementById('doc').contains(s.getRangeAt(0).commonAncestorContainer)) setFocus(s.toString().trim())
  })
  window.leggioChat = { on }
}

export function toggleChat(open = !document.documentElement.classList.contains('chatting'), withFocus) {
  if (open !== document.documentElement.classList.contains('chatting')) slidePage(() => document.documentElement.classList.toggle('chatting', open))
  if (withFocus) setFocus(withFocus)
  if (open) { draw(); setTimeout(() => box.querySelector('.composer textarea').focus(), 60) }
}

function setFocus(sel) {
  focus = sel.slice(0, 3000)
  const f = box.querySelector('.focus')
  f.hidden = !focus
  f.querySelector('span').textContent = focus ? t('Su: «{text}»', { text: focus.length > 90 ? focus.slice(0, 90) + '…' : focus }) : ''
}

// ---------- settings ----------
function settingsUI() {
  const s = box.querySelector('.settings')
  s.addEventListener('click', e => {
    const p = e.target.closest('[data-p]')
    if (p) { setPref('chatProvider', p.dataset.p); fillSettings() }
    if (e.target.closest('.done')) showSettings(false)
  })
  s.querySelector('[name=rules]').addEventListener('change', e => setPref('chatRules', e.target.value))
  s.querySelector('[name=url]').addEventListener('change', e => { setPref('chatUrl', e.target.value.trim()); fillModels() })
  s.querySelector('[name=model]').addEventListener('change', e => { setPref('chatModel_' + provider(), e.target.value); draw() })
  s.querySelector('[name=key]').addEventListener('change', async e => {
    await native('keySet', { account: provider(), key: e.target.value.trim() }); e.target.value = ''; fillSettings()
  })
}
async function fillSettings() {
  const s = box.querySelector('.settings'), p = provider()
  s.querySelectorAll('[data-p]').forEach(b => b.classList.toggle('sel', b.dataset.p === p))
  s.querySelector('.url').hidden = p !== 'openai'
  s.querySelector('[name=url]').value = pref('chatUrl', '')
  s.querySelector('[name=rules]').value = pref('chatRules', '')
  const has = await native('keyHas', { account: p })
  s.querySelector('[name=key]').placeholder = has ? '•••••••• ' + t('salvata') : p === 'anthropic' ? 'sk-ant-…' : t('facoltativa per i modelli locali')
  s.querySelector('.keyhint').textContent = has ? t('Sta nel Portachiavi del Mac. Scrivine una nuova per cambiarla, vuota per toglierla.') : t('Resta nel Portachiavi del Mac, non nei file di Leggio.')
  fillModels()
}
// The menu lists what the provider really offers (asked through the app); Claude has a fallback list before a key exists.
async function fillModels() {
  const p = provider(), sel = box.querySelector('[name=model]'), hint = box.querySelector('.modelhint')
  sel.innerHTML = `<option>${t('Cerco i modelli…')}</option>`; sel.disabled = true
  const real = (await native('chatModels', { provider: p, url: pref('chatUrl', '') })) || []
  let list = p === 'anthropic' && !real.length ? CLAUDE : real
  // Saved key: say plainly whether Claude accepts it (the models list only comes back with a valid key).
  const kh = box.querySelector('.keyhint')
  if (p === 'anthropic' && await native('keyHas', { account: p })) {
    kh.className = 'keyhint ' + (real.length ? 'ok' : 'bad')
    kh.textContent = real.length ? t('✓ Chiave salvata e funzionante. Scrivine una nuova per cambiarla, vuota per toglierla.') : t('✗ Chiave salvata, ma Claude non la accetta: controlla di averla copiata tutta.')
  } else kh.className = 'keyhint'
  const cur = model()
  if (cur && !list.includes(cur)) list = [cur, ...list]
  sel.disabled = !list.length
  sel.innerHTML = list.length ? list.map(id => `<option value="${esc(id)}"${id === cur ? ' selected' : ''}>${esc(nice(id))}</option>`).join('') : `<option>${t('Nessun modello trovato')}</option>`
  hint.textContent = !list.length ? t('Avvia Ollama o LM Studio, poi riapri le impostazioni.') : ''
  if (!cur && list[0]) setPref('chatModel_' + p, list[0])
  draw()
}
function showSettings(on) { box.querySelector('.settings').hidden = !on; box.classList.toggle('setting', on); if (on) fillSettings() }

// ---------- conversation ----------
const EDIT = /<edit>\s*<find>([\s\S]*?)<\/find>\s*<replace>([\s\S]*?)<\/replace>\s*<\/edit>/g
const trimNl = s => s.replace(/^\n/, '').replace(/\n$/, '')

// Built-in rules for everyone, then the reader's own rules from the settings.
const RULES = `How to answer:
- Get to the point. Lead with the answer, then only the detail that helps understanding.
- Plain words. When a technical term is needed, explain it in a few words.
- Detailed where it matters, short everywhere else. Never a wall of text: short paragraphs, a list when it really helps.
- The goal is that the reader understands. If something is uncertain, say so in one line.
- Reply in the language the user writes in. Format in Markdown.
- The open file is the document below. If the user calls it "the pdf", "the note", "the file" or similar, they mean this document: don't correct them.`

function system() {
  const own = pref('chatRules', '').trim()
  return `You are the assistant inside Leggio, a Markdown reader for the Mac. Answer from the document below.

${RULES}${own ? `\n\nThe reader's own rules (they come first):\n${own}` : ''}

When the user asks to change the document, say in one sentence what you change, then write each change like this:
<edit>
<find>text copied exactly from the document, long enough to appear only once</find>
<replace>the text that replaces it</replace>
</edit>
To add, put the line after which to add in <find> and that same line followed by the new text in <replace>. To remove, leave <replace> empty. Never rewrite the whole document: change only the pieces needed. Keep the Markdown style the file already uses.

Document «${state.name}»:
<document>
${state.text}
</document>`
}

async function send() {
  const ta = box.querySelector('.composer textarea'), q = ta.value.trim()
  if (!q || busy) return
  if (provider() === 'anthropic' && !await native('keyHas', { account: 'anthropic' })) { showSettings(true); return ui.toast(t('Prima metti la chiave API di Claude')) }
  const content = focus ? `${t('Il mio focus è questo pezzo del documento:')}\n«${focus}»\n\n${q}` : q
  msgs.push({ role: 'user', content, shown: q, focus }, { role: 'assistant', content: '' })
  ta.value = ''; ta.style.height = 'auto'; setFocus('')
  busy = 'c' + Date.now()
  draw()
  const ok = await native('chat', { id: busy, lang, provider: provider(), model: model(), url: pref('chatUrl', ''), system: system(),
    messages: msgs.slice(0, -1).map(m => ({ role: m.role, content: m.content })) })
  if (ok === null) on({ id: busy, type: 'error', text: t("La chat funziona solo dentro l'app.") })
}
function stop() { if (busy) { native('chatStop', { id: busy }); on({ id: busy, type: 'done' }) } }

// Streamed from the app.
function on({ id, type, text }) {
  if (id !== busy) return
  const last = msgs[msgs.length - 1]
  if (type === 'text') last.content += text
  if (type === 'error') { last.error = text; busy = null }
  if (type === 'done') busy = null
  drawLast()
}

// ---------- drawing ----------
function draw() {
  if (!box) return
  box.querySelector('.model').textContent = nice(model())
  const list = box.querySelector('.msgs')
  list.innerHTML = msgs.length ? msgs.map((m, i) => bubble(m, i)).join('') :
    `<div class="empty"><b>${t('Chiedi qualcosa su questo file')}</b><p>${t('Un riassunto, cosa manca, una tabella da sistemare. Seleziona un pezzo del testo per concentrarti su quello.')}</p></div>`
  box.querySelector('.send').innerHTML = icon(busy ? Square : ArrowUp, 16)
  list.scrollTop = list.scrollHeight
}
function drawLast() {
  const list = box.querySelector('.msgs'), el = list.lastElementChild, stick = list.scrollHeight - list.scrollTop - list.clientHeight < 60
  if (el?.classList.contains('ai')) el.innerHTML = aiInner(msgs[msgs.length - 1], msgs.length - 1)
  box.querySelector('.send').innerHTML = icon(busy ? Square : ArrowUp, 16)
  if (stick) list.scrollTop = list.scrollHeight
}
function bubble(m, i) {
  return m.role === 'user' ? userBubble(m) : `<div class="m ai">${aiInner(m, i)}</div>`
}
function userBubble(m) {
  return `<div class="m me">${m.focus ? `<div class="q">«${esc(m.focus.slice(0, 140))}${m.focus.length > 140 ? '…' : ''}»</div>` : ''}${esc(m.shown)}</div>`
}
// Text before the first edit, then one card per complete edit; an edit still arriving shows as "preparo…".
function aiInner(m, i) {
  const c = m.content, cut = c.indexOf('<edit>')
  let html = md.render(cut < 0 ? c : c.slice(0, cut))
  const edits = [...c.matchAll(EDIT)]
  edits.forEach((e, k) => {
    const done = m.applied?.[k]
    html += `<div class="edit${done ? ' done' : ''}"><del>${esc(trimNl(e[1]))}</del>${trimNl(e[2]) ? `<ins>${esc(trimNl(e[2]))}</ins>` : ''}
      <button data-apply="${i}:${k}" type="button"${done ? ' disabled' : ''}>${done ? t('Applicata') : t('Applica')}</button></div>`
  })
  const after = c.slice(c.lastIndexOf('</edit>') + 7)
  if (edits.length && after.trim() && !after.includes('<edit>')) html += md.render(after)
  if (busy && i === msgs.length - 1) html += c.slice(cut).replace(EDIT, '').includes('<edit>') ? `<p class="wait">${t('Preparo una modifica…')}</p>` : c ? '' : `<p class="wait">${t('Penso…')}</p>`
  if (m.error) html += `<p class="err">${esc(m.error)}</p>`
  return html
}

async function apply(btn) {
  const [i, k] = btn.dataset.apply.split(':').map(Number), m = msgs[i], e = [...m.content.matchAll(EDIT)][k]
  if (isWriting()) await closeWriting()
  const find = trimNl(e[1]), at = state.text.indexOf(find)
  if (at < 0) return ui.toast(t("Questo pezzo non è più nel file così com'era"))
  await saveFile(state.text.slice(0, at) + trimNl(e[2]) + state.text.slice(at + find.length), t('Modifica applicata'))
  ;(m.applied ||= {})[k] = true
  draw()
}
