// Look: black (Linear) or white (Apple) following the Mac, one small accent picked from the text, and a dark moving cover.
import { t } from './i18n.js'

export const ACCENTS = {
  elettronica: '#4cc9b0', soldi: '#e5b454', musica: '#f0806a', codice: '#7b93ff',
  sicurezza: '#ff6b6b', corpo: '#a3d65c', viaggi: '#ff9f45', appunti: '#9d9bf7',
}
export const CONTEXT_NAMES = {
  elettronica: 'Elettronica', soldi: 'Soldi', musica: 'Musica', codice: 'Codice',
  sicurezza: 'Sicurezza', corpo: 'Allenamento', viaggi: 'Viaggi e casa', appunti: 'Appunti',
}

// Words that give a document its accent. The winner needs a few hits.
const WORDS = {
  elettronica: 'pcb kicad circuito circuiti resistenza condensatore transistor firmware esp32 arduino tensione corrente chip datasheet ltspice gerber mcu uart i2c spi schematico saldare led oscillatore elettronica',
  soldi: 'vwce etf investimento investimenti pac euro tasse budget stipendio pensione finanza mutuo rendimento azioni portafoglio risparmio fineco irpef netto lordo',
  musica: 'album brano brani canzone canzoni mix master daw synth studio beat accordi chitarra voce traccia tracce produzione musica',
  codice: 'function api npm git docker python typescript javascript server deploy repo codice bug commit endpoint database json css html script',
  sicurezza: 'cra cve vulnerabilita crittografia sicurezza attacco exploit tls cyber compliance minaccia autenticazione chiave chiavi certificato',
  corpo: 'allenamento scheda esercizi esercizio dieta calorie proteine palestra serie ripetizioni squat panca stacco recupero kcal',
  viaggi: 'viaggio volo hotel casa appartamento affitto citta eindhoven barcellona treno valigia quartiere trasloco',
}
const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

export function detectContext(text, path) {
  const count = {}
  for (const w of norm(text + ' ' + decodeURIComponent(path)).match(/[a-z0-9-]+/g) || []) count[w] = (count[w] || 0) + 1
  let best = 'appunti', top = 0
  for (const [k, list] of Object.entries(WORDS)) {
    const score = list.split(' ').reduce((s, w) => s + (count[w] || 0), 0)
    if (score > top) { top = score; best = k }
  }
  return top >= 3 ? best : 'appunti'
}

const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255)
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)
const dark = matchMedia('(prefers-color-scheme: dark)')
export const isDark = () => dark.matches

// Themes = the reading panel. 'bianco' is the only light one (the window follows it).
export const THEMES = {
  bianco: { name: t('Foglio bianco'), base: '#fcfcfd', light: true },
  nero: { name: t('Nero'), base: '#0c0d10' },
  grafite: { name: t('Grafite'), base: '#1c1d21' },
  oceano: { name: t('Oceano'), base: '#0f1828' },
}
// Backdrops = only the moving field around the panel. Each one must look different from the others.
export const BACKDROPS = {
  notte: { name: t('Notte'), field: ['#3550d6', '#10142e', '#2a7fc0'] },
  grafite: { name: t('Grafite'), field: ['#8b93a3', '#3d4350', '#a8957f'] },
  oceano: { name: t('Oceano'), field: ['#19c3c9', '#0b6fa8', '#0a3d6b'] },
  bosco: { name: t('Bosco'), field: ['#2fbf8a', '#0f6e6a', '#b8c94a'] },
  prugna: { name: t('Prugna'), field: ['#c04fd6', '#5b3fd9', '#f0607a'] },
  tramonto: { name: t('Tramonto'), field: ['#ff8a3d', '#e0457b', '#7a3fd1'] },
  argento: { name: t('Argento'), field: ['#9a9ea6', '#2c2e33', '#5b5f66'] },
  ciano: { name: t('Ciano'), field: ['#4a78b8', '#1b2338', '#2fb6c9'] },
  ametista: { name: t('Ametista'), field: ['#7a5bb0', '#2a1f3d', '#b07ad0'] },
  muschio: { name: t('Muschio'), field: ['#7c8869', '#22261f', '#a3ad93'] },
}
export const fieldColors = b => b.field

export function applyLook(context, theme = 'grafite', backdrop = 'grafite', accent = '') {
  const r = document.documentElement, t = THEMES[theme] || THEMES.grafite, b = BACKDROPS[backdrop] || BACKDROPS.grafite
  const light = !!t.light
  r.classList.toggle('light', light)
  r.style.setProperty('--accent', accent || ACCENTS[context])
  r.style.setProperty('--base', t.base)
  b.field.forEach((c, i) => r.style.setProperty('--f' + (i + 1), c)) // the field's colours, for the panel's rim
  const [c1, c2, c3] = b.field.map(hex)
  const base = hex(t.base)
  fluid.target = light
    ? [mix(base, [.85, .87, .92], .5), mix([1, 1, 1], c1, .38), mix([1, 1, 1], c2, .25), mix([1, 1, 1], c3, .18)]
    : [mix(base, [0, 0, 0], .45), c1, c2, c3]
}
export const onSchemeChange = fn => dark.addEventListener('change', fn)

