/**
 * Index des trames d'un fichier MP3.
 *
 * Pourquoi : decodeAudioData décompresse tout le fichier en mémoire. Pour
 * n'en décoder qu'un extrait, il faut pouvoir découper les octets sur une
 * frontière de trame valide — d'où cet index, qui associe un temps à un
 * décalage d'octet sans rien décoder.
 */

/** Débits en kbit/s, par version MPEG et couche. Index 0 et 15 invalides. */
const BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const RATES = [
  [11025, 12000, 8000], // MPEG 2.5
  [0, 0, 0], // réservé
  [22050, 24000, 16000], // MPEG 2
  [44100, 48000, 32000], // MPEG 1
];

export interface Mp3Frame {
  /** Décalage du premier octet de la trame dans le fichier. */
  offset: number;
  /** Numéro du premier échantillon rendu par cette trame. */
  sample: number;
}

export interface Mp3Index {
  frames: Mp3Frame[];
  sampleRate: number;
  channels: number;
  samplesPerFrame: number;
  totalSamples: number;
  duration: number;
  /** Premier octet audio : après une éventuelle étiquette ID3v2. */
  audioStart: number;
}

/** Une étiquette ID3v2 précède souvent l'audio ; sa taille est codée sur 7 bits par octet. */
function skipId3(b: Uint8Array): number {
  if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return 0;
  const size = ((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f);
  const footer = (b[5] & 0x10) !== 0 ? 10 : 0;
  return 10 + size + footer;
}

interface Header {
  length: number;
  samples: number;
  rate: number;
  channels: number;
}

/** Lit un en-tête de trame MPEG couche III. Retourne null si ce n'en est pas un. */
function readHeader(b: Uint8Array, i: number): Header | null {
  if (i + 4 > b.length) return null;
  if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;

  const versionId = (b[i + 1] >> 3) & 0x03; // 0=2.5, 1=réservé, 2=MPEG2, 3=MPEG1
  const layer = (b[i + 1] >> 1) & 0x03; // 1 = couche III
  if (versionId === 1 || layer !== 1) return null;

  const bitrateIdx = (b[i + 2] >> 4) & 0x0f;
  const rateIdx = (b[i + 2] >> 2) & 0x03;
  if (bitrateIdx === 0 || bitrateIdx === 15 || rateIdx === 3) return null;

  const mpeg1 = versionId === 3;
  const kbps = (mpeg1 ? BITRATES_V1_L3 : BITRATES_V2_L3)[bitrateIdx];
  const rate = RATES[versionId][rateIdx];
  if (!kbps || !rate) return null;

  const padding = (b[i + 2] >> 1) & 0x01;
  const channels = ((b[i + 3] >> 6) & 0x03) === 3 ? 1 : 2;
  const samples = mpeg1 ? 1152 : 576;
  const length = Math.floor(((mpeg1 ? 144 : 72) * kbps * 1000) / rate) + padding;
  if (length < 4) return null;

  return { length, samples, rate, channels };
}

/** Les trames suivantes existent-elles, avec les mêmes paramètres ? */
const CHAIN = 5;
function chainFollows(b: Uint8Array, at: number, first: Header): boolean {
  let j = at + first.length;
  for (let k = 0; k < CHAIN; k++) {
    if (j + 4 > b.length) return k > 0; // fin de fichier : on a déjà confirmé au moins une trame
    const h = readHeader(b, j);
    if (!h || h.rate !== first.rate || h.samples !== first.samples || h.channels !== first.channels) return false;
    j += h.length;
  }
  return true;
}

/**
 * Parcourt le fichier et relève chaque trame. Aucun décodage : on ne lit que
 * les quatre octets d'en-tête puis on saute à la trame suivante.
 */
export function indexMp3(bytes: Uint8Array): Mp3Index | null {
  const audioStart = skipId3(bytes);
  const frames: Mp3Frame[] = [];
  let i = audioStart;
  let sample = 0;
  let rate = 0;
  let channels = 0;
  let samplesPerFrame = 0;
  let resyncs = 0;

  while (i + 4 <= bytes.length) {
    const h = readHeader(bytes, i);
    if (!h) {
      // Octet parasite (étiquette, silence, corruption) : on avance d'un octet.
      i++;
      if (++resyncs > 1 << 20) return null;
      continue;
    }
    if (!rate) {
      // Quatre octets qui ressemblent à un en-tête ne font pas une trame : une
      // étiquette mal formée ou des octets parasites en contiennent souvent. On ne
      // se verrouille que sur un en-tête suivi d'une vraie chaîne de trames.
      if (!chainFollows(bytes, i, h)) {
        i++;
        if (++resyncs > 1 << 20) return null;
        continue;
      }
      rate = h.rate;
      channels = h.channels;
      samplesPerFrame = h.samples;
    } else if (h.rate !== rate || h.samples !== samplesPerFrame || h.channels !== channels) {
      // Un flux garde ses paramètres : une trame qui en change est un faux positif.
      i++;
      if (++resyncs > 1 << 20) return null;
      continue;
    }
    frames.push({ offset: i, sample });
    sample += h.samples;
    i += h.length;
  }

  if (frames.length < 2 || !rate) return null;
  return {
    frames,
    sampleRate: rate,
    channels,
    samplesPerFrame,
    totalSamples: sample,
    duration: sample / rate,
    audioStart,
  };
}

/**
 * Retard d'amorçage d'un flux MP3 découpé.
 *
 * Un décodeur émet des échantillons d'amorçage avant le vrai début du son :
 * 529 échantillons propres au décodeur, plus les 576 de retard d'encodage.
 * Le fichier complet porte une étiquette LAME qui dit au décodeur de les
 * retirer ; une tranche découpée ne l'a pas, et ils ressortent.
 *
 * Mesuré contre ffmpeg sur cinq fichiers (CBR, VBR, étiqueté, mono, MPEG2) :
 * le décalage vaut exactement 1105 + la taille d'une trame, aussi bien en
 * MPEG1 (2257 échantillons) qu'en MPEG2 (1681).
 */
export const PRIMER_SAMPLES = 1105;

export function decodeDelay(idx: Mp3Index): number {
  return PRIMER_SAMPLES + idx.samplesPerFrame;
}

export interface Slice {
  /** Octets à passer tels quels à decodeAudioData. */
  bytes: Uint8Array;
  /** Temps, en secondes, que représente le premier échantillon décodé. */
  startTime: number;
}

/**
 * Extrait les trames couvrant [from, to], en secondes.
 *
 * On recule de quelques trames avant la cible : en couche III, une trame peut
 * puiser ses données dans les précédentes (réservoir de bits), si bien que les
 * toutes premières trames d'une découpe sortent abîmées. Celles-ci seront
 * écartées grâce à `startTime`.
 */
const PRIMER_FRAMES = 12;

export function sliceRange(bytes: Uint8Array, idx: Mp3Index, from: number, to: number): Slice {
  const sr = idx.sampleRate;
  const firstSample = Math.max(0, Math.floor(from * sr));
  const lastSample = Math.min(idx.totalSamples, Math.ceil(to * sr));

  let a = lowerBound(idx.frames, firstSample);
  const bEnd = lowerBound(idx.frames, lastSample);
  a = Math.max(0, a - PRIMER_FRAMES);

  const startOffset = idx.frames[a].offset;
  const endOffset =
    bEnd + 1 < idx.frames.length ? idx.frames[bEnd + 1].offset : bytes.length;

  return {
    bytes: bytes.subarray(startOffset, endOffset),
    startTime: idx.frames[a].sample / sr,
  };
}

/** Dernière trame dont le premier échantillon est <= cible. */
function lowerBound(frames: Mp3Frame[], sample: number): number {
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid].sample <= sample) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
