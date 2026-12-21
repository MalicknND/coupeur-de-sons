import { decodeDelay, sliceRange, type Mp3Index } from './mp3';

/**
 * Accès au PCM d'un fichier par plage de temps.
 *
 * Tout l'intérêt est de ne jamais détenir le fichier entier décodé : une heure
 * de stéréo pèse 1,4 Go, ce qu'un téléphone ne tient pas. Un MP3 est découpé
 * sur frontière de trame et décodé morceau par morceau ; les autres formats
 * retombent sur un décodage unique, qui reste viable pour un fichier court.
 */
export interface PcmReader {
  /** Taux du PCM rendu : celui du contexte audio, pas forcément celui du fichier. */
  readonly sampleRate: number;
  readonly channels: number;
  readonly duration: number;
  /** Taux réel du fichier, quand il est connu. */
  readonly fileSampleRate: number | null;
  /** True si la lecture se fait par découpe, donc à mémoire bornée. */
  readonly ranged: boolean;
  /**
   * Rend [from, to] en secondes. L'appelant découpe lui-même les longues
   * plages : une demande de plusieurs minutes alloue plusieurs minutes.
   */
  read(from: number, to: number): Promise<Float32Array[]>;
}

/* ---------- MP3 : découpe puis décodage ---------- */

/** En dessous, on ne découpe plus : un morceau si court qui échoue est une vraie erreur. */
const MIN_SPLIT_S = 2;
/** On ne descend pas plus bas : 30 s → 15 s → 7,5 s. Au-delà, c'est une vraie erreur. */
const MAX_SPLIT_DEPTH = 2;
/** Fin de bloc faite de zéros exacts au-delà de cette durée : décodage suspect. */
const ZERO_TAIL_S = 1;

function trailingZeros(chans: Float32Array[]): number {
  let n = Infinity;
  for (const ch of chans) {
    let i = ch.length;
    while (i > 0 && ch[i - 1] === 0) i--;
    n = Math.min(n, ch.length - i);
  }
  return n === Infinity ? 0 : n;
}

class Mp3Reader implements PcmReader {
  readonly ranged = true;
  readonly fileSampleRate: number;
  readonly duration: number;
  readonly channels: number;

  private bytes: Uint8Array;
  private idx: Mp3Index;
  private ctx: BaseAudioContext;

  private strict: boolean;

  constructor(bytes: Uint8Array, idx: Mp3Index, ctx: BaseAudioContext, duration: number, strict = false) {
    this.strict = strict;
    this.bytes = bytes;
    this.idx = idx;
    this.ctx = ctx;
    this.fileSampleRate = idx.sampleRate;
    this.channels = idx.channels;
    this.duration = duration;
  }

  get sampleRate() {
    return this.ctx.sampleRate;
  }

  async read(from: number, to: number, depth = 0): Promise<Float32Array[]> {
    const a = Math.max(0, Math.min(this.duration, from));
    const b = Math.max(a, Math.min(this.duration, to));
    const slice = sliceRange(this.bytes, this.idx, a, b);

    // decodeAudioData neutralise le tampon qu'on lui passe : il lui faut une copie.
    const copy = new Uint8Array(slice.bytes.length);
    copy.set(slice.bytes);
    const buf = await this.ctx.decodeAudioData(copy.buffer);

    // Une tranche sans étiquette LAME sort avec ses échantillons d'amorçage.
    const sr = buf.sampleRate;
    const delay = decodeDelay(this.idx) * (sr / this.idx.sampleRate);
    const start = Math.round((a - slice.startTime) * sr + delay);
    const need = Math.round((b - a) * sr);
    const count = Math.max(0, Math.min(need, buf.length - start));

    const out: Float32Array[] = [];
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const src = buf.getChannelData(c);
      const dst = new Float32Array(Math.max(0, Math.round((b - a) * sr)));
      if (count > 0 && start >= 0) dst.set(src.subarray(start, start + count), 0);
      out.push(dst);
    }
    // Certains navigateurs (Safari) rendent un décodage tronqué sans erreur : le
    // reste du bloc serait alors du silence dans le fichier exporté. On le détecte
    // (tampon trop court, ou fin de bloc faite de zéros exacts) et on relit en
    // morceaux plus courts plutôt que de livrer un trou. Un vrai silence numérique
    // reste silencieux à la relecture : il est alors gardé tel quel.
    const missing = need - count;
    const atEnd = b >= this.duration - 0.5;
    const short = missing > Math.round(0.15 * sr) && !atEnd;
    const zeroTail = trailingZeros(out) > Math.round(ZERO_TAIL_S * sr);
    if ((short || zeroTail) && b - a > MIN_SPLIT_S && depth < MAX_SPLIT_DEPTH) {
      const mid = (a + b) / 2;
      const left = await this.read(a, mid, depth + 1);
      const right = await this.read(mid, b, depth + 1);
      return left.map((l, c) => {
        const o = new Float32Array(l.length + right[c].length);
        o.set(l, 0);
        o.set(right[c], l.length);
        return o;
      });
    }
    if (short && this.strict) throw new Error(`Décodage incomplet vers ${a.toFixed(1)} s`);
    return out;
  }
}

