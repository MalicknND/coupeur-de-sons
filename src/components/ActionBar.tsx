import { fmtTime } from '../lib/audio';
import type { PlayTag } from '../hooks/usePlayer';
import { Position } from './Position';
import { IconCheck, IconPlay, IconPlayRange, IconSave, IconShare, IconStop } from './Icons';

interface Props {
  tag: PlayTag | null;
  start: number;
  end: number;
  cursor: number | null;
  getSourcePosition: () => number | null;
  busy: boolean;
  progress: number;
  busyLabel: string;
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
  onCancel: () => void;
}

export function ActionBar({
  tag, start, end, cursor, getSourcePosition, busy, progress, busyLabel,
  status, statusKind, canShare, shareReady, disabled,
  onPlaySource, onPlayResult, onMarkA, onMarkB, onShare, onExport, onCancel,
}: Props) {
  return (
    <div className="actions">
      {busy ? (
        <div className="encoding">
          <div className="top">
            <span className="what">{busyLabel}…</span>
            <span className="pct">{Math.round(progress * 100)} %</span>
            <button className="btn sm" onClick={onCancel}>Annuler</button>
          </div>
          <div className="bar" role="progressbar" aria-valuenow={Math.round(progress * 100)}>
            <i style={{ width: `${Math.max(1, progress * 100)}%` }} />
          </div>
          <p className="status">Garde l'app ouverte à l'écran.</p>
        </div>
      ) : status ? (
        <p className={`status ${statusKind}`} role="status">{status}</p>
      ) : (
        <Position playing={tag !== null} getSourcePosition={getSourcePosition} cursor={cursor} />
      )}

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

      <div className="quad" style={canShare ? undefined : { gridTemplateColumns: 'repeat(3, 1fr)' }}>
        <button className="btn" onClick={onPlaySource} disabled={busy}>
          {tag === 'source' ? <IconStop /> : <IconPlay />}
          {tag === 'source' ? 'Stop' : 'Original'}
        </button>
        <button className="btn" onClick={onPlayResult} disabled={disabled || busy}>
          {tag === 'result' ? <IconStop /> : <IconPlayRange />}
          {tag === 'result' ? 'Stop' : 'Résultat'}
        </button>
        {canShare && (
          <button className="btn primary" onClick={onShare} disabled={disabled || busy}>
            {shareReady ? <IconCheck /> : <IconShare />}
            {shareReady ? 'Envoyer' : 'Partager'}
          </button>
        )}
        <button
          className={canShare ? 'btn' : 'btn primary'}
          onClick={onExport}
          disabled={disabled || busy}
        >
          <IconSave />
          Enregistrer
        </button>
      </div>
    </div>
  );
}
