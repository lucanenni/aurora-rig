// Transporte Web MIDI + cliente do CUBE Baby (fila serial: o pedal não lida com pedidos simultâneos).
import * as P from "./protocol.js";
import * as IR from "./ir.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const AVOID = /wavetable|gs synth|microsoft|midi mapper/i;
const PREFER = /cube|usb.?midi|sinco|m-?vave|cuvave/i;

export class CubeClient extends EventTarget {
  constructor() {
    super();
    this.access = null;
    this.input = null;
    this.output = null;
    this.waiters = [];
    this.chain = Promise.resolve();
    this.name = "";
  }

  log(dir, text) { this.dispatchEvent(new CustomEvent("log", { detail: { dir, text, t: Date.now() } })); }

  async init() {
    if (!navigator.requestMIDIAccess) throw new Error("Este navegador não tem Web MIDI. Use Chrome ou Edge.");
    this.access = await navigator.requestMIDIAccess({ sysex: true });
    this.access.onstatechange = (e) => {
      this.dispatchEvent(new CustomEvent("ports"));
      if (e.port === this.input && e.port.state === "disconnected") this.disconnect("cabo desconectado");
    };
    return this.ports();
  }

  ports() {
    const list = (m) => [...m.values()].map((p) => ({ id: p.id, name: p.name || p.id }));
    return { inputs: list(this.access.inputs), outputs: list(this.access.outputs) };
  }

  guess(list) {
    return (list.find((p) => PREFER.test(p.name)) || list.find((p) => !AVOID.test(p.name)) || list[0])?.id;
  }

  async connect(inId, outId) {
    this.disconnect();
    this.input = this.access.inputs.get(inId);
    this.output = this.access.outputs.get(outId);
    if (!this.input || !this.output) throw new Error("Escolha as portas de entrada e saída do pedal.");
    await this.input.open();
    await this.output.open();
    this.input.onmidimessage = (e) => this.onMessage(e.data);
    const id = await this.identify();
    this.name = id;
    return id;
  }

  disconnect(reason) {
    if (this.input) { this.input.onmidimessage = null; this.input.close?.(); }
    this.output?.close?.();
    const was = !!this.input;
    this.input = this.output = null;
    this.waiters.splice(0).forEach((w) => { clearTimeout(w.timer); w.reject(new Error("desconectado")); });
    if (was) this.dispatchEvent(new CustomEvent("disconnected", { detail: reason }));
  }

  get connected() { return !!this.output; }

  onMessage(data) {
    if (data[0] !== 0xf0) return;
    let msg;
    try { msg = P.decodeMessage(data); } catch (e) { this.log("in", `${P.toHex(data)}  (não decodificado: ${e.message})`); return; }
    this.log("in", `${msg.kind}  ${P.toHex(data)}`);
    for (const w of [...this.waiters]) {
      const r = w.match(msg);
      if (r !== undefined) { this.waiters.splice(this.waiters.indexOf(w), 1); clearTimeout(w.timer); w.resolve(r); return; }
    }
  }

  send(bytes, label) {
    if (!this.output) throw new Error("Pedal não conectado.");
    this.log("out", `${label}  ${P.toHex(bytes)}`);
    this.output.send(bytes);
  }

  /** Coloca na fila: envia e espera a resposta que `match` aceitar. */
  exchange(bytes, label, match, timeoutMs = 1500) {
    const drop = (w) => { const i = this.waiters.indexOf(w); if (i >= 0) this.waiters.splice(i, 1); };
    const run = async () => {
      // Depois de um "não respondeu", o ack atrasado ainda pode chegar. Os acks não dizem a que pedido
      // respondem: espera um pouco para que ele chegue sem dono e seja descartado, em vez de confirmar o próximo.
      if (this.desync) { this.desync = false; await sleep(600); }
      return new Promise((resolve, reject) => {
        const w = { match, resolve, reject };
        w.timer = setTimeout(() => {
          drop(w);
          this.desync = true;
          reject(new Error(`o pedal não respondeu (${label})`));
        }, timeoutMs);
        this.waiters.push(w);
        try { this.send(bytes, label); } catch (e) { clearTimeout(w.timer); drop(w); reject(e); }
      });
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => {});
    return p;
  }

  identify() {
    return this.exchange(P.identityRequest(), "identify",
      (m) => (m.kind === "identity-response" && m.env.checksumValid ? m.name : undefined));
  }

  /** Lê e só aceita a resposta íntegra (checksum certo e o tamanho pedido): ela pode virar backup ou base de gravação. */
  async readMemory(mem, addr, len) {
    if (len > P.MAX_READ_BYTES) throw new Error(`leitura limitada a ${P.MAX_READ_BYTES} bytes`);
    const r = await this.exchange(P.readRequest(mem, addr, len), `read ${mem}:${addr.toString(16)}+${len}`,
      (m) => (m.kind === "read-response" && m.memory === mem && m.address === addr
        ? (m.env.checksumValid && m.data.length === len ? m.data : new Error("a leitura chegou corrompida; tente de novo"))
        : undefined));
    if (r instanceof Error) throw r;
    return r;
  }

