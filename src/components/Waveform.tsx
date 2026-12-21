import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fmtTime, type Mode } from '../lib/audio';
import { PEAK_BINS } from '../lib/source';

/* Valeurs imposées par la régie, en pixels CSS. */
const BAR = 2;
const GAP = 1;
const HANDLE_W = 3;
const FLAG_W = 26;
const FLAG_H = 30;
const GRAB_PX = 28;
const DRAG_PX = 6; // en deçà, c'est un tap et non un glissé
export const MIN_SEL = 0.05;

const C = {
  bg: '#0B0D0E',
  kept: '#F5F7F8',
  cut: '#55626A',
  sel: '#12333D',
  selRemove: '#3D1C22',
  playhead: '#C8F73A',
  a: '#3DD6F5',
  b: '#FFA02B',
  onHandle: '#0B0D0E',
  disabled: '#6F7B81',
};

interface Props {
  /** Crêtes min/max précalculées à l'import : PEAK_BINS paires. */
  peaks: Float32Array;
  duration: number;
  start: number;
  end: number;
  mode: Mode;
  /** Tête de lecture, en temps du fichier d'origine. */
  cursor: number | null;
  playing: boolean;
  disabled: boolean;
  getSourcePosition: () => number | null;
  onChange: (start: number, end: number) => void;
  onSeek: (sourceSeconds: number) => void;
}

type Grab =
  | { kind: 'handle'; which: 'start' | 'end' }
  | { kind: 'head'; last: number }
  | { kind: 'maybe'; downX: number; downT: number; moved: boolean };

