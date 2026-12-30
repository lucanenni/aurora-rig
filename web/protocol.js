// Protocolo SysEx do CUVAVE / M-VAVE CUBE Baby (guitarra e baixo).
// Mapa conferido no pedal real e no tráfego do programa oficial (CubeSuite).
// Projeto independente, não afiliado à M-VAVE/CUVAVE.
//
// Mensagem: F0 <7bit( 00 59 <tipo> <len24 LE> <conteúdo> <checksum> )> F7
// checksum = (~soma(conteúdo)) & 0xFF

export const MSG = { ACK: 0x00, IDENTITY: 0x11, ERASE: 0x21, MEM_WRITE: 0x22, MEM_READ: 0x23 };

export const SLOTS = ["A", "B", "C"];
export const SLOT_BYTES = 16;
export const BANK_BYTES = 48;
export const BANK_MEMORY = 5;
export const BANK_ADDRESS = 0x00000000;
export const LIVE_MEMORY = 5;
export const LIVE_BASE = 0x80000000;
export const MAX_READ_BYTES = 64; // leituras maiores já travaram o pedal

// Ordem = offset do byte dentro do slot de 16 bytes
export const PARAMS = [
  "type", "gain", "tone", "reverb", "feedback", "volume", "time",
  "mix", "modulation", "cabinet", "irSection", "delaySection", "toneSection",
];
export const PARAM_MAX = {
  type: 8, gain: 7, tone: 15, reverb: 15, feedback: 127, volume: 127, time: 31,
  mix: 118, modulation: 15, cabinet: 8, irSection: 1, delaySection: 1, toneSection: 1,
};
export const MOD_OFF = 8; // 0–6 chorus, 7–8 desligado, 9–15 phaser