  /** Escreve e espera o ack. O ack "recusado" às vezes vem mesmo com o valor aplicado — por isso não lançamos erro. */
  writeMemory(mem, addr, data, timeoutMs = 1500) {
    return this.exchange(P.writeRequest(mem, addr, data), `write ${mem}:${addr.toString(16)}`,
      (m) => (m.kind === "ack" ? m.accepted : undefined), timeoutMs);
  }

  // ---------------------------------------------------------------- IR dos gabinetes
  /** Lê o setor inteiro (4096 bytes) do gabinete 1..8, em pedaços de 64 bytes. */
  async readIrSector(cab, onProgress) {
    const base = IR.irAddress(cab);
    const out = new Uint8Array(IR.IR_SECTOR);
    for (let o = 0; o < IR.IR_SECTOR; o += P.MAX_READ_BYTES) {
      const len = Math.min(P.MAX_READ_BYTES, IR.IR_SECTOR - o);
      const part = await this.readMemory(IR.IR_ROM_MEMORY, base + o, len);
      if (part.length !== len) throw new Error(`leitura veio com ${part.length} bytes em vez de ${len}`);
      out.set(part, o);
      onProgress?.((o + len) / IR.IR_SECTOR);
      await sleep(25);
    }
    return out;
  }

  erase(mem, addr) {
    return this.exchange(IR.eraseRequest(mem, addr), `erase ${mem}:${addr.toString(16)}`,
      (m) => (m.kind === "ack" ? m.accepted : undefined), 5000);
  }

  writeRegister(mem, addr, value) {
    return this.exchange(IR.registerRequest(mem, addr, value), `register ${mem}:${addr.toString(16)}=${value}`,
      (m) => (m.kind === "ack" ? m.accepted : undefined));
  }

  /**
   * Grava o setor do gabinete: apaga, escreve em blocos de 128 bytes e lê tudo de volta.
   * Devolve true só se o que voltou é idêntico ao que foi gravado.
   */
  async writeIrSector(cab, sector, onProgress) {
    if (sector.length !== IR.IR_SECTOR) throw new Error("setor precisa ter 4096 bytes");
    const base = IR.irAddress(cab);
    const steps = IR.IR_SECTOR / IR.IR_WRITE_CHUNK;
    this.flashing = true;
    try {
    await this.identify(); // resposta única: garante que nenhum ack antigo confirme o apagamento
    onProgress?.("apagando", 0);
    await this.erase(IR.IR_ROM_MEMORY, base);
    await sleep(300);
    // A flash só grava sobre setor apagado (tudo 0xFF). Se o apagamento não aconteceu, para aqui:
    // o gabinete que estava lá continua inteiro.
    const head = await this.readMemory(IR.IR_ROM_MEMORY, base, P.MAX_READ_BYTES);
    if (!head.every((b) => b === 0xff)) throw new Error("o pedal não apagou o gabinete; nada foi gravado");
    for (let o = 0, n = 0; o < IR.IR_SECTOR; o += IR.IR_WRITE_CHUNK, n++) {
      await this.writeMemory(IR.IR_ROM_MEMORY, base + o, Array.from(sector.subarray(o, o + IR.IR_WRITE_CHUNK)), 3000);
      onProgress?.("gravando", (n + 1) / steps);
      await sleep(40);
    }
    await sleep(300);
    const back = await this.readIrSector(cab, (f) => onProgress?.("conferindo", f));
    return IR.sameBytes(back, sector);
    } finally { this.flashing = false; }
  }

  /** Toca a IR na RAM do pedal, sem gravar (some ao trocar de gabinete ou desligar). */
  async auditionIr(samples, volume = 0.5) {
    const payload = IR.livePayload(samples, volume);
    await this.writeMemory(IR.IR_LIVE_MEMORY, IR.IR_LIVE_FLAG, [0]);
    await sleep(80);
    await this.writeRegister(IR.IR_LIVE_MEMORY, IR.IR_LIVE_FLAG, 1);
    await sleep(80);
    for (let o = 0; o < payload.length; o += IR.IR_WRITE_CHUNK) {
      await this.writeMemory(IR.IR_LIVE_MEMORY, IR.IR_LIVE_DATA + o, Array.from(payload.subarray(o, o + IR.IR_WRITE_CHUNK)));
      await sleep(40);
    }
    await this.writeRegister(IR.IR_LIVE_MEMORY, IR.IR_LIVE_DATA, payload.length);
    await sleep(80);
    await this.writeMemory(IR.IR_LIVE_MEMORY, IR.IR_LIVE_FLAG, [1]);
    await sleep(80);
    await this.writeRegister(IR.IR_LIVE_MEMORY, IR.IR_LIVE_FLAG, 1);
  }

