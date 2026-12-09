import type { CSSProperties } from 'react';
import { IconChevron, IconSliders } from './Icons';
import type { Format } from '../lib/exporter';

interface Props {
  gain: number;
  fadeIn: boolean;
  fadeOut: boolean;
  fmt: Format;
  allowWav: boolean;
  disabled: boolean;
  onGain: (v: number) => void;
  onFadeIn: (v: boolean) => void;
  onFadeOut: (v: boolean) => void;
  onFmt: (v: Format) => void;
}

const FORMATS: Array<{ id: Format; label: string }> = [
  { id: 'mp3-128', label: 'MP3 128' },
  { id: 'mp3-192', label: 'MP3 192' },
  { id: 'mp3-320', label: 'MP3 320' },
  { id: 'wav', label: 'WAV' },
];

export function Settings({
  gain, fadeIn, fadeOut, fmt, allowWav, disabled,
  onGain, onFadeIn, onFadeOut, onFmt,
}: Props) {
  const label = FORMATS.find((f) => f.id === fmt)?.label ?? '';
  return (
    <details className="more">
      <summary>
        <IconSliders />
        Réglages
        <span className="more-sum">{label} · {gain} %</span>
        <span className="chev"><IconChevron /></span>
      </summary>
      <div className="more-body">
        <div>
          <div className="row">
            <span className="k">Volume</span>
            <span className="v">{gain} %</span>
          </div>
          <input
            type="range" min={0} max={200} step={5} value={gain} disabled={disabled}
            style={{ '--p': `${(gain / 200) * 100}%` } as CSSProperties}
            onChange={(e) => onGain(Number(e.target.value))}
            aria-label="Volume du résultat en pourcentage"
          />
        </div>

        <label className="switch">
          <input type="checkbox" checked={fadeIn} disabled={disabled} onChange={(e) => onFadeIn(e.target.checked)} />
          <span className="track"><i /></span>
          <span className="k">Fondu d'entrée (1 s)</span>
        </label>

        <label className="switch">
          <input type="checkbox" checked={fadeOut} disabled={disabled} onChange={(e) => onFadeOut(e.target.checked)} />
          <span className="track"><i /></span>
          <span className="k">Fondu de sortie (1 s)</span>
        </label>

        <div>
          <div className="row" style={{ marginBottom: 8 }}>
            <span className="k">Format d'export</span>
          </div>
          <div className="chips">
            {FORMATS.map((f) => (
              <button
                key={f.id}
                className="chip-fmt"
                aria-pressed={fmt === f.id}
                disabled={disabled || (f.id === 'wav' && !allowWav)}
                title={f.id === 'wav' && !allowWav ? 'Indisponible au-delà de 5 min' : undefined}
                onClick={() => onFmt(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </details>
  );
}