// ---------- Moving colour field (domain-warped noise, very slow, half resolution) ----------
export const fluid = { target: [[.03, .03, .04], [.1, .4, .35], [.25, .22, .8], [.5, .1, .55]], cur: null, on: true }

export function startFluid(canvas, panel) {
  const g = canvas.getContext('webgl', { antialias: false })
  if (!g) return
  const FS = `precision highp float;uniform vec2 r;uniform float t,k,rad;uniform vec4 R;uniform vec3 c0,c1,c2,c3;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int k=0;k<5;k++){v+=a*n(p);p*=2.02;a*=.5;}return v;}
void main(){vec2 uv=gl_FragCoord.xy/r;vec2 p=uv*vec2(r.x/r.y,1.)*1.2;float s=t*.02;
vec2 q=vec2(fbm(p+s),fbm(p+vec2(5.2,1.3)-s));vec2 w=vec2(fbm(p+2.*q+vec2(1.7,9.2)+s),fbm(p+2.*q+vec2(8.3,2.8)-s*.7));
float f=fbm(p+2.5*w);vec3 col=c0;
col=mix(col,c1,smoothstep(.2,.65,f)*smoothstep(.75,.05,uv.x+q.y-.5+(1.-uv.y)*.2));
col=mix(col,c2,smoothstep(.2,.65,f)*smoothstep(.4,.95,uv.x+q.x-.5+uv.y*.15));
col=mix(col,c3,smoothstep(.3,.7,w.y)*smoothstep(.65,.0,uv.y));
vec2 qq=abs(gl_FragCoord.xy-(R.xy+R.zw*.5))-(R.zw*.5-rad);float d=max(length(max(qq,0.))+min(max(qq.x,qq.y),0.)-rad,0.)/k;
float halo=exp(-d/38.);col=col*(1.+.85*halo)+c1*.10*halo;
gl_FragColor=vec4(col,1.);}`
  const sh = (ty, src) => { const s = g.createShader(ty); g.shaderSource(s, src); g.compileShader(s); return s }
  const pr = g.createProgram()
  g.attachShader(pr, sh(g.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0,1);}'))
  g.attachShader(pr, sh(g.FRAGMENT_SHADER, FS)); g.linkProgram(pr); g.useProgram(pr)
  g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer())
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW)
  const at = g.getAttribLocation(pr, 'a'); g.enableVertexAttribArray(at); g.vertexAttribPointer(at, 2, g.FLOAT, false, 0, 0)
  const U = k => g.getUniformLocation(pr, k)
  // Resizing reallocates the canvas, which blanks it: redraw in the same frame so the field never flickers.
  let fitRaf = 0
  const fit = () => { if (!fitRaf) fitRaf = requestAnimationFrame(() => { fitRaf = 0; refit(); draw() }) }
  const refit = () => {
    canvas.width = canvas.clientWidth * .5; canvas.height = canvas.clientHeight * .5
    g.viewport(0, 0, canvas.width, canvas.height); g.uniform2f(U('r'), canvas.width, canvas.height)
    // the field lights up just around the panel's edges, so the moving colours hug the container
    const b = panel.getBoundingClientRect(), K = canvas.width / innerWidth
    g.uniform4f(U('R'), b.left * K, (innerHeight - b.bottom) * K, b.width * K, b.height * K)
    g.uniform1f(U('k'), K); g.uniform1f(U('rad'), parseFloat(getComputedStyle(panel).borderTopLeftRadius) * K)
    fluid.drawn = false
  }
  refit(); new ResizeObserver(fit).observe(canvas); new ResizeObserver(fit).observe(panel)
  const t0 = performance.now() - 40000
  let odd = false
  function loop() {
    requestAnimationFrame(loop)
    if ((odd = !odd)) return // ~30 fps is plenty for something this slow
    fluid.cur ||= fluid.target.map(c => c.slice())
    const still = fluid.cur.every((c, i) => c.every((v, j) => Math.abs(v - fluid.target[i][j]) < .002))
    if (!fluid.on && still && fluid.drawn) return // motion off and colours settled: nothing to redraw
    fluid.cur = fluid.cur.map((c, i) => mix(c, fluid.target[i], .06))
    draw()
  }
  function draw() {
    fluid.drawn = true
    fluid.cur ||= fluid.target.map(c => c.slice())
    ;['c0', 'c1', 'c2', 'c3'].forEach((k, i) => g.uniform3fv(U(k), fluid.cur[i]))
    g.uniform1f(U('t'), fluid.on ? (performance.now() - t0) / 1000 : 40)
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4)
  }
  requestAnimationFrame(loop)
}