  async readBank() {
    return P.decodeBank(await this.readMemory(P.BANK_MEMORY, P.BANK_ADDRESS, P.BANK_BYTES));
  }

  writeLive(slot, name, value) {
    if (this.flashing) return Promise.reject(new Error("espere terminar a gravação do gabinete"));
    return this.writeMemory(P.LIVE_MEMORY, P.liveAddress(slot, name), [P.clamp(name, value)]);
  }

  /** Grava os 48 bytes na memória persistente, espelha o slot ativo na RAM ao vivo e confere lendo de volta. */
  async saveBank(bytes, liveSlot) {
    if (bytes.length !== P.BANK_BYTES) throw new Error(`banco precisa ter ${P.BANK_BYTES} bytes`);
    await this.writeMemory(P.BANK_MEMORY, P.BANK_ADDRESS, Array.from(bytes), 5000);
    await sleep(250);
    const i = P.SLOTS.indexOf(liveSlot);
    for (let k = 0; k < P.PARAMS.length; k++) {
      await this.writeMemory(P.LIVE_MEMORY, P.LIVE_BASE + i * P.SLOT_BYTES + k, [bytes[i * P.SLOT_BYTES + k]]);
      await sleep(40);
    }
    await sleep(250);
    for (let attempt = 0; attempt < 2; attempt++) {
      const back = await this.readMemory(P.BANK_MEMORY, P.BANK_ADDRESS, P.BANK_BYTES);
      if (back.length === bytes.length && back.every((b, j) => b === bytes[j])) return true;
      await sleep(250);
    }
    return false;
  }
}

/** Pedal de mentira para testar a interface sem o aparelho. */
export class SimClient extends CubeClient {
  constructor() {
    super();
    this.mem = P.encodeBank({
      A: { type: 1, gain: 2, tone: 8, reverb: 5, feedback: 30, volume: 90, time: 10, mix: 20, modulation: 8, cabinet: 2, irSection: 1, delaySection: 0, toneSection: 1 },
      B: { type: 4, gain: 5, tone: 9, reverb: 4, feedback: 40, volume: 85, time: 14, mix: 30, modulation: 3, cabinet: 5, irSection: 1, delaySection: 1, toneSection: 1 },
      C: { type: 8, gain: 7, tone: 11, reverb: 3, feedback: 20, volume: 80, time: 8, mix: 10, modulation: 8, cabinet: 7, irSection: 1, delaySection: 0, toneSection: 1 },
    });
  }
  /** Setores de IR de mentira: caixas com curvas diferentes, para a tela de gabinetes. */
  simSector(cab) {
    this.rom ??= {};
    if (!this.rom[cab]) {
      const s = new Float32Array(IR.IR_SAMPLES);
      const decay = 0.9 + cab * 0.008, f = 0.05 + cab * 0.03;
      for (let i = 0; i < s.length; i++) s[i] = Math.exp(-i * (1 - decay)) * Math.cos(i * f) * (i < 2 ? 1 : 0.8);
      this.rom[cab] = IR.buildSector(s, { presence: [1, 0, 0, 0] });
    }
    return this.rom[cab];
  }
  async readIrSector(cab, onProgress) {
    for (let i = 1; i <= 8; i++) { await sleep(30); onProgress?.(i / 8); }
    this.log("in", `sim read IR ${cab}`);
    return this.simSector(cab).slice();
  }
  async writeIrSector(cab, sector, onProgress) {
    for (const [step, n] of [["apagando", 4], ["gravando", 16], ["conferindo", 8]]) for (let i = 1; i <= n; i++) { await sleep(40); onProgress?.(step, i / n); }
    this.simSector(cab);
    this.rom[cab] = sector.slice();
    this.log("out", `sim write IR ${cab} (${sector.length} bytes)`);
    return true;
  }
  async auditionIr() { await sleep(300); this.log("out", "sim IR ao vivo"); }
  async init() { return { inputs: [{ id: "sim", name: "Simulador" }], outputs: [{ id: "sim", name: "Simulador" }] }; }
  async connect() { this.output = { sim: true }; this.name = "SIMULADOR"; this.log("info", "modo simulação"); return this.name; }
  disconnect() { const was = !!this.output; this.output = null; if (was) this.dispatchEvent(new CustomEvent("disconnected")); }
  async identify() { return "SIMULADOR"; }
  async readMemory(mem, addr, len) { await sleep(60); this.log("in", `sim read ${addr.toString(16)}+${len}`); return this.mem.slice(addr, addr + len); }
  async writeMemory(mem, addr, data) {
    await sleep(15);
    this.log("out", `sim write ${addr.toString(16)} ← ${P.toHex(data)}`);
    if (addr < P.BANK_BYTES) this.mem.set(data, addr);
    return true;
  }
}
