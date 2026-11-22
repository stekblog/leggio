// Palettes, context detection and the animated fluid header.

// fluid: three colours (0..1) the shader blends; the rest are CSS tokens.
export const THEMES = {
  elettronica: { name: 'Elettronica', bg: '#061416', surface: '#0c2225', text: '#dbeeed', muted: '#7fa3a3', accent: '#8ff0df', accent2: '#3fb8a8', fluid: [[.01, .07, .08], [.02, .35, .36], [.30, .85, .76]] },
  soldi:       { name: 'Soldi',       bg: '#0b0e09', surface: '#161b12', text: '#ecebdd', muted: '#a4a690', accent: '#f0c868', accent2: '#8fbf6a', fluid: [[.03, .04, .02], [.17, .30, .12], [.95, .76, .33]] },
  musica:      { name: 'Musica',      bg: '#12080f', surface: '#1f0f1b', text: '#f4e7ef', muted: '#b591a6', accent: '#ff9a7a', accent2: '#e2589f', fluid: [[.06, .01, .05], [.50, .08, .36], [1.0, .56, .40]] },
  codice:      { name: 'Codice',      bg: '#080b14', surface: '#111727', text: '#e3e8f6', muted: '#8590ad', accent: '#7cb4ff', accent2: '#8b7bff', fluid: [[.02, .03, .07], [.12, .20, .55], [.45, .70, 1.0]] },
  sicurezza:   { name: 'Sicurezza',   bg: '#110809', surface: '#1d1012', text: '#f3e6e6', muted: '#ad8d8f', accent: '#ff7a7a', accent2: '#ffb36b', fluid: [[.05, .01, .02], [.42, .06, .10], [1.0, .45, .35]] },
  corpo:       { name: 'Allenamento', bg: '#090f08', surface: '#121b10', text: '#e8f1e3', muted: '#93a98a', accent: '#b6f36a', accent2: '#5fd39a', fluid: [[.02, .05, .02], [.10, .35, .15], [.70, .95, .40]] },
  viaggi:      { name: 'Viaggi e casa', bg: '#120c07', surface: '#1f150d', text: '#f5ebe1', muted: '#b39c86', accent: '#ffb86b', accent2: '#ff7f6b', fluid: [[.06, .03, .02], [.55, .22, .10], [1.0, .75, .45]] },
  appunti:     { name: 'Appunti',     bg: '#0b0a16', surface: '#161428', text: '#e8e6f6', muted: '#9b97be', accent: '#b6b0ff', accent2: '#6fd0f5', fluid: [[.04, .03, .10], [.33, .18, .75], [.30, .75, .95]] },
  carta:       { name: 'Carta (chiaro)', light: true, bg: '#fbf8f3', surface: '#f2ede4', text: '#1f1c18', muted: '#857d71', accent: '#c2562e', accent2: '#3c6e9e', fluid: [[.98, .95, .90], [.96, .80, .70], [.70, .80, .95]] },
  inchiostro:  { name: 'Inchiostro', bg: '#121212', surface: '#1c1c1c', text: '#ecebe8', muted: '#8d8a84', accent: '#ffffff', accent2: '#bdbab3', fluid: [[.05, .05, .05], [.20, .20, .21], [.55, .55, .57]] },
}

// Words that give a document its colour. Counted in the text; the winner needs a few hits.
const WORDS = {
  elettronica: 'pcb kicad circuito circuiti resistenza condensatore transistor firmware esp32 arduino tensione corrente chip datasheet ltspice gerber mcu uart i2c spi schematico saldare led oscillatore elettronica',
  soldi: 'vwce etf investimento investimenti pac euro tasse budget stipendio pensione finanza mutuo rendimento azioni portafoglio risparmio fineco irpef netto lordo',
  musica: 'album brano brani canzone canzoni mix master daw synth studio beat accordi chitarra voce testo traccia tracce produzione musica',
  codice: 'function api npm git docker python typescript javascript server deploy repo codice bug commit endpoint database json css html script',
  sicurezza: 'cra cve vulnerabilita crittografia sicurezza attacco exploit tls cyber compliance minaccia firmware-security autenticazione chiave chiavi certificato',
  corpo: 'allenamento scheda esercizi esercizio dieta calorie proteine palestra serie ripetizioni squat panca stacco recupero kcal',
  viaggi: 'viaggio volo hotel casa appartamento affitto citta eindhoven barcellona treno valigia quartiere trasloco',
}

const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

export function detectContext(text, path) {
  const words = norm(text + ' ' + decodeURIComponent(path)).match(/[a-z0-9-]+/g) || []
  const count = {}
  for (const w of words) count[w] = (count[w] || 0) + 1
  let best = 'appunti', top = 0
  for (const [k, list] of Object.entries(WORDS)) {
    const score = list.split(' ').reduce((s, w) => s + (count[w] || 0), 0)
    if (score > top) { top = score; best = k }
  }
  return top >= 3 ? best : 'appunti'
}

