import { fmtTime } from '../lib/audio';
import type { PlayTag } from '../hooks/usePlayer';

interface Props {
  tag: PlayTag | null;
  start: number;
  end: number;
  busy: boolean;
  progress: number;
  status: string;
  statusKind: '' | 'ok' | 'err';
  canShare: boolean;
  shareReady: boolean;
  disabled: boolean;
  onPlaySource: () => void;
  onPlayResult: () => void;
  onMarkA: () => void;
  onMarkB: () => void;
  onShare: () => void;
  onExport: () => void;
}

export function ActionBar({
  tag, start, end, busy, progress, status, statusKind, canShare, shareReady, disabled,
  onPlaySource, onPlayResult, onMarkA, onMarkB, onShare, onExport,
}: Props) {
  return (
    <div className="actions">
      {busy && (
        <div className="bar" role="progressbar" aria-valuenow={Math.round(progress * 100)}>
          <i style={{ width: `${Math.max(2, progress * 100)}%` }} />
        </div>
      )}
      <p className={statusKind ? `status ${statusKind}` : 'status'} role="status">{status}</p>

      <div className="marks">
        <button className="mark a" onClick={onMarkA} disabled={busy}>
          <b>A</b>
          <span>début</span>
          <em>{fmtTime(start)}</em>
        </button>
        <button className="mark b" onClick={onMarkB} disabled={busy}>
          <b>B</b>
          <span>fin</span>
          <em>{fmtTime(end)}</em>
        </button>
      </div>

      <div className="pair">
        <button className="btn" onClick={onPlaySource} disabled={busy}>
          {tag === 'source' ? '■ Stop' : '▶ Original'}
        </button>
        <button className="btn" onClick={onPlayResult} disabled={disabled || busy}>
          {tag === 'result' ? '■ Stop' : '▶ Résultat'}
        </button>
        {canShare && (
          <button className="btn primary" onClick={onShare} disabled={disabled || busy}>
            {shareReady ? '✔ Appuie pour partager' : 'Partager'}
          </button>
        )}
      </div>

      <button
        className={canShare ? 'btn block' : 'btn primary block'}
        onClick={onExport}
        disabled={disabled || busy}
      >
        {busy ? 'Encodage…' : 'Enregistrer le fichier'}
      </button>
    </div>
  );
}