// Cada versão da CUBE Baby tem os mesmos 10 knobs e 3 footswitches, com outra serigrafia.
// knobs: [byte do preset (nome usado na guitarra), serigrafia, nome, tipo de valor, seção do footswitch],
// na ordem física do painel (esquerda → direita). A regra é a mesma nas três versões:
// a posição do knob no painel define o byte (posições 1–10 → bytes 5, 9, 3, 7, 4, 6, 8, 2, 1, 0).
// Guitarra: conferida no pedal real (07/12/2026).
// Baixo e Violão: mapa e faixas tirados do programa oficial CubeSuite V2.8.10 (telas BabyBassDlg e
// CCubeBabyCAIREditDlg, análise estática em 07/12/2026); ainda não testados num pedal dessas versões.
// max: faixa de cada byte quando difere da guitarra.
const GUITAR_AMPS = [
  ["Power-Zone Clean", "Limpo"],
  ["US Gold 100 Clean", "Limpo"],
  ["Two Stone Coral OD", "Overdrive"],
  ["Doctor3 B", "Overdrive"],
  ["Cali JP A", "Overdrive"],
  ["Day Tripper OD", "Distorção"],
  ["Shittcow Dist", "Distorção"],
  ["Wo Stone Coral OD", "Distorção"],
  ["Mr Smith Dist", "Distorção"],
];
export const MODELS = {
  guitar: {
    label: "Guitarra", maker: "CUVAVE", name: "CUBE Baby", badge: "", verified: true, irOk: true,
    // gabinetes de fábrica, segundo o manual do fabricante (2024): tamanho e referência de som
    factoryCabs: [["1x12", "estilo Line 6 Vetta"], ["4x12", "estilo Marshall 1960AV"], ["4x12", "estilo Marshall 1960A T75"],
      ["2x12", "estilo VHT Deliverance"], ["2x12", "estilo Soldano"], ["4x12", "estilo 5150 + Mesa Oversized"],
      ["4x12", "estilo JSX + Mesa Stiletto"], ["4x12", "estilo Diezel V30"]],
    // Presets de fábrica (tabela de 48 bytes do CubeSuite V2.8.10; idêntica ao banco original de um pedal real).
    factory: "07 07 09 05 34 41 14 1e 07 04 01 01 01 00 00 00 04 02 05 05 2c 46 17 1e 07 05 01 01 01 00 00 00 01 07 07 05 34 6f 14 0c 05 02 01 01 01 00 00 00", tunerRange: [60, 1000], amps: GUITAR_AMPS,
    knobs: [
      ["volume", "VOLUME", "Volume", "pct", "master"],
      ["cabinet", "IR CAB", "IR Cab", "cab", "irSection"],
      ["reverb", "REVERB", "Reverb", "steps", "irSection"],
      ["mix", "MIX", "Mix", "pct", "delaySection"],
      ["feedback", "FB", "Feedback", "pct", "delaySection"],
      ["time", "TIME", "Time", "steps", "delaySection"],
      ["modulation", "MOD", "Mod", "mod", "delaySection"],
      ["tone", "TONE", "Tone", "steps", "toneSection"],
      ["gain", "GAIN", "Gain", "steps", "toneSection"],
      ["type", "TYPE", "Type", "amp", "toneSection"],
    ],
    // [rótulo do footswitch, nome do bloco, descrição]
    sections: {
      irSection: ["IR CAB · REVERB", "IR Cab e Reverb", "gabinete e ambiência"],
      delaySection: ["DELAY · MOD", "Mod e Delay", "chorus, phaser e eco"],
      toneSection: ["TONE · AMP", "Amp", "pré-amplificador"],
    },
    chain: ["toneSection", "delaySection", "irSection"], // ordem do sinal na Pedaleira
  },
  bass: {
    label: "Baixo", maker: "M-VAVE", name: "CUBE Baby Bass", badge: "BASS", verified: true,
    // 09/12/2026: os 8 gabinetes lidos num Bass real (chip 20530, base 0x69000, mesmo formato); gravação ainda não testada
    irOk: "read", tunerRange: [28, 450], amps: [],
    knobs: [
      ["volume", "VOLUME", "Volume", "pct", "master"],
      ["cabinet", "IR CAB", "IR Cab", "cab", "irSection"],
      ["reverb", "TIME", "Time", "pct", "delaySection"],
      ["mix", "SPACE", "Space", "steps", "delaySection"],
      ["feedback", "MOD", "Mod", "steps", "delaySection"],
      ["time", "COMP", "Comp", "steps", "toneSection"],
      ["modulation", "BASS", "Bass", "pct", "toneSection"],
      ["tone", "MID", "Mid", "pct", "toneSection"],
      ["gain", "TREB", "Treble", "pct", "toneSection"],
      ["type", "BOOST", "Boost", "pct", "toneSection"],
    ],
    max: { type: 127, gain: 127, tone: 127, reverb: 127, feedback: 14, volume: 127, time: 8, mix: 30, modulation: 127, cabinet: 8 },
    defaults: { type: 0, gain: 64, tone: 64, reverb: 40, feedback: 0, volume: 90, time: 2, mix: 6, modulation: 64, cabinet: 1 },
    sections: {
      irSection: ["IR CAB", "IR Cab", "gabinete"],
      delaySection: ["SPACE · MOD", "Space e Mod", "reverb, eco e modulação"],
      toneSection: ["COMP · EQ", "Comp e EQ", "compressor, graves, médios, agudos e boost"],
    },
    chain: ["irSection", "delaySection", "toneSection"],
  },
  acoustic: {
    label: "Violão", maker: "M-VAVE", name: "CUBE Baby AC", badge: "AC", verified: true,
    // Mapa de knobs e endereço dos gabinetes conferidos por outro editor num CUBE Baby AC real (ainda não por nós).
    irOk: "community",
    factory: "09 04 32 50 07 64 04 0d 00 01 01 01 01 00 00 00 08 06 60 00 05 64 04 0e 00 02 01 01 01 00 00 00 1d 18 3f 00 07 64 04 0f 00 00 01 01 01 00 00 00", tunerRange: [60, 1000], amps: [],
    knobs: [
      ["volume", "VOLUME", "Volume", "pct", "master"],
      ["cabinet", "IR CAB", "IR Cab", "cab", "irSection"],
      ["reverb", "TIME", "Time", "pct", "delaySection"],
      ["mix", "SPACE", "Space", "steps", "delaySection"],
      ["feedback", "MOD", "Mod", "steps", "delaySection"],
      ["time", "ANTI FB", "Anti-feedback", "steps", "toneSection"],
      ["modulation", "COMP", "Comp", "steps", "toneSection"],
      ["tone", "BASS", "Bass", "pct", "toneSection"],
      ["gain", "MID", "Mid", "pct", "toneSection"],
      ["type", "TREB", "Treble", "pct", "toneSection"],
    ],
    max: { type: 127, gain: 127, tone: 127, reverb: 127, feedback: 15, volume: 127, time: 8, mix: 31, modulation: 8, cabinet: 8 },
    defaults: { type: 64, gain: 64, tone: 64, reverb: 40, feedback: 0, volume: 90, time: 2, mix: 8, modulation: 2, cabinet: 1 },
    sections: {
      irSection: ["IR CAB", "IR Cab", "corpo do violão (IR)"],
      delaySection: ["SPACE · MOD", "Space e Mod", "reverb, eco e modulação"],
      toneSection: ["FB · EQ", "Anti-feedback e EQ", "microfonia, compressor e equalizador"],
    },
    chain: ["irSection", "delaySection", "toneSection"],
  },
};

