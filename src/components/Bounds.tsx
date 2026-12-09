import { useCallback, useEffect, useRef } from 'react';
import { fmtTime, type Mode } from '../lib/audio';
import { MIN_SEL } from './Waveform';

const STEPS = [-1, -0.1, 0.1, 1] as const;
const LABELS = ['−1s', '−', '+', '+1s'] as const;
const HOLD_DELAY = 400;
const HOLD_EVERY = 110;

interface Props {
  start: number;
  end: number;
  duration: number;
  mode: Mode;
  resultSeconds: number;
  sizeLabel: string;
  disabled: boolean;
  onNudge: (which: 'start' | 'end', delta: number) => void;
  onMode: (mode: Mode) => void;
  onReset: () => void;
}

/** Appui maintenu : on répète le pas après un délai, comme un clavier. */
function useRepeat(run: () => void) {
  const timers = useRef<{ t?: ReturnType<typeof setTimeout>; i?: ReturnType<typeof setInterval> }>({});
  const latest = useRef(run);
  latest.current = run;

  const clear = useCallback(() => {
    if (timers.current.t) clearTimeout(timers.current.t);
    if (timers.current.i) clearInterval(timers.current.i);
    timers.current = {};
  }, []);

  const down = useCallback(() => {
    latest.current();
    timers.current.t = setTimeout(() => {
      timers.current.i = setInterval(() => latest.current(), HOLD_EVERY);
    }, HOLD_DELAY);
  }, []);

  useEffect(() => clear, [clear]);
  return { down, clear };
}

function Nudge({ onStep, limits, disabled }: {
  onStep: (d: number) => void;
  limits: (d: number) => boolean;
  disabled: boolean;
}) {
  return (
    <div className="nudge">
      {STEPS.map((d, i) => (
        <NudgeButton key={d} delta={d} label={LABELS[i]} onStep={onStep} disabled={disabled || limits(d)} />
      ))}
    </div>
  );
}

function NudgeButton({ delta, label, onStep, disabled }: {
  delta: number; label: string; onStep: (d: number) => void; disabled: boolean;
}) {
  const { down, clear } = useRepeat(() => onStep(delta));
  return (
    <button
      className="btn"
      disabled={disabled}
      onPointerDown={down}
      onPointerUp={clear}
      onPointerLeave={clear}
      onPointerCancel={clear}
      aria-label={`${delta > 0 ? 'Avancer' : 'Reculer'} de ${Math.abs(delta)} seconde`}
    >
      {label}
    </button>
  );
}

export function Bounds({
  start, end, duration, mode, resultSeconds, sizeLabel, disabled, onNudge, onMode, onReset,
}: Props) {
  const full = start <= 0 && end >= duration;
  const empty = resultSeconds <= 0;

  return (
    <div>
      <div className="bound a">
        <div className="head">
          <span className="chip">A</span>
          <span className="lbl">Début</span>
          <output aria-label="Début de la sélection">{fmtTime(start)}</output>
        </div>
        <Nudge
          disabled={disabled}
          onStep={(d) => onNudge('start', d)}
          limits={(d) => (d < 0 ? start <= 0 : start >= end - MIN_SEL)}
        />
      </div>

      <div className="bound b">
        <div className="head">
          <span className="chip">B</span>
          <span className="lbl">Fin</span>
          <output aria-label="Fin de la sélection">{fmtTime(end)}</output>
        </div>
        <Nudge
          disabled={disabled}
          onStep={(d) => onNudge('end', d)}
          limits={(d) => (d < 0 ? end <= start + MIN_SEL : end >= duration)}
        />
      </div>

      <div className="seg" style={{ marginTop: 16 }}>
        <button aria-pressed={mode === 'keep'} disabled={disabled} onClick={() => onMode('keep')}>
          Garder la sélection
        </button>
        <button className="danger" aria-pressed={mode === 'remove'} disabled={disabled} onClick={() => onMode('remove')}>
          Supprimer la sélection
        </button>
      </div>

      <div className="result">
        <span>Résultat</span>
        <b>{fmtTime(resultSeconds)}</b>
        <span className="size">{empty ? '≈ —' : `≈ ${sizeLabel}`}</span>
        {!full && (
          <button className="all" onClick={onReset} disabled={disabled}>Tout sélectionner</button>
        )}
      </div>
    </div>
  );
}
