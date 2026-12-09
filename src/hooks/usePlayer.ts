import { useCallback, useEffect, useRef, useState } from 'react';
import { renderBlock, resultLength, resultToSource, type Options } from '../lib/audio';
import { getAudioContext } from '../lib/ctx';

const CHUNK_S = 10; // durée d'un morceau rendu à la volée
const AHEAD_S = 25; // on garde ~25 s planifiées d'avance

export interface PlayerSource {
  channels: Float32Array[];
  sr: number;
  duration: number;
}

/** Ce qu'on écoute : le fichier d'origine, ou le résultat de la coupe. */
export type PlayTag = 'source' | 'result';

interface Internals {
  token: number;
  nodes: AudioBufferSourceNode[];
  timer: ReturnType<typeof setInterval> | null;
  startedAt: number;
  offset: number;
  opts: Options | null;
}

/** Options qui rendent le fichier tel quel : sert à écouter l'original. */
export function passthrough(duration: number): Options {
  return { start: 0, end: duration, mode: 'keep', fadeIn: 0, fadeOut: 0, gain: 1 };
}

/**
 * Lecture par morceaux planifiés : aucune copie intégrale du fichier en
 * mémoire, même pour un fichier d'une heure. Le même chemin de rendu sert
 * pour l'original (options neutres) et pour le résultat.
 */
export function usePlayer(src: PlayerSource | null) {
  const [tag, setTag] = useState<PlayTag | null>(null);
  const ref = useRef<Internals>({
    token: 0, nodes: [], timer: null, startedAt: 0, offset: 0, opts: null,
  });

  const stop = useCallback(() => {
    const s = ref.current;
    s.token++;
    if (s.timer) {
      clearInterval(s.timer);
      s.timer = null;
    }
    for (const n of s.nodes) {
      n.onended = null;
      try {
        n.stop();
      } catch {
        /* déjà arrêté */
      }
    }
    s.nodes = [];
    s.opts = null;
    setTag(null);
  }, []);

  /** `from` est exprimé dans le temps de ce qu'on va jouer (original ou résultat). */
  const play = useCallback(
    (from: number, o: Options, which: PlayTag) => {
      if (!src) return;
      stop();
      const ctx = getAudioContext();
      const sr = src.sr;
      const L = resultLength(src.channels[0].length, sr, o);
      if (!L) return;

      // Demander la lecture à la fin (ou au-delà) ne doit pas jouer un seul
      // échantillon : on repart du début, comme n'importe quel lecteur.
      const fromIdx = Math.round(from * sr);
      let next = fromIdx >= L - Math.round(0.1 * sr) ? 0 : Math.max(0, fromIdx);
      const s = ref.current;
      const token = ++s.token;
      s.nodes = [];
      s.opts = o;
      s.startedAt = ctx.currentTime + 0.08;
      s.offset = next / sr;
      let when = s.startedAt;

      const schedule = () => {
        if (token !== s.token) return;
        while (next < L && when - ctx.currentTime < AHEAD_S) {
          const n = Math.min(CHUNK_S * sr, L - next);
          const chans = renderBlock(src.channels, sr, o, next, n);
          const ab = ctx.createBuffer(chans.length, n, sr);
          chans.forEach((d, i) => ab.copyToChannel(d, i));
          const node = ctx.createBufferSource();
          node.buffer = ab;
          node.connect(ctx.destination);
          node.start(when);
          s.nodes.push(node);
          when += n / sr;
          next += n;
          if (next >= L) {
            node.onended = () => {
              if (token === s.token) stop();
            };
          }
        }
      };

      schedule();
      s.timer = setInterval(schedule, 1000);
      setTag(which);
    },
    [src, stop],
  );

  /** Position courante, exprimée dans le temps du FICHIER D'ORIGINE. */
  const getSourcePosition = useCallback(() => {
    const s = ref.current;
    if (!s.nodes.length || !s.opts || !src) return null;
    const ctx = getAudioContext();
    const total = resultLength(src.channels[0].length, src.sr, s.opts) / src.sr;
    const t = Math.max(0, Math.min(total, s.offset + (ctx.currentTime - s.startedAt)));
    return resultToSource(t, s.opts.start, s.opts.end, s.opts.mode);
  }, [src]);

  useEffect(() => stop, [stop]);

  return { tag, playing: tag !== null, play, stop, getSourcePosition };
}