/* ---------- Autres formats : un seul décodage, gardé en mémoire ---------- */

class BufferReader implements PcmReader {
  readonly ranged = false;
  readonly fileSampleRate = null;
  readonly channels: number;
  readonly duration: number;
  readonly sampleRate: number;

  private data: Float32Array[];

  constructor(data: Float32Array[], sampleRate: number) {
    this.data = data;
    this.sampleRate = sampleRate;
    this.channels = data.length;
    this.duration = data[0].length / sampleRate;
  }

  async read(from: number, to: number): Promise<Float32Array[]> {
    const sr = this.sampleRate;
    const a = Math.max(0, Math.round(from * sr));
    const b = Math.max(a, Math.min(this.data[0].length, Math.round(to * sr)));
    // Copie volontaire : l'appelant applique les fondus sur place, une vue
    // abîmerait les données sources.
    return this.data.map((d) => d.slice(a, b));
  }
}

/* ---------- Construction ---------- */

/**
 * Lecteur par découpe, pour un MP3 indexé. Rien n'est décodé ici : chaque
 * plage le sera à la demande, dans le contexte fourni.
 *
 * Le contexte décide du taux rendu : un contexte basse définition pour les
 * crêtes, le contexte normal pour l'export. Ne jamais confondre les deux —
 * exporter depuis le lecteur des crêtes donnerait un son à 4 kHz.
 */
export function createMp3Reader(
  bytes: Uint8Array,
  idx: Mp3Index,
  ctx: BaseAudioContext,
  duration: number,
  strict = false,
): PcmReader {
  return new Mp3Reader(bytes, idx, ctx, Math.min(duration, idx.duration), strict);
}

/**
 * Lecteur sur tampon, pour les formats qu'on ne sait pas découper. Le fichier
 * est décodé d'un seul tenant, donc toujours dans le contexte normal : c'est
 * ce même PCM qui servira à l'export.
 */
export async function createBufferReader(
  bytes: Uint8Array,
  ctx: BaseAudioContext,
): Promise<PcmReader> {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const buf = await ctx.decodeAudioData(copy.buffer);
  const data: Float32Array[] = [];
  for (let c = 0; c < buf.numberOfChannels; c++) data.push(buf.getChannelData(c));
  return new BufferReader(data, buf.sampleRate);
}

/* ---------- Crêtes ---------- */

/** Résolution de la forme d'onde, indépendante de la largeur de l'écran. */
export const PEAK_BINS = 4096;

/**
 * Parcourt le fichier par tranches pour en tirer les crêtes, en libérant
 * chaque tranche aussitôt. La mémoire reste bornée par la taille d'une
 * tranche, quelle que soit la durée du fichier.
 */
export async function computeFilePeaks(
  reader: PcmReader,
  bins: number,
  chunkSeconds: number,
  onProgress?: (ratio: number) => void,
): Promise<Float32Array> {
  const out = new Float32Array(bins * 2);
  const { duration } = reader;
  if (!(duration > 0)) return out;

  const perBin = duration / bins;
  let bin = 0;

  while (bin < bins) {
    const t0 = bin * perBin;
    const t1 = Math.min(duration, t0 + chunkSeconds);
    const lastBin = Math.min(bins, Math.ceil(t1 / perBin));
    const data = await reader.read(t0, t1);
    const sr = reader.sampleRate;
    const len = data[0]?.length ?? 0;

    for (let i = bin; i < lastBin; i++) {
      const a = Math.floor((i * perBin - t0) * sr);
      const b = Math.min(len, Math.floor(((i + 1) * perBin - t0) * sr));
      let mn = 1;
      let mx = -1;
      if (b > a) {
        const stride = Math.max(1, ((b - a) / 64) | 0);
        for (const ch of data) {
          for (let j = a; j < b; j += stride) {
            const v = ch[j];
            if (v < mn) mn = v;
            if (v > mx) mx = v;
          }
        }
      }
      out[2 * i] = mn > mx ? 0 : mn;
      out[2 * i + 1] = mn > mx ? 0 : mx;
    }

    bin = lastBin;
    onProgress?.(bin / bins);
    // on rend la main pour que l'interface reste vivante
    await new Promise((r) => setTimeout(r));
  }
  return out;
}

/**
 * Contexte hors ligne à bas taux pour le calcul des crêtes : décoder à 4 kHz
 * suffit largement pour dessiner, et coûte dix fois moins que le taux normal.
 * Safari n'honore pas toujours le taux demandé — on vérifie, et on se rabat
 * sur le contexte normal le cas échéant.
 */
export const PEAK_RATE = 4000;

export function makePeakContext(fallback: BaseAudioContext): BaseAudioContext {
  try {
    const ctx = new OfflineAudioContext(1, 1, PEAK_RATE);
    if (Math.abs(ctx.sampleRate - PEAK_RATE) < 1) return ctx;
  } catch {
    /* taux refusé */
  }
  return fallback;
}
