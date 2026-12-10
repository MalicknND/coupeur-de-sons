import { useCallback, useEffect, useRef, useState } from 'react';
import { resultToSource, sourceToResult, type Options } from '../lib/audio';
import { getAudioContext } from '../lib/ctx';

/** Ce qu'on écoute : le fichier d'origine, ou le résultat de la coupe. */
export type PlayTag = 'source' | 'result';

interface Graph {
  el: HTMLAudioElement;
  gain: GainNode;
}

/**
 * Lecture par un élément <audio>.
 *
 * Le navigateur gère le flux et le déplacement nativement : rien n'est décodé
 * en mémoire, donc un fichier d'une heure se lit aussi bien qu'un extrait de
 * dix secondes. Volume et fondus passent par un GainNode piloté image par
 * image, et le mode « supprimer » saute la zone coupée pendant la lecture.
 */
export function usePlayer(url: string | null, duration: number, o: Options, loop: boolean) {
  const [tag, setTag] = useState<PlayTag | null>(null);
  const graph = useRef<Graph | null>(null);
  const raf = useRef(0);
  const opts = useRef(o);
  opts.current = o;
  const looping = useRef(loop);
  looping.current = loop;
  const mode = useRef<PlayTag>('source');

  // Un nouveau fichier : on repart d'un élément neuf.
  useEffect(() => {
    graph.current = null;
    setTag(null);
    return () => {
      cancelAnimationFrame(raf.current);
    };
  }, [url]);

  const stop = useCallback(() => {
    cancelAnimationFrame(raf.current);
    const g = graph.current;
    if (g) g.el.pause();
    setTag(null);
  }, []);

  /** Crée l'élément et le graphe au premier geste : iOS l'exige. */
  const ensure = useCallback((): Graph | null => {
    if (graph.current) return graph.current;
    if (!url) return null;
    const ctx = getAudioContext();
    const el = new Audio(url);
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    const gain = ctx.createGain();
    // Un élément ne peut être relié qu'une fois ; on garde le graphe.
    ctx.createMediaElementSource(el).connect(gain);
    gain.connect(ctx.destination);
    el.addEventListener('ended', () => {
      cancelAnimationFrame(raf.current);
      setTag(null);
    });
    graph.current = { el, gain };
    return graph.current;
  }, [url]);

  const resultSecondsOf = (op: Options) => {
    const a = Math.max(0, Math.min(duration, op.start));
    const b = Math.max(a, Math.min(duration, op.end));
    return op.mode === 'remove' ? duration - (b - a) : b - a;
  };

  /** Boucle de surveillance : bornes, saut de la zone coupée, fondus. */
  const watch = useCallback(() => {
    const g = graph.current;
    if (!g) return;
    const op = opts.current;
    const el = g.el;

    if (mode.current === 'source') {
      g.gain.gain.value = 1;
      // Les deux repères posés : on reboucle sur le passage.
      if (looping.current) {
        if (el.currentTime >= op.end - 0.01 || el.currentTime < op.start - 0.05) {
          el.currentTime = op.start;
        }
      }
      raf.current = requestAnimationFrame(watch);
      return;
    }

    {
      const { start, end } = op;
      const total = resultSecondsOf(op);
      if (op.mode === 'keep') {
        if (el.currentTime >= end - 0.01) {
          if (looping.current) el.currentTime = start;
          else { stop(); return; }
        }
      } else {
        // On ne lit pas la zone supprimée : on la saute.
        if (el.currentTime >= start - 0.01 && el.currentTime < end - 0.01) {
          if (end >= duration - 0.01) {
            if (looping.current) el.currentTime = 0;
            else { stop(); return; }
          } else {
            el.currentTime = end;
          }
        }
      }
      const r = sourceToResult(el.currentTime, start, end, op.mode);
      let f = op.gain ?? 1;
      const fi = op.fadeIn ?? 0;
      const fo = op.fadeOut ?? 0;
      if (fi > 0 && r < fi) f *= r / fi;
      if (fo > 0 && r > total - fo) f *= Math.max(0, (total - r) / fo);
      g.gain.gain.value = f;
    }
    raf.current = requestAnimationFrame(watch);
  }, [duration, stop]);

  /** `from` est en temps du résultat pour 'result', en temps source pour 'source'. */
  const play = useCallback(
    (from: number, which: PlayTag) => {
      const g = ensure();
      if (!g) return;
      const op = opts.current;
      mode.current = which;

      let at: number;
      if (which === 'result') {
        const total = resultSecondsOf(op);
        if (total <= 0) return;
        const r = from >= total - 0.05 ? 0 : Math.max(0, from);
        at = resultToSource(r, op.start, op.end, op.mode);
      } else if (looping.current) {
        at = from >= op.end - 0.05 || from < op.start ? op.start : from;
      } else {
        at = from >= duration - 0.05 ? 0 : Math.max(0, from);
      }

      g.gain.gain.value = which === 'result' ? (op.gain ?? 1) : 1;
      try {
        g.el.currentTime = at;
      } catch {
        /* métadonnées pas encore prêtes */
      }
      void g.el.play().catch(() => setTag(null));
      setTag(which);
      cancelAnimationFrame(raf.current);
      raf.current = requestAnimationFrame(watch);
    },
    [ensure, duration, watch],
  );

  /** Position courante dans le fichier d'origine. */
  const getSourcePosition = useCallback(() => {
    const g = graph.current;
    if (!g || g.el.paused) return null;
    return g.el.currentTime;
  }, []);

  useEffect(() => stop, [stop]);

  return { tag, playing: tag !== null, play, stop, getSourcePosition };
}
