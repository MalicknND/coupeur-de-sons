import { encodeWav, keptRanges, shapeChunk, toInt16, type Options } from './audio';
import type { PcmReader } from './source';

export type Format = 'mp3-128' | 'mp3-192' | 'mp3-320' | 'wav';

/** Durée décodée d'un seul tenant pendant l'export : borne la mémoire. */
const CHUNK_S = 30;

export interface Rendered {
  blob: Blob;
  ext: 'mp3' | 'wav';
  mime: string;
}

/** Levée quand l'utilisateur interrompt l'encodage. */
export class Cancelled extends Error {
  constructor() {
    super('encodage annulé');
    this.name = 'Cancelled';
  }
}

/** Taille approximative de l'export, pour prévenir avant d'encoder. */
export function estimateBytes(seconds: number, fmt: Format, channels: number): number {
  if (fmt === 'wav') return 44 + seconds * 44100 * Math.min(2, channels) * 2;
  const kbps = Number(fmt.split('-')[1]);
  return (seconds * kbps * 1000) / 8;
}

interface Chunk {
  channels: Float32Array[];
  /** Position du bloc dans le résultat, en échantillons. */
  offset: number;
}

/**
 * Parcourt les plages à conserver et les rend par morceaux, en appliquant
 * volume et fondus d'après la position dans le résultat final. Rien n'est
 * gardé : chaque morceau est livré puis oublié.
 */
async function* walk(
  reader: PcmReader,
  duration: number,
  o: Options,
  totalSamples: number,
  shouldCancel: () => boolean,
): AsyncGenerator<Chunk> {
  const sr = reader.sampleRate;
  const plain = { ...o, fadeIn: 0, fadeOut: 0, gain: 1 };
  let offset = 0;

  for (const [from, to] of keptRanges(duration, o)) {
    for (let t = from; t < to; t += CHUNK_S) {
      if (shouldCancel()) throw new Cancelled();
      const end = Math.min(to, t + CHUNK_S);
      const channels = await reader.read(t, end);
      if (!channels.length || !channels[0].length) continue;
      for (const ch of channels) shapeChunk(ch, offset, totalSamples, sr, o);
      yield { channels, offset };
      offset += channels[0].length;
    }
  }
  void plain;
}

function totalSamplesOf(reader: PcmReader, duration: number, o: Options): number {
  const sr = reader.sampleRate;
  let n = 0;
  for (const [a, b] of keptRanges(duration, o)) n += Math.round((b - a) * sr);
  return n;
}

/**
 * Encodage MP3 morceau par morceau. lamejs est importé à la demande, puis mis
 * en cache par le service worker pour le hors-ligne.
 */
async function encodeMp3(
  reader: PcmReader,
  duration: number,
  o: Options,
  total: number,
  kbps: number,
  onProgress: (ratio: number) => void,
  shouldCancel: () => boolean,
): Promise<Blob> {
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const nCh = Math.min(2, reader.channels);
  const enc = new Mp3Encoder(nCh, reader.sampleRate, kbps);
  const parts: Uint8Array[] = [];
  const BLOCK = 1152 * 16;
  let last = performance.now();

  for await (const { channels, offset } of walk(reader, duration, o, total, shouldCancel)) {
    const left = channels[0];
    const right = nCh > 1 ? (channels[1] ?? channels[0]) : null;
    for (let a = 0; a < left.length; a += BLOCK) {
      const n = Math.min(BLOCK, left.length - a);
      const l = toInt16(left.subarray(a, a + n));
      const out = right ? enc.encodeBuffer(l, toInt16(right.subarray(a, a + n))) : enc.encodeBuffer(l);
      if (out.length) parts.push(out);
    }
    if (performance.now() - last > 60) {
      onProgress(Math.min(1, (offset + left.length) / total));
      await new Promise((r) => setTimeout(r));
      if (shouldCancel()) throw new Cancelled();
      last = performance.now();
    }
  }
  const tail = enc.flush();
  if (tail.length) parts.push(tail);
  onProgress(1);
  return new Blob(parts as BlobPart[], { type: 'audio/mpeg' });
}

/** WAV : réservé aux extraits courts, on peut donc assembler en mémoire. */
async function encodeWavBlob(
  reader: PcmReader,
  duration: number,
  o: Options,
  total: number,
  onProgress: (ratio: number) => void,
  shouldCancel: () => boolean,
): Promise<Blob> {
  const nCh = Math.min(2, reader.channels);
  const acc: Float32Array[] = [];
  for (let c = 0; c < nCh; c++) acc.push(new Float32Array(total));

  for await (const { channels, offset } of walk(reader, duration, o, total, shouldCancel)) {
    for (let c = 0; c < nCh; c++) {
      const src = channels[c] ?? channels[0];
      acc[c].set(src.subarray(0, Math.min(src.length, total - offset)), offset);
    }
    onProgress(Math.min(1, (offset + channels[0].length) / total));
    await new Promise((r) => setTimeout(r));
  }
  onProgress(1);
  return new Blob([encodeWav(acc, reader.sampleRate)], { type: 'audio/wav' });
}

export async function render(
  reader: PcmReader,
  duration: number,
  o: Options,
  fmt: Format,
  onProgress: (ratio: number) => void,
  shouldCancel: () => boolean = () => false,
): Promise<Rendered> {
  const total = totalSamplesOf(reader, duration, o);
  if (!total) throw new Error('la sélection est vide');
  if (fmt === 'wav') {
    return {
      blob: await encodeWavBlob(reader, duration, o, total, onProgress, shouldCancel),
      ext: 'wav',
      mime: 'audio/wav',
    };
  }
  const kbps = Number(fmt.split('-')[1]);
  return {
    blob: await encodeMp3(reader, duration, o, total, kbps, onProgress, shouldCancel),
    ext: 'mp3',
    mime: 'audio/mpeg',
  };
}

/* ---------- Sortie ---------- */

export function canShareFiles(): boolean {
  try {
    return Boolean(navigator.canShare?.({ files: [new File([''], 'a.mp3', { type: 'audio/mpeg' })] }));
  } catch {
    return false;
  }
}

export type ShareResult = 'ok' | 'cancel' | 'gesture';

export async function shareFile(file: File): Promise<ShareResult> {
  try {
    await navigator.share({ files: [file], title: file.name });
    return 'ok';
  } catch (e) {
    const name = (e as Error).name;
    if (name === 'AbortError') return 'cancel';
    // Le geste utilisateur a expiré pendant l'encodage : il faut un second appui.
    if (name === 'NotAllowedError') return 'gesture';
    throw e;
  }
}

export function saveBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
