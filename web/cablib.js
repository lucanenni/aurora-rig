// Base de gabinetes: IRs geradas a partir de curvas de resposta típicas de cada tipo de caixa.
// Não são medições nem cópias de nenhum produto (como os "Clássicos" da Pedaleira): são
// aproximações próprias, de fase mínima, 512 pontos a 48 kHz. Nomes e desenhos são próprios;
// o gabinete de referência aparece só como descrição ("estilo …").
import { IR_SR, IR_SAMPLES } from "./ir.js";
import { t } from "./i18n.js";

// ---------------------------------------------------------------- FFT (radix 2, in-place)
function fft(re, im, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr];
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

/**
 * Curva [[Hz, dB], …] → IR de fase mínima (método do cepstro real), 512 pontos, pico 1,0.
 * Mesmo método do NAM Chain Capture (cab_ir.py), aqui em JS.
 */
export function makeIr(curve, { length = IR_SAMPLES, sr = IR_SR, nfft = 8192 } = {}) {
  const fs = curve.map((c) => Math.log10(c[0])), gs = curve.map((c) => c[1]);
  const gainAt = (f) => {
    const x = Math.log10(Math.max(f, curve[0][0]));
    if (x >= fs[fs.length - 1]) return gs[gs.length - 1];
    let i = 0;
    while (x > fs[i + 1]) i++;
    const t = (x - fs[i]) / (fs[i + 1] - fs[i]);
    return gs[i] + (gs[i + 1] - gs[i]) * t;
  };
  // log|H| simétrico → cepstro real
  const re = new Float64Array(nfft), im = new Float64Array(nfft);
  for (let k = 0; k <= nfft / 2; k++) {
    const lm = (gainAt((k * sr) / nfft) / 20) * Math.LN10;
    re[k] = lm;
    if (k > 0 && k < nfft / 2) re[nfft - k] = lm;
  }
  fft(re, im, true);
  // dobra o cepstro (causal) → espectro de fase mínima
  for (let n = 1; n < nfft / 2; n++) { re[n] *= 2; im[n] = 0; }
  im[0] = 0; im[nfft / 2] = 0;
  for (let n = nfft / 2 + 1; n < nfft; n++) { re[n] = 0; im[n] = 0; }
  fft(re, im);
  for (let k = 0; k < nfft; k++) { const m = Math.exp(re[k]); [re[k], im[k]] = [m * Math.cos(im[k]), m * Math.sin(im[k])]; }
  fft(re, im, true);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = re[i];
  const F = 64; // final suave
  for (let i = 0; i < F; i++) out[length - F + i] *= 0.5 * (1 + Math.cos((Math.PI * (i + 1)) / F));
  let peak = 0;
  for (const s of out) peak = Math.max(peak, Math.abs(s));
  for (let i = 0; i < length; i++) out[i] /= peak || 1;
  return out;
}

