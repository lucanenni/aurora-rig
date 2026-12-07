// Presets iniciais. Valores no formato do pedal:
// type 0–8, gain 0–7, tone 0–15, reverb 0–15, feedback 0–127, volume 0–127, time 0–31,
// mix 0–118, modulation 0–15 (0–6 chorus, 7–8 off, 9–15 phaser), cabinet 0–8, seções 0/1.
const p = (type, gain, tone, volume, cabinet, reverb, mix = 0, feedback = 30, time = 10, modulation = 8, extra = {}) => ({
  type, gain, tone, volume, cabinet, reverb, mix, feedback, time, modulation,
  irSection: 1, delaySection: mix > 0 || modulation < 7 || modulation > 8 ? 1 : 0, toneSection: 1, ...extra,
});

// Baixo (CUBE Baby Bass): mesmos bytes, outros knobs (mapa do CubeSuite oficial, ver protocol.js).
// time 0–127, space 0–30, mod 0–14, comp 0–8, bass/mid/treb 0–127 (64 = meio), boost 0–127.
// O que cada valor de MOD faz ainda não foi conferido no pedal: os presets deixam MOD em 0.
const pb = ({ vol = 90, cab = 1, time = 40, space = 0, mod = 0, comp = 2, bass = 64, mid = 64, treb = 64, boost = 0 } = {}) => ({
  volume: vol, cabinet: cab, reverb: time, mix: space, feedback: mod, time: comp,
  modulation: bass, tone: mid, gain: treb, type: boost,
  irSection: 1, delaySection: space > 0 || mod > 0 ? 1 : 0, toneSection: 1,
});

// Violão (CUBE Baby AC): time 0–127, space 0–31, mod 0–15, anti fb 0–8, comp 0–8, bass/mid/treb 0–127 (64 = meio).
const pa = ({ vol = 90, cab = 1, time = 40, space = 0, mod = 0, antifb = 2, comp = 2, bass = 64, mid = 64, treb = 64 } = {}) => ({
  volume: vol, cabinet: cab, reverb: time, mix: space, feedback: mod, time: antifb,
  modulation: comp, tone: bass, gain: mid, type: treb,
  irSection: 1, delaySection: space > 0 || mod > 0 ? 1 : 0, toneSection: 1,
});

export const STARTER = [
  // guitarra
  { model: "guitar", name: "Limpo cristalino", tags: ["limpo", "pop", "worship"], params: p(0, 1, 10, 90, 2, 6, 18, 25, 12, 3) },
  { model: "guitar", name: "Funk limpo", tags: ["limpo", "funk"], params: p(1, 1, 12, 92, 1, 2) },
  { model: "guitar", name: "Blues crocante", tags: ["blues", "crunch"], params: p(2, 3, 8, 88, 3, 5) },
  { model: "guitar", name: "Rock clássico", tags: ["rock", "crunch"], params: p(3, 4, 9, 86, 4, 4, 10, 20, 9) },
  { model: "guitar", name: "Solo com delay", tags: ["solo", "rock"], params: p(4, 5, 10, 90, 5, 5, 35, 45, 16) },
  { model: "guitar", name: "Hard rock", tags: ["rock", "distorção"], params: p(5, 6, 9, 84, 6, 3) },
  { model: "guitar", name: "Metal moderno", tags: ["metal", "distorção"], params: p(8, 7, 11, 80, 8, 2) },
  { model: "guitar", name: "Indie phaser", tags: ["indie", "modulação"], params: p(2, 3, 9, 88, 3, 6, 0, 30, 10, 12) },
  { model: "guitar", name: "Ambiente", tags: ["ambiente", "worship"], params: p(0, 0, 9, 88, 2, 12, 60, 70, 24, 2) },
  // baixo (knobs do Baixo: COMP, BASS, MID, TREB, BOOST)
  { model: "bass", name: "Baixo limpo redondo", tags: ["limpo", "pop"], params: pb({ comp: 2, bass: 76, mid: 60, treb: 56 }) },
  { model: "bass", name: "Slap brilhante", tags: ["slap", "funk"], params: pb({ comp: 6, bass: 72, mid: 46, treb: 92, boost: 10 }) },
  { model: "bass", name: "Rock com drive", tags: ["rock", "drive"], params: pb({ comp: 3, bass: 76, mid: 76, treb: 70, boost: 90 }) },
  { model: "bass", name: "Ganho no máximo", tags: ["pesado", "stoner"], params: pb({ comp: 3, bass: 90, mid: 52, treb: 72, boost: 127, vol: 84 }) },
  { model: "bass", name: "Ambiente", tags: ["ambiente", "worship"], params: pb({ comp: 3, bass: 70, mid: 60, treb: 64, space: 18, time: 60 }) },
  // violão (knobs do AC: ANTI FB, COMP, BASS, MID, TREB)
  { model: "acoustic", name: "Violão natural", tags: ["limpo", "mpb"], params: pa({ comp: 2, bass: 60, mid: 64, treb: 70 }) },
  { model: "acoustic", name: "Dedilhado com sala", tags: ["ambiente", "worship"], params: pa({ comp: 3, bass: 62, mid: 60, treb: 72, space: 12, time: 50 }) },
  { model: "acoustic", name: "Palco sem microfonia", tags: ["ao vivo", "palco"], params: pa({ antifb: 6, comp: 4, bass: 52, mid: 66, treb: 66 }) },
  { model: "acoustic", name: "Batida brilhante", tags: ["pop", "batida"], params: pa({ comp: 5, bass: 56, mid: 54, treb: 84 }) },
];

