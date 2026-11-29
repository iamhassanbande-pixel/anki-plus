// Son de concentration : une pluie douce, toujours la même, jouée uniquement pendant la session du jour.
// Le but est l'association « ce son = mode révision ». Le son est fabriqué ici même (aucun fichier à télécharger,
// aucun droit d'auteur, fonctionne hors ligne) et boucle sans coupure.

/** Générateur pseudo-aléatoire reproductible (pour les tests et pour un son identique à chaque séance). */
export function seededRandom(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/** Durée de la boucle (assez longue pour qu'on n'entende pas de répétition). */
export const RAIN_SECONDS = 18;
const FADE_SECONDS = 1.5;

/**
 * Une voie de pluie : bruit rose (fond continu) + gouttes éparses (petites impulsions brillantes).
 * La fin est fondue dans le début, de sorte que la boucle est continue.
 */
export function buildRain(rand: () => number, sampleRate: number, seconds = RAIN_SECONDS): Float32Array {
  const loop = Math.floor(sampleRate * seconds);
  const fade = Math.floor(sampleRate * FADE_SECONDS);
  const total = loop + fade;
  const raw = new Float32Array(total);

  // Bruit rose (filtre de Paul Kellet)
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < total; i++) {
    const white = rand() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
  }

  // Gouttes : ~45 par seconde, courtes (2 à 7 ms), d'intensité variable
  const drops = Math.floor(45 * (total / sampleRate));
  for (let d = 0; d < drops; d++) {
    const start = Math.floor(rand() * (total - 1));
    const len = Math.floor(sampleRate * (0.002 + rand() * 0.005));
    const amp = 0.04 + rand() ** 2 * 0.22;
    let prev = 0;
    for (let k = 0; k < len && start + k < total; k++) {
      const env = Math.exp((-5 * k) / len);
      const white = rand() * 2 - 1;
      prev = white - 0.6 * prev; // renforce les aigus
      raw[start + k] += amp * env * prev * 0.5;
    }
  }

  // Boucle continue : fondu enchaîné à puissance constante entre la fin et le début
  const out = new Float32Array(loop);
  for (let i = 0; i < loop; i++) {
    if (i < fade) {
      const x = i / fade;
      out[i] = raw[i] * Math.sin((x * Math.PI) / 2) + raw[loop + i] * Math.cos((x * Math.PI) / 2);
    } else out[i] = raw[i];
  }
  let peak = 0;
  for (let i = 0; i < loop; i++) peak = Math.max(peak, Math.abs(out[i]));
  const norm = peak > 0 ? 0.9 / peak : 1;
  for (let i = 0; i < loop; i++) out[i] *= norm;
  return out;
}

/** Volume réglé (0–1) → gain réel : courbe douce, plafonnée pour rester discret. */
export const volumeToGain = (v: number) => 0.5 * Math.min(1, Math.max(0, v)) ** 2;

// ---------- lecture (Web Audio) ----------

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  /** Entrée de la chaîne de filtres. */
  input: AudioNode;
  source: AudioBufferSourceNode | null;
}

let graph: Graph | null = null;
let wanted = false;
let volume = 0.4;

function ensure(): Graph | null {
  if (typeof window === "undefined") return null;
  if (graph) return graph;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    // iPhone : joue même avec le commutateur silencieux (comme un lecteur de musique)
    const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = "playback";
  } catch {
    // pas essentiel
  }
  const ctx = new Ctor();
  const master = ctx.createGain();
  master.gain.value = 0;
  const high = ctx.createBiquadFilter();
  high.type = "highpass";
  high.frequency.value = 200; // pas de grondement grave
  const low = ctx.createBiquadFilter();
  low.type = "lowpass";
  low.frequency.value = 8000; // pas de sifflement
  high.connect(low).connect(master).connect(ctx.destination);
  graph = { ctx, master, input: high, source: null };
  return graph;
}