// ---------------------------------------------------------------- curvas por tipo de caixa
// Base: corte de graves e ressonância (fechada ≈ 90–120 Hz; aberta perde graves),
// vale nos médios-graves, pico de presença e queda forte depois de ~5 kHz (alto-falante de guitarra).
const C = (...pts) => pts;
export const CABS = [
  { id: "v30-412", model: "guitar", name: "Modern 4x12", ref: "estilo Mesa Rectifier 4x12 (V30)",
    size: "4x12", speaker: "tipo V30", back: "fechada",
    desc: "Grave apertado, médios agressivos e presença marcada. Metal e hard rock.",
    look: { tolex: "#1b1b1d", grill: "mesh", piping: "#2a2a2c", plate: "#9aa0a8", corners: true },
    curve: C([20, -36], [45, -16], [70, -4], [95, 3], [130, 2], [220, 0], [420, -4], [700, -2], [1200, 0], [2000, 3], [2800, 6], [3500, 2], [4300, -5], [5200, -12], [6500, -24], [9000, -38], [24000, -60]) },
  { id: "gb-412", model: "guitar", name: "Vintage 4x12", ref: "estilo Marshall 1960 (Greenback)",
    size: "4x12", slant: true, speaker: "tipo Greenback 25 W", back: "fechada",
    desc: "Médios cheios e agudo macio: o rock clássico dos anos 60 e 70.",
    look: { tolex: "#141414", grill: "basket", piping: "#e8e2d0", plate: "#d8c38a", corners: true },
    curve: C([20, -36], [45, -18], [75, -5], [105, 3], [150, 2], [260, 0], [450, -2], [800, 1], [1500, 3], [2200, 3.5], [3000, 0], [3800, -6], [4600, -13], [6000, -26], [8000, -40], [24000, -60]) },
  { id: "hw-412", model: "guitar", name: "Clean Power 4x12", ref: "estilo Hiwatt 4x12 (Fane)",
    size: "4x12", speaker: "tipo Fane 100 W", back: "fechada",
    desc: "Limpo e encorpado, agudo mais estendido. Rock britânico grande.",
    look: { tolex: "#121212", grill: "salt", piping: "#d0d0d0", plate: "#ffffff", corners: true },
    curve: C([20, -36], [40, -18], [70, -5], [100, 2], [160, 1], [300, 0], [500, -1.5], [1000, 0], [2000, 1.5], [3000, 3], [4200, 1], [5500, -6], [7000, -16], [9500, -32], [24000, -60]) },
  { id: "or-412", model: "guitar", name: "Orange Box 4x12", ref: "estilo Orange PPC412",
    size: "4x12", speaker: "tipo V30", back: "fechada",
    desc: "Médios-graves gordos e muito corpo. Stoner, rock e doom.",
    look: { tolex: "#e8762c", grill: "wheat", piping: "#1a1a1a", plate: "#1a1a1a", corners: true, orangeFrame: true },
    curve: C([20, -36], [45, -15], [70, -3], [100, 3], [180, 3.5], [300, 1.5], [500, -2], [900, 0], [1600, 2], [2500, 4.5], [3300, 1], [4200, -6], [5200, -14], [7000, -28], [24000, -60]) },
  { id: "eg-412", model: "guitar", name: "Tight 4x12", ref: "estilo ENGL/Diezel 4x12",
    size: "4x12", speaker: "tipo V30", back: "fechada",
    desc: "Graves secos e definidos para afinações baixas, médio-agudo cortante.",
    look: { tolex: "#0f0f10", grill: "mesh", piping: "#3a3a3d", plate: "#c8323a", corners: true },
    curve: C([20, -38], [50, -16], [80, -3], [110, 2], [160, 0], [300, -1], [500, -3], [900, -1], [1700, 2], [2600, 5.5], [3400, 3], [4300, -5], [5400, -14], [7000, -28], [24000, -60]) },
  { id: "tw-212", model: "guitar", name: "Clean Twin 2x12", ref: "estilo Fender Twin Reverb 2x12",
    size: "2x12", speaker: "tipo Jensen C12K", back: "aberta",
    desc: "Limpo cristalino e brilhante, grave mais solto (caixa aberta). Ótimo com reverb.",
    look: { tolex: "#121212", grill: "silver", piping: "#cfcfcf", plate: "#c9cdd2" },
    curve: C([20, -38], [50, -20], [80, -8], [120, -2], [200, 0], [400, -1], [700, -2.5], [1200, 0], [2200, 2], [3500, 4], [4500, 1], [5600, -6], [7000, -15], [9500, -32], [24000, -60]) },
  { id: "ac-212", model: "guitar", name: "Chime 2x12", ref: "estilo Vox AC30 (Alnico Blue)",
    size: "2x12", speaker: "tipo Alnico Blue", back: "aberta",
    desc: "Brilho “chime” característico e médios vivos. Britpop, indie e jangle.",
    look: { tolex: "#141414", grill: "diamond", piping: "#e6dcc0", plate: "#c9a94f", topLip: "#b5302c" },
    curve: C([20, -38], [50, -20], [85, -7], [130, -1], [220, 0], [400, -1.5], [800, 0], [1400, 2], [2400, 3], [3400, 5.5], [4300, 2], [5300, -5], [6800, -15], [9000, -30], [24000, -60]) },
  { id: "bo-212", model: "guitar", name: "Boutique 2x12", ref: "estilo Bogner 2x12 fechada",
    size: "2x12", speaker: "tipo Greenback + V30", back: "fechada",
    desc: "Meio-termo entre vintage e moderno, equilibrado. Funciona com quase tudo.",
    look: { tolex: "#3b2a20", grill: "salt", piping: "#c8a878", plate: "#c8a878" },
    curve: C([20, -36], [45, -17], [75, -4], [105, 2.5], [160, 1.5], [280, 0], [480, -2.5], [850, 0], [1500, 2.5], [2400, 4], [3300, 1], [4200, -6], [5200, -13], [7000, -27], [24000, -60]) },
  { id: "dx-112", model: "guitar", name: "Tweed 1x12", ref: "estilo Fender Deluxe 5E3 (tweed)",
    size: "1x12", speaker: "tipo Jensen P12Q", back: "aberta",
    desc: "Pequeno, médio na frente e grave curto: blues e crunch de amp pequeno.",
    look: { tolex: "#c8ad78", grill: "oxblood", piping: "#5a3f22", plate: "#5a3f22", tweed: true },
    curve: C([20, -40], [60, -22], [100, -8], [150, -2], [250, 0], [500, 1], [900, 2.5], [1500, 3], [2300, 1.5], [3200, 0], [4000, -6], [5000, -14], [6500, -26], [24000, -60]) },
  { id: "pr-110", model: "guitar", name: "Studio 1x10", ref: "estilo Fender Princeton 1x10",
    size: "1x10", speaker: "tipo Jensen P10R", back: "aberta",
    desc: "Som de estúdio, enxuto e brilhante. Bom para gravar e tocar baixo volume.",
    look: { tolex: "#121212", grill: "silver", piping: "#cfcfcf", plate: "#c9cdd2" },
    curve: C([20, -42], [70, -22], [120, -8], [180, -2], [300, 0], [600, 0.5], [1100, 1.5], [2000, 2], [3200, 3.5], [4300, 0], [5300, -7], [6800, -18], [24000, -60]) },
  { id: "bm-410", model: "guitar", name: "Bass-man 4x10", ref: "estilo Fender Bassman 4x10",
    size: "4x10", speaker: "tipo Jensen P10R", back: "aberta",
    desc: "Grave firme, ataque rápido e brilho: blues de Chicago e rockabilly.",
    look: { tolex: "#c8ad78", grill: "oxblood", piping: "#5a3f22", plate: "#5a3f22", tweed: true },
    curve: C([20, -38], [50, -18], [85, -5], [125, 1], [200, 1], [400, -1], [800, 0.5], [1500, 2], [2600, 3.5], [3600, 2.5], [4600, -4], [5800, -13], [7500, -27], [24000, -60]) },
  { id: "dark-112", model: "guitar", name: "Dark 1x12", ref: "estilo caixa 1x12 fechada (Creamback)",
    size: "1x12", speaker: "tipo Creamback", back: "fechada",
    desc: "Escuro e redondo, agudo bem contido. Bom para fuzz e solos com muito ganho.",
    look: { tolex: "#1c1a18", grill: "basket", piping: "#8f8a80", plate: "#8f8a80" },
    curve: C([20, -36], [45, -18], [80, -4], [110, 2.5], [180, 2], [320, 0.5], [550, -1], [1000, 1], [1700, 2], [2400, 0], [3200, -5], [4000, -12], [5200, -24], [24000, -60]) },
  // baixo (o envio de IR no Baixo segue bloqueado até o endereço ser conferido: só para baixar o WAV)
  { id: "svt-810", model: "bass", name: "Fridge 8x10", ref: "estilo Ampeg SVT 8x10",
    size: "8x10", speaker: "tipo 10\" de baixo", back: "fechada",
    desc: "A “geladeira”: grave enorme e médio rosnado. Rock.",
    look: { tolex: "#111", grill: "silver", piping: "#cfcfcf", plate: "#9aa0a8" },
    curve: C([20, -18], [35, -4], [55, 2], [80, 3], [150, 1], [300, 0], [500, 1.5], [900, 2], [1500, 0], [2500, -4], [3500, -12], [5000, -26], [24000, -60]) },
  { id: "b15-115", model: "bass", name: "Flip 1x15", ref: "estilo Ampeg B-15",
    size: "1x15", speaker: "tipo 15\"", back: "fechada",
    desc: "Grave redondo e vintage de estúdio, Motown.",
    look: { tolex: "#1a2a4a", grill: "silver", piping: "#cfcfcf", plate: "#9aa0a8" },
    curve: C([20, -16], [35, -3], [60, 2], [100, 2], [200, 0.5], [400, -1], [800, -1], [1400, -4], [2200, -10], [3200, -20], [24000, -60]) },
  { id: "mk-410", model: "bass", name: "Hi-Fi 4x10", ref: "estilo Markbass/Aguilar 4x10",
    size: "4x10", speaker: "tipo 10\" neodímio", back: "fechada",
    desc: "Moderno e definido, com tweeter: slap e baixo de 5 cordas.",
    look: { tolex: "#141414", grill: "mesh", piping: "#2a2a2c", plate: "#e0c040" },
    curve: C([20, -18], [35, -4], [55, 1], [90, 2], [200, 0], [400, -1.5], [800, 0], [1600, 1], [3000, 1], [5000, 0], [8000, -6], [12000, -16], [24000, -50]) },
];