// A faixa de cada byte muda com a versão: PARAM_MAX passa a valer para o modelo escolhido.
const GUITAR_MAX = { ...PARAM_MAX };
export function useModel(model) {
  Object.assign(PARAM_MAX, GUITAR_MAX, MODELS[model]?.max || {});
}
/** Limita os valores pela faixa de uma versão qualquer (timbres de outra versão guardados na biblioteca). */
export function clampParamsFor(p, model) {
  const max = { ...GUITAR_MAX, ...(MODELS[model]?.max || {}) };
  return Object.fromEntries(PARAMS.map((n) => [n, Math.max(0, Math.min(max[n], Math.round(Number(p?.[n] ?? 0) || 0)))]));
}
// Valores do "Reset" para a versão (seções ligadas, menos mod/delay na guitarra).
const GUITAR_DEFAULTS = { type: 0, gain: 2, tone: 8, reverb: 4, feedback: 30, volume: 90, time: 10, mix: 0, modulation: MOD_OFF, cabinet: 1 };
export function defaultsFor(model) {
  return { ...GUITAR_DEFAULTS, ...(MODELS[model]?.defaults || {}), irSection: 1, delaySection: model === "guitar" ? 0 : 1, toneSection: 1 };
}

// ---------------------------------------------------------------- 7 bits
export function encodeSevenBit(src) {
  const out = [];
  let bits = 0, acc = 0;
  for (const b of src) {
    acc = (acc | (b << (bits & 31))) >>> 0;
    bits += 1;
    for (;;) {
      out.push(acc & 0x7f);
      acc >>>= 7;
      if (bits < 7) break;
      bits -= 7;
    }
  }
  if (acc > 0) out.push(acc & 0x7f);
  const padded = Math.ceil((src.length * 8) / 7); // o pedal ignora mensagens sem esse preenchimento
  while (out.length < padded) out.push(0);
  return Uint8Array.from(out);
}

export function decodeSevenBit(src) {
  const out = [];
  let bits = 0, last = 0;
  for (const b of src) {
    const mask = bits === 0 ? 0 : 0xffffffff >>> (32 - bits);
    const acc = b & mask;
    if (bits > 0) out.push(((last & 0x7f) | (acc << (8 - bits))) & 0xff);
    last = b >>> bits;
    bits = (bits + 1) % 8;
  }
  if (last > 0) out.push(last);
  return Uint8Array.from(out);
}

// ---------------------------------------------------------------- envelope
const u24 = (d, o) => d[o] | (d[o + 1] << 8) | (d[o + 2] << 16);
const u32 = (d, o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
const w24 = (v) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff];
export const w32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];

export const checksum = (content) => ~content.reduce((s, b) => s + b, 0) & 0xff;

export function encodeEnvelope(type, content = []) {
  const c = Array.from(content);
  const clear = Uint8Array.from([0x00, 0x59, type, ...w24(c.length), ...c, checksum(c)]);
  return Uint8Array.from([0xf0, ...encodeSevenBit(clear), 0xf7]);
}

