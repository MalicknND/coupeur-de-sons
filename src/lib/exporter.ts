import { encodeWav, processChannels, renderBlock, resultLength, toInt16, type Options } from './audio';

export type Format = 'mp3-128' | 'mp3-192' | 'mp3-320' | 'wav';

export interface Source {
  channels: Float32Array[];
  sr: number;
}

export interface Rendered {
  blob: Blob;
  ext: 'mp3' | 'wav';
  mime: string;
}

/** Taille approximative de l'export, pour prévenir avant d'encoder. */
export function estimateBytes(seconds: number, fmt: Format, channels: number): number {
  if (fmt === 'wav') return 44 + seconds * 44100 * Math.min(2, channels) * 2;
  const kbps = Number(fmt.split('-')[1]);
  return (seconds * kbps * 1000) / 8;
}

/** Levée quand l'utilisateur interrompt l'encodage. */
export class Cancelled extends Error {
  constructor() {
    super('encodage annulé');
    this.name = 'Cancelled';
  }
}

/**
 * Encodage MP3 par blocs : on ne copie jamais tout le fichier en mémoire.
 * lamejs est importé à la demande (puis mis en cache par le service worker).
 * `shouldCancel` est consulté à chaque pause de rendu.
 */
async function encodeMp3(
  src: Source,
  o: Options,
  total: number,
  kbps: number,
  onProgress: (ratio: number) => void,
  shouldCancel: () => boolean,
): Promise<Blob> {
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const nCh = Math.min(2, src.channels.length);
  const channels = src.channels.slice(0, nCh);
  const enc = new Mp3Encoder(nCh, src.sr, kbps);
  const BLOCK = 1152 * 16;
  const parts: Uint8Array[] = [];
  let a = 0;
  let last = performance.now();

  while (a < total) {
    const n = Math.min(BLOCK, total - a);
    const ch = renderBlock(channels, src.sr, o, a, n);
    const left = toInt16(ch[0]);
    const out = nCh > 1 ? enc.encodeBuffer(left, toInt16(ch[1])) : enc.encodeBuffer(left);
    if (out.length) parts.push(out);
    a += n;
    if (performance.now() - last > 60) {
      onProgress(a / total);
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

export async function render(
  src: Source,
  o: Options,
  fmt: Format,
  onProgress: (ratio: number) => void,
  shouldCancel: () => boolean = () => false,
): Promise<Rendered> {
  const total = resultLength(src.channels[0].length, src.sr, o);
  if (!total) throw new Error('la sélection est vide');
  if (fmt === 'wav') {
    const buf = encodeWav(processChannels(src.channels, src.sr, o), src.sr);
    return { blob: new Blob([buf], { type: 'audio/wav' }), ext: 'wav', mime: 'audio/wav' };
  }
  const kbps = Number(fmt.split('-')[1]);
  const blob = await encodeMp3(src, o, total, kbps, onProgress, shouldCancel);
  return { blob, ext: 'mp3', mime: 'audio/mpeg' };
}

/* ---------- Sortie ---------- */

export function canShareFiles(): boolean {
  try {
    return Boolean(
      navigator.canShare?.({ files: [new File([''], 'a.mp3', { type: 'audio/mpeg' })] }),
    );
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
