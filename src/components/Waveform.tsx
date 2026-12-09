import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computePeaks, fmtTime, type Mode } from '../lib/audio';

const HANDLE_GRAB_PX = 28; // zone de préhension d'une poignée
const DRAG_PX = 6; // au-delà, on crée une sélection ; en dessous, c'est un tap
export const MIN_SEL = 0.05;

interface Props {
  channels: Float32Array[];
  duration: number;
  start: number;
  end: number;
  mode: Mode;
  /** Tête de lecture, en temps du fichier d'origine. */
  cursor: number | null;
  playing: boolean;
  getSourcePosition: () => number | null;
  onChange: (start: number, end: number) => void;
  onSeek: (sourceSeconds: number) => void;
}

type Grab = { kind: 'handle'; which: 'start' | 'end' } | { kind: 'maybe'; downX: number; downT: number; moved: boolean };

export function Waveform({
  channels, duration, start, end, mode, cursor, playing, getSourcePosition, onChange, onSeek,
}: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const grab = useRef<Grab | null>(null);

  // Taille réelle en pixels de l'écran (netteté sur mobile).
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const apply = () => {
      const r = box.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      setSize({ w: Math.max(1, Math.round(r.width * dpr)), h: Math.max(1, Math.round(r.height * dpr)) });
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(box);
    return () => ro.disconnect();
  }, []);

  const peaks = useMemo(
    () => (size.w > 0 ? computePeaks(channels, size.w) : null),
    [channels, size.w],
  );

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !peaks) return;
    const g = canvas.getContext('2d');
    if (!g) return;

    const W = size.w;
    const H = size.h;
    const mid = H / 2;
    const xOf = (t: number) => (t / duration) * W;
    const sx = xOf(start);
    const ex = xOf(end);
    const removing = mode === 'remove';

    g.clearRect(0, 0, W, H);

    // bande de sélection
    g.fillStyle = removing ? 'rgba(255,77,157,.16)' : 'rgba(47,123,255,.17)';
    g.fillRect(sx, 0, ex - sx, H);

    // barres
    const keptGrad = g.createLinearGradient(0, 0, 0, H);
    keptGrad.addColorStop(0, '#8ab9ff');
    keptGrad.addColorStop(0.5, '#5f9bff');
    keptGrad.addColorStop(1, '#8ab9ff');
    for (let i = 0; i < W; i++) {
      const inside = i >= sx && i <= ex;
      const kept = removing ? !inside : inside;
      g.fillStyle = kept ? keptGrad : 'rgba(255,255,255,.14)';
      const top = mid - peaks[2 * i + 1] * mid * 0.94;
      const bot = mid - peaks[2 * i] * mid * 0.94;
      g.fillRect(i, top, 1, Math.max(1, bot - top));
    }

    // axe central
    g.fillStyle = 'rgba(255,255,255,.07)';
    g.fillRect(0, mid, W, 1);

    // tête de lecture (déjà en temps source)
    const pos = (playing ? getSourcePosition() : null) ?? cursor;
    if (pos != null) {
      const x = Math.round(xOf(pos));
      g.fillStyle = 'rgba(255,255,255,.9)';
      g.fillRect(x - 1, 0, 2, H);
      g.beginPath();
      g.arc(x, 5, 4, 0, Math.PI * 2);
      g.fill();
    }

    // poignées : le rond reste entièrement visible même aux extrémités
    const hw = Math.max(3, Math.round(W / 220));
    const r = hw * 2.7;
    const handles: Array<[number, string]> = [[sx, '#2f7bff'], [ex, '#7c3aed']];
    for (const [x, color] of handles) {
      const cx = Math.max(r, Math.min(W - r, x));
      g.fillStyle = color;
      g.fillRect(x - hw / 2, 0, hw, H);
      g.beginPath();
      g.arc(cx, mid, r, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,.95)';
      g.fillRect(cx - hw * 0.85, mid - hw * 1.2, hw * 0.5, hw * 2.4);
      g.fillRect(cx + hw * 0.35, mid - hw * 1.2, hw * 0.5, hw * 2.4);
    }
  }, [peaks, size.w, size.h, duration, start, end, mode, cursor, playing, getSourcePosition]);

  // redessin sur changement d'état
  useEffect(() => { draw(); }, [draw]);

  // boucle d'animation uniquement pendant la lecture
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const loop = () => {
      draw();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, draw]);

  /* ---------- Interaction ---------- */
  const timeAt = (clientX: number) => {
    const box = boxRef.current;
    if (!box) return 0;
    const r = box.getBoundingClientRect();
    return Math.max(0, Math.min(duration, ((clientX - r.left) / r.width) * duration));
  };
  const pxPerSec = () => {
    const box = boxRef.current;
    return box ? box.getBoundingClientRect().width / duration : 1;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const t = timeAt(e.clientX);
    const k = pxPerSec();
    const dStart = Math.abs(t - start) * k;
    const dEnd = Math.abs(t - end) * k;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (Math.min(dStart, dEnd) <= HANDLE_GRAB_PX) {
      grab.current = { kind: 'handle', which: dStart <= dEnd ? 'start' : 'end' };
    } else {
      grab.current = { kind: 'maybe', downX: e.clientX, downT: t, moved: false };
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = grab.current;
    if (!g) return;
    const t = timeAt(e.clientX);
    if (g.kind === 'handle') {
      if (g.which === 'start') onChange(Math.max(0, Math.min(t, end - MIN_SEL)), end);
      else onChange(start, Math.min(duration, Math.max(t, start + MIN_SEL)));
      return;
    }
    if (!g.moved && Math.abs(e.clientX - g.downX) < DRAG_PX) return;
    g.moved = true; // glissé dans le vide : on crée une nouvelle sélection
    const a = Math.min(g.downT, t);
    const b = Math.max(g.downT, t);
    onChange(a, Math.max(b, a + MIN_SEL));
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = grab.current;
    grab.current = null;
    if (g && g.kind === 'maybe' && !g.moved) {
      onSeek(timeAt(e.clientX));
    }
  };

  return (
    <div className="card wave-card">
      <div
        ref={boxRef}
        className="wave"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { grab.current = null; }}
        role="application"
        aria-label="Forme d'onde : glisse les poignées pour choisir le début et la fin, touche pour placer la lecture"
      >
        <canvas ref={canvasRef} width={size.w} height={size.h} />
      </div>
      <div className="ruler">
        <span>0:00.0</span>
        <span>{fmtTime(duration / 2)}</span>
        <span>{fmtTime(duration)}</span>
      </div>
    </div>
  );
}