export function Waveform({
  peaks: source, duration, start, end, mode, cursor, playing, disabled,
  getSourcePosition, onChange, onSeek,
}: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0, dpr: 1 });
  const grab = useRef<Grab | null>(null);
  const [held, setHeld] = useState<'start' | 'end' | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const apply = () => {
      const r = el.getBoundingClientRect();
      setBox({ w: Math.round(r.width), h: Math.round(r.height), dpr: window.devicePixelRatio || 1 });
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /** Une crête par barre : largeur disponible / pas de 3 px. */
  const bars = Math.max(1, Math.floor(box.w / (BAR + GAP)));

  /**
   * Les crêtes sont calculées une fois à l'import, à résolution fixe. Ici on
   * les regroupe à la largeur de l'écran — rien à recalculer sur le fichier.
   */
  const peaks = useMemo(() => {
    if (box.w <= 0) return null;
    const out = new Float32Array(bars * 2);
    const per = PEAK_BINS / bars;
    for (let i = 0; i < bars; i++) {
      const a = Math.floor(i * per);
      const b = Math.max(a + 1, Math.floor((i + 1) * per));
      let mn = 1;
      let mx = -1;
      for (let j = a; j < b && j < PEAK_BINS; j++) {
        if (source[2 * j] < mn) mn = source[2 * j];
        if (source[2 * j + 1] > mx) mx = source[2 * j + 1];
      }
      out[2 * i] = mn > mx ? 0 : mn;
      out[2 * i + 1] = mn > mx ? 0 : mx;
    }
    return out;
  }, [source, bars, box.w]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !peaks) return;
    const g = canvas.getContext('2d');
    if (!g) return;

    const { w: W, h: H, dpr } = box;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); // on dessine en pixels CSS
    const mid = H / 2;
    const xOf = (t: number) => (t / duration) * W;
    const sx = xOf(start);
    const ex = xOf(end);
    const removing = mode === 'remove';

    // 1. fond
    g.fillStyle = C.bg;
    g.fillRect(0, 0, W, H);

    // 2. sélection
    g.fillStyle = removing ? C.selRemove : C.sel;
    g.fillRect(sx, 0, ex - sx, H);

    // 3. barres — en mode « supprimer », les barres hors sélection sont les gardées
    const half = mid - 10;
    for (let i = 0; i < bars; i++) {
      const x = i * (BAR + GAP);
      const inside = x + BAR / 2 >= sx && x + BAR / 2 <= ex;
      const kept = removing ? !inside : inside;
      g.fillStyle = disabled ? C.cut : kept ? C.kept : C.cut;
      const top = mid - peaks[2 * i + 1] * half;
      const bot = mid - peaks[2 * i] * half;
      g.fillRect(x, top, BAR, Math.max(1, bot - top));
    }

    // 4. tête de lecture : trait 2 px, liseré 1 px couleur du fond, point rayon 5
    const pos = (playing ? getSourcePosition() : null) ?? cursor;
    if (pos != null) {
      const x = Math.round(xOf(pos));
      g.fillStyle = C.bg;
      g.fillRect(x - 2, 0, 4, H);
      g.fillStyle = C.playhead;
      g.fillRect(x - 1, 0, 2, H);
      g.beginPath();
      g.arc(x, mid, 5, 0, Math.PI * 2);
      g.fill();
    }

    // 5. poignées : trait 3 px, drapeau 26 × 30, A en haut, B en bas
    const handle = (x: number, color: string, letter: string, top: boolean, active: boolean) => {
      g.fillStyle = disabled ? C.disabled : color;
      const hx = Math.max(0, Math.min(W - HANDLE_W, x - HANDLE_W / 2));
      g.fillRect(hx, 0, HANDLE_W, H);
      // le drapeau regarde vers l'intérieur de la sélection, sans sortir du cadre
      let fx = top ? hx : hx + HANDLE_W - FLAG_W;
      fx = Math.max(0, Math.min(W - FLAG_W, fx));
      const fy = top ? 0 : H - FLAG_H;
      g.fillRect(fx, fy, FLAG_W, FLAG_H);
      if (active) {
        g.strokeStyle = C.kept;
        g.lineWidth = 2;
        g.strokeRect(fx + 1, fy + (top ? 1 : -1), FLAG_W - 2, FLAG_H);
      }
      g.fillStyle = disabled ? C.bg : C.onHandle;
      g.font = `700 15px 'IBM Plex Sans Variable', system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(letter, fx + FLAG_W / 2, fy + FLAG_H / 2 + 1);
    };
    handle(sx, C.a, 'A', true, held === 'start');
    handle(ex, C.b, 'B', false, held === 'end');
  }, [peaks, bars, box, duration, start, end, mode, cursor, playing, disabled, held, getSourcePosition]);

  useEffect(() => { draw(); }, [draw]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const loop = () => { draw(); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, draw]);

  /* ---------- Interaction ---------- */
  const timeAt = (clientX: number) => {
    const el = boxRef.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(duration, ((clientX - r.left) / r.width) * duration));
  };
  const pxPerSec = () => (box.w > 0 ? box.w / duration : 1);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    const t = timeAt(e.clientX);
    const k = pxPerSec();
    const dA = Math.abs(t - start) * k;
    const dB = Math.abs(t - end) * k;
    e.currentTarget.setPointerCapture(e.pointerId);
    // Tête de lecture : on la saisit par son point (au milieu), ou par son trait
    // quand aucune poignée n'est à portée. Le point l'emporte sur une poignée
    // posée au même endroit, sinon elle serait inaccessible au début du fichier.
    const pos = (playing ? getSourcePosition() : null) ?? cursor;
    if (pos != null) {
      const r = e.currentTarget.getBoundingClientRect();
      const dHead = Math.abs(t - pos) * k;
      const onDot = Math.abs(e.clientY - r.top - r.height / 2) <= 24;
      if (dHead <= GRAB_PX / 2 && (onDot || Math.min(dA, dB) > GRAB_PX)) {
        grab.current = { kind: 'head', last: performance.now() };
        onSeek(t);
        return;
      }
    }
    if (Math.min(dA, dB) <= GRAB_PX) {
      const which = dA <= dB ? 'start' : 'end';
      grab.current = { kind: 'handle', which };
      setHeld(which);
    } else {
      grab.current = { kind: 'maybe', downX: e.clientX, downT: t, moved: false };
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const gr = grab.current;
    if (!gr) return;
    const t = timeAt(e.clientX);
    if (gr.kind === 'head') {
      const now = performance.now();
      if (now - gr.last >= 60) { // on ne harcèle pas l'élément audio
        gr.last = now;
        onSeek(t);
      }
      return;
    }
    if (gr.kind === 'handle') {
      if (gr.which === 'start') onChange(Math.max(0, Math.min(t, end - MIN_SEL)), end);
      else onChange(start, Math.min(duration, Math.max(t, start + MIN_SEL)));
      return;
    }
    if (!gr.moved && Math.abs(e.clientX - gr.downX) < DRAG_PX) return;
    gr.moved = true; // glissé dans le vide : nouvelle sélection
    const a = Math.min(gr.downT, t);
    const z = Math.max(gr.downT, t);
    onChange(a, Math.max(z, a + MIN_SEL));
  };

  const release = (e: React.PointerEvent<HTMLDivElement>) => {
    const gr = grab.current;
    grab.current = null;
    setHeld(null);
    if (gr && gr.kind === 'head') onSeek(timeAt(e.clientX));
    else if (gr && gr.kind === 'maybe' && !gr.moved) onSeek(timeAt(e.clientX));
  };

  return (
    <div className="wave-card">
      <div
        ref={boxRef}
        className="wave"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={release}
        onPointerCancel={() => { grab.current = null; setHeld(null); }}
        role="application"
        aria-label="Forme d'onde : glisse les poignées A et B, touche pour placer la lecture, ou glisse le point vert"
      >
        <canvas
          ref={canvasRef}
          width={Math.round(box.w * box.dpr)}
          height={Math.round(box.h * box.dpr)}
        />
      </div>
      <div className="ruler">
        <span>0:00.0</span>
        <span>{fmtTime(duration / 2)}</span>
        <span>{fmtTime(duration)}</span>
      </div>
    </div>
  );
}
