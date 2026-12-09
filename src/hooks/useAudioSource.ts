import { useCallback, useState } from 'react';
import { computePeaks } from '../lib/audio';
import { getAudioContext } from '../lib/ctx';

export interface AudioSource {
  channels: Float32Array[];
  sr: number;
  duration: number;
  /** Nom sans extension, pour nommer l'export. */
  name: string;
  fileName: string;
  channelCount: number;
}

/** decodeAudioData : forme callback, acceptée aussi par les vieux Safari. */
function decode(ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(data, resolve, reject);
    if (p && typeof p.then === 'function') p.then(resolve, reject);
  });
}

export function useAudioSource() {
  const [source, setSource] = useState<AudioSource | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (file: File) => {
    setLoading(true);
    setError('');
    try {
      const buf = await decode(getAudioContext(), await file.arrayBuffer());
      const channels: Float32Array[] = [];
      for (let c = 0; c < buf.numberOfChannels; c++) channels.push(buf.getChannelData(c));
      setSource({
        channels,
        sr: buf.sampleRate,
        duration: buf.duration,
        name: file.name.replace(/\.[^.]+$/, '') || 'audio',
        fileName: file.name,
        channelCount: buf.numberOfChannels,
      });
    } catch {
      setError("Impossible de lire ce fichier. Essaie un MP3, M4A ou WAV.");
      setSource(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const clear = useCallback(() => {
    setSource(null);
    setError('');
  }, []);

  /** Crêtes pour la forme d'onde, calculées à la largeur demandée. */
  const peaksFor = useCallback(
    (width: number) => (source ? computePeaks(source.channels, width) : null),
    [source],
  );

  return { source, loading, error, load, clear, peaksFor };
}