function attachSource(g: Graph) {
  if (g.source) return;
  const rate = g.ctx.sampleRate;
  const buffer = g.ctx.createBuffer(2, Math.floor(rate * RAIN_SECONDS), rate);
  buffer.getChannelData(0).set(buildRain(seededRandom(20260), rate));
  buffer.getChannelData(1).set(buildRain(seededRandom(77031), rate)); // deux voies indépendantes : un son large, pas « dans la tête »
  const src = g.ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  src.connect(g.input);
  src.start();
  g.source = src;
}

function fadeTo(g: Graph, target: number, seconds = FADE_SECONDS) {
  const p = g.master.gain;
  const t = g.ctx.currentTime;
  p.cancelScheduledValues(t);
  p.setValueAtTime(p.value, t);
  p.linearRampToValueAtTime(target, t + seconds);
}

/** À appeler dans un geste de l'utilisateur (appui) pour que le navigateur autorise le son ensuite. */
export function primeAmbient() {
  const g = ensure();
  if (g && g.ctx.state !== "running") void g.ctx.resume().catch(() => {});
}

/** Lance (ou reprend) la pluie avec un fondu. Sans effet si le navigateur n'a pas encore autorisé le son. */
export function startAmbient(v: number) {
  const g = ensure();
  if (!g) return;
  wanted = true;
  volume = v;
  attachSource(g);
  void g.ctx.resume().catch(() => {});
  fadeTo(g, volumeToGain(v));
}

/** Après un retour sur l'appli ou un premier appui : relance le son s'il doit jouer. */
export function resumeAmbient() {
  if (!wanted || !graph) return;
  if (graph.ctx.state !== "running") void graph.ctx.resume().catch(() => {});
  fadeTo(graph, volumeToGain(volume));
}

export function setAmbientVolume(v: number) {
  volume = v;
  if (wanted && graph) fadeTo(graph, volumeToGain(v), 0.2);
}

/** Arrête la pluie en douceur. */
export function stopAmbient() {
  wanted = false;
  const g = graph;
  if (!g) return;
  fadeTo(g, 0, 0.8);
  // On libère la sortie audio une fois le fondu terminé, sauf si le son a été relancé entre-temps
  setTimeout(() => {
    if (!wanted && graph === g && g.ctx.state === "running") void g.ctx.suspend().catch(() => {});
  }, 1000);
}

export const isAmbientWanted = () => wanted;

// ---------- carillon de fin de session ----------

/** Quatre notes montantes (do – mi – sol – do), avec leur départ en secondes. */
export const CHIME = [
  { hz: 523.25, at: 0 },
  { hz: 659.25, at: 0.13 },
  { hz: 783.99, at: 0.26 },
  { hz: 1046.5, at: 0.42 },
] as const;

let chimeCtx: AudioContext | null = null;

function chimeContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (chimeCtx) return chimeCtx;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    // Comme la pluie : joue même avec le commutateur silencieux de l'iPhone
    const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = "playback";
  } catch {
    // pas essentiel
  }
  try {
    chimeCtx = new Ctor();
  } catch {
    return null;
  }
  return chimeCtx;
}

/** À appeler dans un geste de l'utilisateur : le navigateur autorise ensuite le carillon, même à la fin de la session. */
export function primeChime() {
  const c = chimeContext();
  if (c && c.state !== "running") void c.resume().catch(() => {});
}

/** Court carillon de fin de session. `v` : volume réglé (0–1), le même que la pluie. */
export function playChime(v: number) {
  const c = chimeContext();
  if (!c) return;
  void c.resume().catch(() => {});
  const peak = 0.08 + 0.12 * Math.min(1, Math.max(0, v));
  const t0 = c.currentTime + 0.03;
  for (const n of CHIME) {
    const t = t0 + n.at;
    const osc = c.createOscillator();
    osc.type = "sine";
    osc.frequency.value = n.hz;
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    osc.connect(gain).connect(c.destination);
    osc.start(t);
    osc.stop(t + 1.2);
  }
}
