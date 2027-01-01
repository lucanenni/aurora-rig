// Analisa a captura NAM fora da página: a conta leva alguns segundos e a tela não pode travar.
import { parseNam, toneOf } from "./nam.js";

onmessage = (e) => {
  try {
    const net = parseNam(e.data);
    const tone = toneOf(net, (p) => postMessage({ progress: p }));
    postMessage({ tone, meta: net.meta });
  } catch (err) { postMessage({ error: err.message }); }
};