// ---------------------------------------------------------------------------
// Clássicos: ajustes da CUBE que se aproximam do caráter de pedais famosos.
// É aproximação (a CUBE não tem o circuito deles). Nomes e visual são próprios;
// o pedal de referência aparece só como descrição ("estilo …").
// amps (guitarra): 0 Power-Zone Clean · 1 US Gold 100 Clean · 2 Two Stone Coral OD · 3 Doctor3 B
//                  4 Cali JP A · 5 Day Tripper OD · 6 Shittcow Dist · 7 Wo Stone Coral OD · 8 Mr Smith Dist
// p(type, gain, tone, volume, cabinet, reverb, mix, feedback, time, modulation)
export const CLASSICS = [
  // drive
  { id: "green", model: "guitar", kind: "drive", color: "#2f8f4e", name: "Green Drive", ref: "estilo Tube Screamer",
    desc: "Overdrive com médios na frente, o blues-rock dos anos 80.", params: p(2, 3, 9, 92, 3, 3) },
  { id: "gold", model: "guitar", kind: "drive", color: "#c9a443", name: "Gold Horse", ref: "estilo Klon Centaur",
    desc: "Drive transparente, só empurra o amp limpo.", params: p(3, 2, 10, 94, 3, 3) },
  { id: "bluesy", model: "guitar", kind: "drive", color: "#3a68c4", name: "Blue Breaker", ref: "estilo Blues Driver",
    desc: "Crunch dinâmico que limpa quando você toca leve.", params: p(4, 3, 9, 90, 2, 4) },
  // fuzz
  { id: "muff", model: "guitar", kind: "fuzz", color: "#a9adb5", name: "Big Wall", ref: "estilo Big Muff",
    desc: "Fuzz grosso com muita sustentação, parede de som.", params: p(7, 7, 6, 82, 6, 3) },
  { id: "face", model: "guitar", kind: "fuzz", color: "#c8413a", name: "Round Fuzz", ref: "estilo Fuzz Face",
    desc: "Fuzz vintage, aberto e rasgado, anos 60.", params: p(5, 6, 8, 86, 2, 4) },
  // distorção
  { id: "orange", model: "guitar", kind: "dist", color: "#e6792c", name: "Orange Dist", ref: "estilo DS-1",
    desc: "Distorção brilhante e direta do rock e punk.", params: p(6, 5, 10, 86, 4, 2) },
  { id: "rodent", model: "guitar", kind: "dist", color: "#2a2b2e", name: "Black Rodent", ref: "estilo RAT",
    desc: "Distorção áspera entre o drive e o fuzz.", params: p(6, 6, 8, 84, 5, 2) },
  { id: "zone", model: "guitar", kind: "dist", color: "#3b3f46", name: "Metal Area", ref: "estilo Metal Zone",
    desc: "Ganho alto e agudos marcados para metal.", params: p(8, 7, 12, 80, 8, 2) },
  // modulação
  { id: "clone", model: "guitar", kind: "mod", color: "#6fa4d8", name: "Small Choir", ref: "estilo Small Clone",
    desc: "Chorus líquido do grunge, sobre um limpo.", params: p(1, 1, 9, 92, 2, 4, 0, 30, 10, 5) },
  { id: "phase", model: "guitar", kind: "mod", color: "#f08a24", name: "Phase Orange", ref: "estilo Phase 90",
    desc: "Phaser lento sobre distorção, rock dos anos 70/80.", params: p(6, 5, 9, 86, 4, 3, 0, 30, 10, 11) },
  // delay / reverb
  { id: "echo", model: "guitar", kind: "space", color: "#8c5a3c", name: "Tape Echo", ref: "estilo Memory Man",
    desc: "Eco analógico com repetições que se perdem.", params: p(0, 1, 8, 90, 2, 4, 45, 55, 18, 2) },
  { id: "grail", model: "guitar", kind: "space", color: "#9aa3ad", name: "Holy Hall", ref: "estilo Holy Grail",
    desc: "Reverb grande de sala sobre um limpo.", params: p(1, 1, 9, 90, 2, 12) },
  // guitarra: segunda leva
  { id: "sd1", model: "guitar", kind: "drive", color: "#e9c832", name: "Yellow Push", ref: "estilo Boss SD-1",
    desc: "Overdrive assimétrico com agudo um pouco mais aberto.", params: p(2, 3, 10, 90, 3, 3) },
  { id: "ocd", model: "guitar", kind: "drive", color: "#e7e2d6", name: "Clear Drive", ref: "estilo Fulltone OCD",
    desc: "Drive de amp aberto, do crunch ao rock pesado.", params: p(5, 5, 9, 88, 4, 3) },
  { id: "bloom", model: "guitar", kind: "drive", color: "#4f6d8a", name: "Blues Bloom", ref: "estilo Marshall Bluesbreaker",
    desc: "Crunch suave com graves cheios, quase sem compressão.", params: p(3, 3, 8, 92, 2, 4) },
  { id: "royal", model: "guitar", kind: "drive", color: "#6b3fa0", name: "Royal Tone", ref: "estilo King of Tone",
    desc: "Drive dinâmico que responde ao volume da guitarra.", params: p(4, 4, 9, 90, 3, 3) },
  { id: "bender", model: "guitar", kind: "fuzz", color: "#b07a3a", name: "Bender Fuzz", ref: "estilo Tone Bender",
    desc: "Fuzz britânico dos anos 60, rasgado e com médios.", params: p(5, 7, 9, 84, 2, 3) },
  { id: "factory", model: "guitar", kind: "fuzz", color: "#4a7f8c", name: "Factory Fuzz", ref: "estilo Fuzz Factory",
    desc: "Fuzz extremo, cheio de sustentação e agudo.", params: p(7, 7, 11, 80, 6, 2) },
  { id: "saw", model: "guitar", kind: "dist", color: "#8a1c1c", name: "Swedish Saw", ref: "estilo Boss HM-2",
    desc: "Serra sueca: muito ganho, graves e agudos no talo.", params: p(8, 7, 13, 80, 8, 2) },
  { id: "guv", model: "guitar", kind: "dist", color: "#6e7b3a", name: "Guv Box", ref: "estilo Marshall Guv'nor",
    desc: "Distorção de Marshall num pedal, rock britânico.", params: p(6, 5, 9, 86, 4, 3) },
  { id: "plus", model: "guitar", kind: "dist", color: "#f4a300", name: "Plus Dist", ref: "estilo MXR Distortion+",
    desc: "Distorção simples e crua do rock dos anos 70.", params: p(5, 6, 10, 86, 3, 2) },
  { id: "beod", model: "guitar", kind: "dist", color: "#5a3a28", name: "Brown Eye", ref: "estilo Friedman BE-OD",
    desc: "High gain moderno com médios fortes.", params: p(4, 6, 10, 84, 5, 2) },
  { id: "ce2", model: "guitar", kind: "mod", color: "#4aa3a8", name: "Water Chorus", ref: "estilo Boss CE-2",
    desc: "Chorus quente e largo dos anos 80.", params: p(0, 1, 10, 92, 2, 4, 0, 30, 10, 3) },
  { id: "vibe", model: "guitar", kind: "mod", color: "#7a4a9e", name: "Vibe Swirl", ref: "estilo Uni-Vibe",
    desc: "Ondulação psicodélica sobre um crunch.", params: p(2, 3, 8, 88, 3, 3, 0, 30, 10, 13) },
  { id: "dd3", model: "guitar", kind: "space", color: "#d9dce1", name: "White Echo", ref: "estilo Boss DD-3",
    desc: "Delay digital limpo, repetições definidas.", params: p(1, 1, 10, 90, 2, 3, 40, 40, 14, 8) },
  { id: "slap", model: "guitar", kind: "space", color: "#2f6b4f", name: "Slap Tape", ref: "estilo Echoplex",
    desc: "Slapback curto do rockabilly e do country.", params: p(3, 3, 9, 90, 3, 2, 35, 10, 4, 8) },
  { id: "spring", model: "guitar", kind: "space", color: "#c0b8a8", name: "Spring Tank", ref: "estilo reverb de mola Fender",
    desc: "Mola cheia de surf sobre um limpo.", params: p(1, 1, 10, 90, 1, 10) },
  { id: "cloud", model: "guitar", kind: "space", color: "#4f7fd0", name: "Cloud Space", ref: "estilo Strymon BigSky",
    desc: "Delay longo e reverb grande para ambiências.", params: p(0, 0, 9, 88, 2, 14, 70, 80, 28, 2) },
  // baixo: a CUBE Baby Bass não tem knob de gain; o "drive" vem do BOOST com o EQ
  { id: "bcomp", model: "bass", kind: "comp", color: "#2c6e8f", name: "Comp Squeeze", ref: "estilo MXR Bass Compressor",
    desc: "Compressão firme, notas iguais e sustentadas.", params: pb({ comp: 6, boost: 10 }) },
  { id: "bslapc", model: "bass", kind: "comp", color: "#3f8f7a", name: "Slap Comp", ref: "estilo Keeley Bassist",
    desc: "Compressor rápido com agudo aberto para slap.", params: pb({ comp: 7, bass: 60, mid: 50, treb: 92, boost: 8 }) },
  { id: "bdrive", model: "bass", kind: "drive", color: "#4b4f57", name: "Bass Driver", ref: "estilo SansAmp Bass Driver",
    desc: "Grave firme, médio na frente e presença.", params: pb({ comp: 3, bass: 80, mid: 70, treb: 80, boost: 90 }) },
  { id: "bvt", model: "bass", kind: "drive", color: "#b8463a", name: "Valve Bass", ref: "estilo VT Bass",
    desc: "Amp valvulado grande, gordo e quente.", params: pb({ comp: 2, bass: 88, mid: 64, treb: 52, boost: 70 }) },
  { id: "bodb", model: "bass", kind: "drive", color: "#2f6fb0", name: "Blue Low Drive", ref: "estilo ODB-3",
    desc: "Ataque e médios para rock.", params: pb({ comp: 2, bass: 70, mid: 80, treb: 72, boost: 100 }) },
  { id: "bgrit", model: "bass", kind: "drive", color: "#1f2124", name: "Dark Grit", ref: "estilo Darkglass B7K",
    desc: "Moderno: grave cheio, médio e agudo rasgando.", params: pb({ comp: 4, bass: 72, mid: 88, treb: 90, boost: 115 }) },
  { id: "bmuff", model: "bass", kind: "drive", color: "#7d8188", name: "Bass Wall", ref: "estilo Big Muff Bass",
    desc: "Boost no máximo e médio cavado, o mais perto de um fuzz.", params: pb({ comp: 3, bass: 96, mid: 40, treb: 70, boost: 127, vol: 82 }) },
  { id: "bvint", model: "bass", kind: "eq", color: "#c8813a", name: "Vintage Low", ref: "estilo Aguilar Tone Hammer",
    desc: "Pré de estúdio: grave redondo e agudo macio.", params: pb({ comp: 3, bass: 80, mid: 60, treb: 50, boost: 30 }) },
  { id: "bscoop", model: "bass", kind: "eq", color: "#9aa3ad", name: "Modern Scoop", ref: "estilo Markbass VLE",
    desc: "Médio cavado, grave e agudo em evidência.", params: pb({ comp: 3, bass: 90, mid: 40, treb: 85, boost: 20 }) },
  { id: "bhall", model: "bass", kind: "space", color: "#5b2a86", name: "Low Hall", ref: "estilo Holy Grail",
    desc: "Ambiência para post-rock e worship.", params: pb({ comp: 3, bass: 70, mid: 60, space: 22, time: 50 }) },
  { id: "bebs", model: "bass", kind: "comp", color: "#3a5a7a", name: "Studio Squash", ref: "estilo EBS MultiComp",
    desc: "Compressão de estúdio, macia e transparente.", params: pb({ comp: 5, bass: 68, mid: 62, treb: 70, boost: 12 }) },
  { id: "bm80", model: "bass", kind: "drive", color: "#c23a3a", name: "Bass DI Plus", ref: "estilo MXR M-80",
    desc: "Pré com drive misturado ao limpo, rock e metal.", params: pb({ comp: 3, bass: 78, mid: 72, treb: 78, boost: 80 }) },
  { id: "bscr", model: "bass", kind: "drive", color: "#2b2b2b", name: "Studio Grit", ref: "estilo Ampeg SCR-DI",
    desc: "Valvulado de estúdio, grave gordo e médio redondo.", params: pb({ comp: 3, bass: 84, mid: 70, treb: 60, boost: 60 }) },
  { id: "bwool", model: "bass", kind: "fuzz", color: "#6a5c3a", name: "Wool Fuzz", ref: "estilo Woolly Mammoth",
    desc: "Fuzz de baixo com muito grave e boost no máximo.", params: pb({ comp: 2, bass: 100, mid: 48, treb: 58, boost: 127, vol: 80 }) },
  { id: "bjazz", model: "bass", kind: "eq", color: "#3c3c40", name: "Jazz Warmth", ref: "estilo Sadowsky preamp",
    desc: "Grave encorpado e brilho discreto, som de estúdio.", params: pb({ comp: 3, bass: 78, mid: 66, treb: 62, boost: 20 }) },
  { id: "broom", model: "bass", kind: "space", color: "#556b8a", name: "Small Room", ref: "estilo reverb de sala curta",
    desc: "Ambiência curta que não embola o grave.", params: pb({ comp: 3, bass: 70, mid: 62, space: 10, time: 20 }) },
  // violão (CUBE Baby AC): ANTI FB, COMP e EQ; ambiência no SPACE
  { id: "venue", model: "acoustic", kind: "eq", color: "#2a2a2a", name: "Stage DI", ref: "estilo LR Baggs Venue DI",
    desc: "Pré de palco: médio claro e corte de microfonia.", params: pa({ antifb: 4, comp: 3, bass: 56, mid: 66, treb: 70 }) },
  { id: "aura", model: "acoustic", kind: "eq", color: "#8a5a2b", name: "Body Image", ref: "estilo Fishman Aura",
    desc: "Corpo de violão microfonado, grave mais natural.", params: pa({ comp: 2, bass: 68, mid: 62, treb: 66, cab: 3 }) },
  { id: "plat", model: "acoustic", kind: "comp", color: "#1e5b8a", name: "Strum Comp", ref: "estilo Fishman Platinum Pro",
    desc: "Compressão para batida, volume sempre igual.", params: pa({ comp: 6, bass: 58, mid: 62, treb: 74 }) },
  { id: "ad2", model: "acoustic", kind: "eq", color: "#c03030", name: "Feedback Guard", ref: "estilo Boss AD-2",
    desc: "Anti-feedback no máximo para palco barulhento.", params: pa({ antifb: 8, comp: 3, bass: 50, mid: 64, treb: 64 }) },
  { id: "ahall", model: "acoustic", kind: "space", color: "#7a2f4a", name: "Wood Hall", ref: "estilo TC Hall of Fame",
    desc: "Sala grande para dedilhado e voz e violão.", params: pa({ comp: 3, bass: 62, mid: 62, treb: 68, space: 20, time: 60 }) },
];
