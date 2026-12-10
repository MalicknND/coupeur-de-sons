import { useEffect, useState } from 'react';
import { fmtTime } from '../lib/audio';
import { IconLoop } from './Icons';

interface Props {
  playing: boolean;
  getSourcePosition: () => number | null;
  /** Position à afficher à l'arrêt : la tête de lecture. */
  cursor: number | null;
  /** Les deux repères sont posés : le passage tourne en boucle. */
  loop: boolean;
}

/**
 * Composant isolé : il se redessine ~10 fois par seconde pendant la lecture
 * sans entraîner le reste de l'application avec lui.
 */
export function Position({ playing, getSourcePosition, cursor, loop }: Props) {
  const [live, setLive] = useState<number | null>(null);

  useEffect(() => {
    if (!playing) {
      setLive(null);
      return;
    }
    let raf = 0;
    let last = -1;
    const loop = () => {
      const p = getSourcePosition();
      if (p != null && Math.abs(p - last) >= 0.1) {
        last = p;
        setLive(p);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, getSourcePosition]);

  const t = live ?? cursor;
  return (
    <p className={loop ? 'position loop' : 'position'}>
      {loop && <IconLoop />}
      {loop ? 'Boucle A–B' : 'Position'} · <span>{t == null ? '0:00.0' : fmtTime(t)}</span>
    </p>
  );
}
