// Look: black (Linear) or white (Apple) following the Mac, one small accent picked from the text, and a dark moving cover.

const ACCENTS = {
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

export function applyLook(context) {
  const r = document.documentElement
  r.classList.toggle('light', !dark.matches)
  r.style.setProperty('--accent', ACCENTS[context])
  // The cover stays dark in both modes (like a photo); the accent only tints its brightest smoke.
  const a = hex(ACCENTS[context])
  fluid.target = [[0, 0, 0], [.2, .2, .22], mix([.92, .92, .96], a, .25)]
}
export const onSchemeChange = fn => dark.addEventListener('change', fn)

// ---------- Moving cover (domain-warped noise, slow) ----------
export const fluid = { target: [[.02, .02, .02], [.15, .15, .17], [.78, .79, .83]], cur: null, on: true }

export function startFluid(canvas) {
  const g = canvas.getContext('webgl', { antialias: false })
  if (!g) return
  const FS = `precision highp float;uniform vec2 r;uniform float t;uniform vec3 c0,c1,c2;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int k=0;k<5;k++){v+=a*n(p);p*=2.02;a*=.5;}return v;}
void main(){vec2 uv=gl_FragCoord.xy/r;vec2 p=uv*vec2(r.x/r.y,1.)*1.3;float s=t*.03;
vec2 q=vec2(fbm(p+s),fbm(p+vec2(5.2,1.3)-s));vec2 w=vec2(fbm(p+3.*q+vec2(1.7,9.2)+s*1.3),fbm(p+3.*q+vec2(8.3,2.8)-s));
float f=fbm(p+3.*w);vec3 col=mix(c0,c1,smoothstep(.2,.8,f));col=mix(col,c2,smoothstep(.35,.85,f*length(q)*1.25));
vec2 v=uv-.5;col*=1.-dot(v,v)*1.5;gl_FragColor=vec4(col,1.);}`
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
  fit(); new ResizeObserver(fit).observe(canvas)
  // Only animate while the cover is on screen.
  let visible = true
  new IntersectionObserver(([e]) => { const was = visible; visible = e.isIntersecting; if (visible && !was) requestAnimationFrame(loop) }).observe(canvas)
  const t0 = performance.now() - 30000
  function loop() {
    fluid.cur ||= fluid.target.map(c => c.slice())
    fluid.cur = fluid.cur.map((c, i) => mix(c, fluid.target[i], .05))
    ;['c0', 'c1', 'c2'].forEach((k, i) => g.uniform3fv(U(k), fluid.cur[i]))
    g.uniform1f(U('t'), fluid.on ? (performance.now() - t0) / 1000 : 30)
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4)
    if (visible) requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
}
