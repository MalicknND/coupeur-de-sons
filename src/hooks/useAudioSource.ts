import { useCallback, useRef, useState } from 'react';
import { fmtTime } from '../lib/audio';
import { getAudioContext } from '../lib/ctx';
import { estimatePcmBytes, maxDurationSeconds, PCM_BUDGET_BYTES, probeDuration } from '../lib/probe';
import { indexMp3 } from '../lib/mp3';
import {
  computeFilePeaks, createBufferReader, createMp3Reader, makePeakContext, PEAK_BINS,
  type PcmReader,
} from '../lib/source';

/** Tranche décodée d'un coup pendant le calcul des crêtes. */
const PEAK_CHUNK_S = 60;

export interface AudioSource {
  /** Pour l'élément <audio> : lecture et déplacement natifs, sans décodage. */
  url: string;
  duration: number;
  /** Crêtes min/max précalculées, PEAK_BINS paires. */
  peaks: Float32Array;
  /** Lecture du PCM par plage, pour l'export. */
  reader: PcmReader;
  sampleRate: number;
  channelCount: number;
  /** Vrai si la lecture se fait par découpe : mémoire bornée. */
  ranged: boolean;
  name: string;
  fileName: string;
}

export function useAudioSource() {
  const [source, setSource] = useState<AudioSource | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const urlRef = useRef<string | null>(null);

  const revoke = useCallback(() => {
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
  }, []);

  const load = useCallback(async (file: File) => {
    setLoading(true);
    setProgress(0);
    setError('');
    revoke();
    try {
      const ctx = getAudioContext();
      const duration = await probeDuration(file).catch(() => 0);
      if (!(duration > 0)) {
        setError('Impossible de lire la durée de ce fichier. Essaie un MP3, M4A ou WAV.');
        setSource(null);
        return;
      }

      const bytes = new Uint8Array(await file.arrayBuffer());
      const index = indexMp3(bytes);

      let reader: PcmReader;
      let peaks: Float32Array;

      if (index) {
        // Les crêtes se calculent à bas taux, tranche par tranche ; l'export
        // veut le taux normal. Deux lecteurs, deux contextes, jamais mélangés.
        const peakReader = createMp3Reader(bytes, index, makePeakContext(ctx), duration);
        peaks = await computeFilePeaks(peakReader, PEAK_BINS, PEAK_CHUNK_S, setProgress);
        reader = createMp3Reader(bytes, index, ctx, duration, true);
      } else {
        // Format non découpable : un seul décodage, au taux normal, qui sert
        // aux crêtes comme à l'export. D'où le plafond.
        if (estimatePcmBytes(duration, ctx.sampleRate) > PCM_BUDGET_BYTES) {
          const go = (estimatePcmBytes(duration, ctx.sampleRate) / 1024 ** 3)
            .toFixed(1).replace('.', ',');
          setError(
            `Ce format ne peut être décodé que d'un seul tenant : ${go} Go pour `
            + `${fmtTime(duration)}, ce que l'appareil ne tiendra pas. `
            + `Limite pour ce format : ${fmtTime(maxDurationSeconds(ctx.sampleRate))}. `
            + `En MP3, la durée n'est pas limitée.`,
          );
          setSource(null);
          return;
        }
        reader = await createBufferReader(bytes, ctx);
        peaks = await computeFilePeaks(reader, PEAK_BINS, PEAK_CHUNK_S, setProgress);
      }

      const url = URL.createObjectURL(file);
      urlRef.current = url;
      setSource({
        url,
        duration,
        peaks,
        reader,
        sampleRate: index ? index.sampleRate : reader.sampleRate,
        channelCount: reader.channels,
        ranged: reader.ranged,
        name: file.name.replace(/\.[^.]+$/, '') || 'audio',
        fileName: file.name,
      });
    } catch {
      setError('Impossible de lire ce fichier. Essaie un MP3, M4A ou WAV.');
      setSource(null);
    } finally {
      setLoading(false);
      setProgress(0);
    }
  }, [revoke]);

  const clear = useCallback(() => {
    revoke();
    setSource(null);
    setError('');
  }, [revoke]);

  return { source, loading, progress, error, load, clear };
}
