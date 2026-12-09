import type { CSSProperties } from 'react';
import type { Format } from '../lib/exporter';

interface Props {
  gain: number;
  fadeIn: boolean;
  fadeOut: boolean;
  fmt: Format;
  allowWav: boolean;
  onGain: (v: number) => void;
  onFadeIn: (v: boolean) => void;
  onFadeOut: (v: boolean) => void;
  onFmt: (v: Format) => void;
}

const FORMATS: Array<{ id: Format; label: string; hint: string }> = [
  { id: 'mp3-128', label: 'MP3 128', hint: 'léger, idéal WhatsApp' },
  { id: 'mp3-192', label: 'MP3 192', hint: 'bon compromis' },
  { id: 'mp3-320', label: 'MP3 320', hint: 'qualité maximale' },
  { id: 'wav', label: 'WAV', hint: 'sans perte, très lourd' },
];

export function Settings({
  gain, fadeIn, fadeOut, fmt, allowWav, onGain, onFadeIn, onFadeOut, onFmt,
}: Props) {
  const current = FORMATS.find((f) => f.id === fmt);
  return (
    <details className="more">
      <summary>
        ⚙️ Réglages
        <span className="chev" aria-hidden="true">⌄</span>
      </summary>
      <div className="more-body">
        <div>
          <div className="row">
            <span className="k">Volume</span>
            <span className="v">{gain} %</span>
          </div>
          <input
            type="range"
            min={0}
            max={200}
            step={5}
            value={gain}
            style={{ '--p': `${(gain / 200) * 100}%` } as CSSProperties}
            onChange={(e) => onGain(Number(e.target.value))}
            aria-label="Volume du résultat en pourcentage"
          />
        </div>

        <label className="switch">
          <input type="checkbox" checked={fadeIn} onChange={(e) => onFadeIn(e.target.checked)} />
          <span className="track"><i /></span>
          <span className="k">Fondu d'entrée (1 s)</span>
        </label>

        <label className="switch">
          <input type="checkbox" checked={fadeOut} onChange={(e) => onFadeOut(e.target.checked)} />
          <span className="track"><i /></span>
          <span className="k">Fondu de sortie (1 s)</span>
        </label>

        <div>
          <div className="row" style={{ marginBottom: 8 }}>
            <span className="k">Format d'export</span>
            <span className="v" style={{ minWidth: 0 }}>{current?.hint}</span>
          </div>
          <div className="chips">
            {FORMATS.map((f) => (
              <button
                key={f.id}
                className="chip"
                aria-pressed={fmt === f.id}
                disabled={f.id === 'wav' && !allowWav}
                title={f.id === 'wav' && !allowWav ? 'WAV seulement pour un extrait de moins de 5 min' : f.hint}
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
