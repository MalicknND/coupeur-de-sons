/**
 * Coeur audio : fonctions pures, sans DOM, testables sous Node.
 * Port TypeScript de audio.js (v1). Aucun changement d'algorithme.
 */

export type Mode = 'keep' | 'remove';

export interface Options {
  start: number;
  end: number;
  mode: Mode;
  fadeIn?: number;
  fadeOut?: number;
  gain?: number;
}

export type Channels = readonly Float32Array[];

/**
 * Tampon que l'on vient de créer : adossé à un ArrayBuffer et non à un
 * SharedArrayBuffer, ce qu'exige AudioBuffer.copyToChannel.
 */
export type Samples = Float32Array<ArrayBuffer>;

/** Min/max par colonne pour dessiner la forme d'onde. Retourne Float32Array(2n). */
export function computePeaks(channels: Channels, n: number): Samples {
  const len = channels[0].length;
  const out = new Float32Array(n * 2);
  const step = len / n;
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * step);
    const b = Math.max(a + 1, Math.floor((i + 1) * step));
    const stride = Math.max(1, ((b - a) / 64) | 0);
    let mn = 1;
    let mx = -1;
    for (let c = 0; c < channels.length; c++) {
      const d = channels[c];
      for (let j = a; j < b && j < len; j += stride) {
        const v = d[j];
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
    }
    out[2 * i] = mn > mx ? 0 : mn;
    out[2 * i + 1] = mn > mx ? 0 : mx;
  }
  return out;
}

function bounds(len: number, sr: number, o: Options): { s: number; e: number } {
  const s = Math.max(0, Math.min(len, Math.round(o.start * sr)));
  const e = Math.max(s, Math.min(len, Math.round(o.end * sr)));
  return { s, e };
}

/** Nombre d'échantillons du résultat. */
export function resultLength(len: number, sr: number, o: Options): number {
  const b = bounds(len, sr, o);
  return o.mode === 'remove' ? len - (b.e - b.s) : b.e - b.s;
}

/**
 * Rend n échantillons du résultat à partir de l'indice de sortie a,
 * sans jamais copier tout le fichier (indispensable pour les longs fichiers).
 * mode 'keep'   : garde [start, end]
 * mode 'remove' : supprime [start, end]
 */
export function renderBlock(
  channels: Channels,
  sr: number,
  o: Options,
  a: number,
  n: number,
): Samples[] {
  const len = channels[0].length;
  const { s, e } = bounds(len, sr, o);
  const L = o.mode === 'remove' ? len - (e - s) : e - s;
  const from = Math.max(0, a);
  const count = Math.max(0, Math.min(n, L - from));
  const fi = Math.min(Math.round((o.fadeIn ?? 0) * sr), L);
  const fo = Math.min(Math.round((o.fadeOut ?? 0) * sr), L);
  const g = o.gain ?? 1;

  return channels.map((src) => {
    const out = new Float32Array(count);
    if (o.mode === 'remove') {
      const n1 = Math.max(0, Math.min(count, s - from)); // partie avant la coupe
      if (n1 > 0) out.set(src.subarray(from, from + n1), 0);
      if (count > n1) {
        // partie après la coupe
        const src0 = from + n1 + (e - s);
        out.set(src.subarray(src0, src0 + (count - n1)), n1);
      }
    } else {
      out.set(src.subarray(s + from, s + from + count), 0);
    }
    if (fi > from) {
      for (let i = 0; i < count && from + i < fi; i++) out[i] *= (from + i) / fi;
    }
    if (fo > 0 && from + count > L - fo) {
      for (let i = Math.max(0, L - fo - from); i < count; i++) {
        out[i] *= (L - 1 - (from + i)) / fo;
      }
    }
    if (g !== 1) for (let i = 0; i < count; i++) out[i] *= g;
    return out;
  });
}

/**
 * Applique volume et fondus à un bloc déjà extrait, d'après sa position dans
 * le résultat final. Séparé de renderBlock pour que le chemin « décodage par
 * plage » (qui ne dispose pas de la source entière) puisse le réutiliser.
 */