export function decodeEnvelope(sysex) {
  if (sysex.length < 2 || sysex[0] !== 0xf0 || sysex[sysex.length - 1] !== 0xf7) throw new Error("sem F0/F7");
  let clear = decodeSevenBit(sysex.subarray(1, sysex.length - 1));
  if (clear.length < 6) throw new Error("payload curto");
  if (clear[0] !== 0x00 || clear[1] !== 0x59) throw new Error("assinatura desconhecida");
  const declared = u24(clear, 3);
  const expected = 7 + declared;
  if (clear.length === expected - 1) clear = Uint8Array.from([...clear, 0]); // checksum 0x00 some na decodificação
  if (clear.length !== expected) throw new Error(`tamanho ${clear.length} ≠ ${expected}`);
  const content = clear.subarray(6, 6 + declared);
  const sum = clear[6 + declared];
  return { type: clear[2], content, checksumValid: sum === checksum(Array.from(content)) };
}

// ---------------------------------------------------------------- pedidos
export const identityRequest = () => encodeEnvelope(MSG.IDENTITY);
export const readRequest = (mem, addr, len) => encodeEnvelope(MSG.MEM_READ, [mem, ...w32(addr), ...w24(len)]);
export const writeRequest = (mem, addr, data) =>
  encodeEnvelope(MSG.MEM_WRITE, [mem, ...w32(addr), ...w24(data.length), ...data]);

export function decodeMessage(sysex) {
  const env = decodeEnvelope(sysex);
  const c = env.content;
  if (env.type === MSG.IDENTITY) {
    if (!c.length) return { kind: "identity-request", env };
    let n = 0;
    while (n < c.length && n < 16 && c[n] >= 0x20 && c[n] <= 0x7e) n++;
    return { kind: "identity-response", env, name: String.fromCharCode(...c.subarray(0, n)).trim() };
  }
  if (env.type === MSG.ACK && c.length === 1) return { kind: "ack", env, accepted: c[0] === 0, raw: c[0] };
  if ((env.type === MSG.MEM_WRITE || env.type === MSG.MEM_READ) && c.length >= 8) {
    const m = { env, memory: c[0], address: u32(c, 1), length: u24(c, 5), data: c.slice(8) };
    if (env.type === MSG.MEM_WRITE) return { kind: "write-request", ...m };
    return { kind: m.data.length ? "read-response" : "read-request", ...m };
  }
  return { kind: "unknown", env };
}

// ---------------------------------------------------------------- presets
export const clamp = (name, v) => Math.max(0, Math.min(PARAM_MAX[name], Math.round(Number(v) || 0)));
export const clampParams = (p) => Object.fromEntries(PARAMS.map((n) => [n, clamp(n, p?.[n] ?? 0)]));
export function liveAddress(slot, name) {
  const s = SLOTS.indexOf(slot), k = PARAMS.indexOf(name);
  if (s < 0 || k < 0) throw new Error(`endereço ao vivo inválido (${slot}, ${name})`);
  return LIVE_BASE + s * SLOT_BYTES + k;
}

export function decodeBank(data) {
  if (data.length !== BANK_BYTES) throw new Error(`banco precisa ter ${BANK_BYTES} bytes (veio ${data.length})`);
  const bank = { raw: Uint8Array.from(data) };
  SLOTS.forEach((s, i) => {
    bank[s] = Object.fromEntries(PARAMS.map((n, k) => [n, data[i * SLOT_BYTES + k]]));
  });
  return bank;
}

/** Monta os 48 bytes preservando os bytes 13–15 de cada slot (não documentados). */
// model: de qual versão são os valores (um arquivo pode ser de outra); sem ele, vale a versão escolhida.
export function encodeBank(slots, baseRaw, model) {
  const out = baseRaw?.length === BANK_BYTES ? Uint8Array.from(baseRaw) : new Uint8Array(BANK_BYTES);
  SLOTS.forEach((s, i) => {
    const p = model ? clampParamsFor(slots[s], model) : clampParams(slots[s]);
    PARAMS.forEach((n, k) => { out[i * SLOT_BYTES + k] = p[n]; });
  });
  return out;
}

export function modLabel(v) {
  if (v <= 6) return `Chorus ${v + 1}/7`;
  if (v <= 8) return "Desligado";
  return `Phaser ${v - 8}/7`;
}
export const cabLabel = (v) => (v === 0 ? "Sem gabinete" : `Gabinete ${v}`);

export const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(" ");