// ---------------------------------------------------------------- desenho
const GRID = { "1x10": [1, 1, 0.42], "1x12": [1, 1, 0.48], "1x15": [1, 1, 0.56], "2x12": [2, 1, 0.42], "4x10": [2, 2, 0.4], "4x12": [2, 2, 0.43], "8x10": [2, 4, 0.36] };

/** Ilustração própria do gabinete (SVG): proporção, tecido da tela, frisos e quinas. Sem marcas. */
export function cabSvg(c, uid = c.id) {
  const L = c.look, [cols, rows, rr] = GRID[c.size];
  const W = 160, H = c.size === "8x10" ? 200 : rows === 2 ? 150 : c.size === "2x12" ? 110 : 120;
  const pad = 12, gx = pad + 4, gy = pad + (c.slant ? 10 : 4) + (L.topLip ? 6 : 0), gw = W - 2 * gx, gh = H - gy - pad - 4;
  const cw = gw / cols, ch = gh / rows, r = Math.min(cw, ch) * rr * 1.05;
  const grillFill = {
    basket: `url(#bw-${uid})`, salt: `url(#sp-${uid})`, mesh: `url(#ms-${uid})`, silver: `url(#sv-${uid})`,
    wheat: `url(#wh-${uid})`, diamond: `url(#dm-${uid})`, oxblood: `url(#ox-${uid})`,
  }[L.grill];
  let cones = "";
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const cx = gx + cw * (x + 0.5), cy = gy + ch * (y + 0.5);
    cones += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="rgb(0 0 0 / .22)"/><circle cx="${cx}" cy="${cy}" r="${r * 0.3}" fill="rgb(0 0 0 / .18)"/>`;
  }
  const body = c.slant
    ? `M4 14 L${W - 4} 4 L${W - 4} ${H - 4} L4 ${H - 4} Z`
    : `M4 4 H${W - 4} V${H - 4} H4 Z`;
  const grillPath = c.slant
    ? `M${gx} ${gy + 2} L${W - gx} ${gy - 8} L${W - gx} ${gy + gh} L${gx} ${gy + gh} Z`
    : `M${gx} ${gy} H${W - gx} V${gy + gh} H${gx} Z`;
  const tolex = L.tweed ? `url(#tw-${uid})` : L.tolex;
  const corners = L.corners ? [[4, c.slant ? 14 : 4], [W - 4, 4], [4, H - 4], [W - 4, H - 4]]
    .map(([x, y]) => `<rect x="${x - (x < W / 2 ? 0 : 14)}" y="${y - (y < H / 2 ? 0 : 14)}" width="14" height="14" rx="3" fill="#c9ccd1" stroke="#6b6f76" stroke-width="1"/>`).join("") : "";
  return `<svg class="cabsvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${t("Desenho de gabinete {size}", { size: c.size })}">
    <defs>
      <pattern id="bw-${uid}" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#d9cfb4"/><path d="M0 1.5h3M3 4.5h3M1.5 0v3M4.5 3v3" stroke="#a89c7c" stroke-width="1.2"/></pattern>
      <pattern id="sp-${uid}" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#2b2b2b"/><circle cx="1" cy="1" r=".7" fill="#bdbdbd"/><circle cx="3" cy="3" r=".5" fill="#8a8a8a"/></pattern>
      <pattern id="ms-${uid}" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#161617"/><path d="M0 0l4 4M4 0l-4 4" stroke="#2c2c2f" stroke-width=".8"/></pattern>
      <pattern id="sv-${uid}" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#9aa0a8"/><path d="M0 2h4M2 0v4" stroke="#7c828a" stroke-width=".7"/></pattern>
      <pattern id="wh-${uid}" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="#d8c79a"/><path d="M0 2.5h5" stroke="#b8a576" stroke-width="1"/></pattern>
      <pattern id="dm-${uid}" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="#5a4630"/><path d="M4 0L8 4L4 8L0 4Z" fill="none" stroke="#a38a5c" stroke-width="1"/></pattern>
      <pattern id="ox-${uid}" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#5a2a24"/><path d="M0 0l4 4" stroke="#7a3c32" stroke-width=".8"/></pattern>
      <pattern id="tw-${uid}" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="#c8ad78"/><path d="M0 8L8 0M-2 2L2 -2M6 10L10 6" stroke="#9c8250" stroke-width="1.6"/></pattern>
      <linearGradient id="sh-${uid}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".14"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></linearGradient>
    </defs>
    <path d="${body}" fill="${tolex}" stroke="rgb(0 0 0 / .6)" stroke-width="1.5"/>
    ${L.topLip ? `<rect x="4" y="4" width="${W - 8}" height="7" fill="${L.topLip}" opacity=".9"/>` : ""}
    ${L.orangeFrame ? `<path d="${grillPath}" fill="none" stroke="#e8762c" stroke-width="8"/>` : ""}
    <path d="${grillPath}" fill="${grillFill}"/>
    ${cones}
    <path d="${grillPath}" fill="none" stroke="${L.piping}" stroke-width="2.2"/>
    <rect x="${W / 2 - 14}" y="${gy + (c.slant ? -2 : 6)}" width="28" height="6" rx="2" fill="${L.plate}" opacity=".95"/>
    ${corners}
    <path d="${body}" fill="url(#sh-${uid})"/>
  </svg>`;
}