export function shapeChunk(
  chunk: Float32Array,
  outputOffset: number,
  totalLength: number,
  sr: number,
  o: Pick<Options, 'fadeIn' | 'fadeOut' | 'gain'>,
): void {
  const n = chunk.length;
  const fi = Math.min(Math.round((o.fadeIn ?? 0) * sr), totalLength);
  const fo = Math.min(Math.round((o.fadeOut ?? 0) * sr), totalLength);
  const g = o.gain ?? 1;
  if (fi > outputOffset) {
    for (let i = 0; i < n && outputOffset + i < fi; i++) chunk[i] *= (outputOffset + i) / fi;
  }
  if (fo > 0 && outputOffset + n > totalLength - fo) {
    for (let i = Math.max(0, totalLength - fo - outputOffset); i < n; i++) {
      chunk[i] *= (totalLength - 1 - (outputOffset + i)) / fo;
    }
  }
  if (g !== 1) for (let i = 0; i < n; i++) chunk[i] *= g;
}

/**
 * Les plages de la source à conserver, dans l'ordre. En mode « garder » il n'y
 * en a qu'une ; en mode « supprimer », celle d'avant et celle d'après la coupe.
 */
export function keptRanges(duration: number, o: Options): Array<[number, number]> {
  const a = Math.max(0, Math.min(duration, o.start));
  const b = Math.max(a, Math.min(duration, o.end));
  if (o.mode === 'remove') {
    const out: Array<[number, number]> = [];
    if (a > 0) out.push([0, a]);
    if (b < duration) out.push([b, duration]);
    return out;
  }
  return b > a ? [[a, b]] : [];
}

/** Version « tout d'un coup » : fichiers courts et export WAV uniquement. */
export function processChannels(channels: Channels, sr: number, o: Options): Samples[] {
  const L = resultLength(channels[0].length, sr, o);
  return renderBlock(channels, sr, o, 0, L);
}

/** Temps dans le résultat -> temps dans la source (pour le curseur de lecture). */
export function resultToSource(t: number, start: number, end: number, mode: Mode): number {
  if (mode === 'remove') return t < start ? t : t + (end - start);
  return start + t;
}

/**
 * Temps dans la source -> temps dans le résultat (inverse de resultToSource).
 * En mode 'remove', un point situé dans la zone coupée est ramené à la coupure.
 */
export function sourceToResult(t: number, start: number, end: number, mode: Mode): number {
  if (mode === 'remove') {
    if (t <= start) return t;
    if (t >= end) return t - (end - start);
    return start;
  }
  return Math.max(0, Math.min(end - start, t - start));
}

/** Float32 [-1,1] -> Int16 avec écrêtage. */
export function toInt16(f: Float32Array): Int16Array<ArrayBuffer> {
  const out = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) {
    const x = Math.max(-1, Math.min(1, f[i]));
    out[i] = x < 0 ? x * 0x8000 : x * 0x7fff;
  }
  return out;
}

/** PCM 16 bits little-endian, canaux entrelacés. */
export function encodeWav(channels: Channels, sr: number): ArrayBuffer {
  const nCh = channels.length;
  const len = channels[0].length;
  const dataSize = len * nCh * 2;
  const buf = new ArrayBuffer(44 + dataSize);
  const v = new DataView(buf);
  const str = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + dataSize, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, nCh, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * nCh * 2, true);
  v.setUint16(32, nCh * 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, dataSize, true);
  let p = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < nCh; c++) {
      const x = Math.max(-1, Math.min(1, channels[c][i]));
      v.setInt16(p, x < 0 ? x * 0x8000 : x * 0x7fff, true);
      p += 2;
    }
  }
  return buf;
}

/** 83.456 -> "1:23.5" */
export function fmtTime(t: number): string {
  const v = Math.max(0, t);
  const m = Math.floor(v / 60);
  const s = v - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

/** 1234567 -> "1,2 Mo" */
export function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
}
