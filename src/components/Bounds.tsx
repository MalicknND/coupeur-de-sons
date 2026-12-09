import { fmtTime, type Mode } from '../lib/audio';

interface Props {
  start: number;
  end: number;
  duration: number;
  mode: Mode;
  resultSeconds: number;
  sizeLabel: string;
  onNudge: (which: 'start' | 'end', delta: number) => void;
  onMode: (mode: Mode) => void;
  onReset: () => void;
}

export function Bounds({
  start, end, duration, mode, resultSeconds, sizeLabel, onNudge, onMode, onReset,
}: Props) {
  const full = start <= 0 && end >= duration;
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
      <div className="bounds">
        <div className="bound">
          <div className="lbl">
            <i className="dot" style={{ background: 'var(--start)' }} />
            Début
          </div>
          <output aria-label="Début de la sélection">{fmtTime(start)}</output>
          <div className="nudge">
            <button className="btn" onClick={() => onNudge('start', -1)} aria-label="Début, 1 seconde avant">−1s</button>
            <button className="btn" onClick={() => onNudge('start', -0.1)} aria-label="Début, 0,1 seconde avant">−</button>
            <button className="btn" onClick={() => onNudge('start', 0.1)} aria-label="Début, 0,1 seconde après">+</button>
            <button className="btn" onClick={() => onNudge('start', 1)} aria-label="Début, 1 seconde après">+1s</button>
          </div>
        </div>
        <div className="bound">
          <div className="lbl">
            <i className="dot" style={{ background: 'var(--end)' }} />
            Fin
          </div>
          <output aria-label="Fin de la sélection">{fmtTime(end)}</output>
          <div className="nudge">
            <button className="btn" onClick={() => onNudge('end', -1)} aria-label="Fin, 1 seconde avant">−1s</button>
            <button className="btn" onClick={() => onNudge('end', -0.1)} aria-label="Fin, 0,1 seconde avant">−</button>
            <button className="btn" onClick={() => onNudge('end', 0.1)} aria-label="Fin, 0,1 seconde après">+</button>
            <button className="btn" onClick={() => onNudge('end', 1)} aria-label="Fin, 1 seconde après">+1s</button>
          </div>
        </div>
      </div>

      <div className="seg">
        <button
          aria-pressed={mode === 'keep'}
          onClick={() => onMode('keep')}
        >
          Garder la sélection
        </button>
        <button
          className="danger"
          aria-pressed={mode === 'remove'}
          onClick={() => onMode('remove')}
        >
          Supprimer la sélection
        </button>
      </div>

      <div className="result">
        <span>
          Résultat <b>{fmtTime(resultSeconds)}</b>
        </span>
        <span>
          ≈ {sizeLabel}
          {!full && (
            <>
              {' · '}
              <button className="btn sm ghost" onClick={onReset} style={{ minHeight: 26, padding: '0 8px' }}>
                tout sélectionner
              </button>
            </>
          )}
        </span>
      </div>
    </div>
  );
}