const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255)
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)

export function applyTheme(key) {
  const t = THEMES[key], r = document.documentElement
  for (const k of ['bg', 'surface', 'text', 'muted', 'accent', 'accent2']) r.style.setProperty('--' + k, t[k])
  r.classList.toggle('light', !!t.light)
  r.style.colorScheme = t.light ? 'light' : 'dark'
  // Mermaid and the native window read this back.
  r.dataset.theme = key
  fluid.target = t.fluid
}

// ---------- Fluid header (domain-warped noise, slow) ----------
export const fluid = { target: THEMES.appunti.fluid, cur: null, on: true }

export function startFluid(canvas) {
  const g = canvas.getContext('webgl', { premultipliedAlpha: false, antialias: false })
  if (!g) return
  const FS = `precision highp float;uniform vec2 r;uniform float t;uniform vec3 c0,c1,c2;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int k=0;k<5;k++){v+=a*n(p);p*=2.02;a*=.5;}return v;}
void main(){vec2 uv=gl_FragCoord.xy/r;vec2 p=uv*vec2(r.x/r.y,1.)*1.6;float s=t*.035;
vec2 q=vec2(fbm(p+s),fbm(p+vec2(5.2,1.3)-s));vec2 w=vec2(fbm(p+3.*q+vec2(1.7,9.2)+s*1.3),fbm(p+3.*q+vec2(8.3,2.8)-s));
float f=fbm(p+3.*w);vec3 col=mix(c0,c1,smoothstep(.2,.8,f));col=mix(col,c2,smoothstep(.55,1.,f*length(q))*.9);
col*=.78+.3*uv.y;gl_FragColor=vec4(col,1.);}`
  const sh = (ty, src) => { const s = g.createShader(ty); g.shaderSource(s, src); g.compileShader(s); return s }
  const pr = g.createProgram()
  g.attachShader(pr, sh(g.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0,1);}'))
  g.attachShader(pr, sh(g.FRAGMENT_SHADER, FS)); g.linkProgram(pr); g.useProgram(pr)
  g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer())
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW)
  const a = g.getAttribLocation(pr, 'a'); g.enableVertexAttribArray(a); g.vertexAttribPointer(a, 2, g.FLOAT, false, 0, 0)
  const U = k => g.getUniformLocation(pr, k)
  const fit = () => {
    const d = Math.min(devicePixelRatio, 1.5)
    canvas.width = canvas.clientWidth * d; canvas.height = canvas.clientHeight * d
    g.viewport(0, 0, canvas.width, canvas.height); g.uniform2f(U('r'), canvas.width, canvas.height)
  }
  fit(); addEventListener('resize', fit)
  // Only animate while the header is on screen.
  let visible = true
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) requestAnimationFrame(loop) }).observe(canvas)
  const t0 = performance.now() - 20000
  function loop() {
    fluid.cur ||= fluid.target.map(c => c.slice())
    fluid.cur = fluid.cur.map((c, i) => mix(c, fluid.target[i], .045))
    ;['c0', 'c1', 'c2'].forEach((k, i) => g.uniform3fv(U(k), fluid.cur[i]))
    g.uniform1f(U('t'), fluid.on ? (performance.now() - t0) / 1000 : 0)
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4)
    if (visible) requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
}

export const FONTS = {
  editoriale: { name: 'Editoriale', head: "'Fraunces Variable'", body: "'Literata Variable'", mono: "'JetBrains Mono Variable'", hw: 600, hls: '-.025em', size: '18px' },
  moderno:    { name: 'Moderno', head: "'Geist Variable'", body: "'Geist Variable'", mono: "'Geist Mono Variable'", hw: 700, hls: '-.04em', size: '17px' },
  rivista:    { name: 'Rivista', head: "'Instrument Serif'", body: "'Instrument Sans Variable'", mono: "'JetBrains Mono Variable'", hw: 400, hls: '-.01em', size: '17.5px', big: 1.25 },
  tecnico:    { name: 'Tecnico', head: "'IBM Plex Sans Variable'", body: "'IBM Plex Sans Variable'", mono: "'IBM Plex Mono'", hw: 600, hls: '-.025em', size: '17px' },
}

export function applyFont(key) {
  const f = FONTS[key], r = document.documentElement.style
  r.setProperty('--display', `${f.head}, Georgia, serif`)
  r.setProperty('--serif', `${f.body}, Georgia, serif`)
  r.setProperty('--mono', `${f.mono}, ui-monospace, Menlo, monospace`)
  r.setProperty('--hw', f.hw); r.setProperty('--hls', f.hls); r.setProperty('--fs', f.size); r.setProperty('--big', f.big || 1)
  document.documentElement.dataset.font = key
}
