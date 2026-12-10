import { useEffect, useRef, useState } from 'react';
import { IconAlert, IconLock, IconMusic } from './Icons';

interface Props {
  onFile: (file: File) => void;
  loading: boolean;
  /** Avancement du calcul de la forme d'onde, 0 à 1. */
  progress: number;
  error: string;
}

const ACCEPT = 'audio/*,.mp3,.m4a,.wav,.ogg,.oga,.aac,.flac,.opus';
const FORMATS = 'MP3, M4A, WAV, AAC, OGG, OPUS, FLAC';

export function Dropzone({ onFile, loading, progress, error }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  // Glisser-déposer sur toute la page, pas seulement sur l'encart.
  useEffect(() => {
    const show = (e: DragEvent) => { e.preventDefault(); setOver(true); };
    const hide = (e: DragEvent) => { e.preventDefault(); setOver(false); };
    const drop = (e: DragEvent) => {
      e.preventDefault();
      setOver(false);
      const f = e.dataTransfer?.files?.[0];
      if (f) onFile(f);
    };
    document.addEventListener('dragenter', show);
    document.addEventListener('dragover', show);
    document.addEventListener('dragleave', hide);
    document.addEventListener('drop', drop);
    return () => {
      document.removeEventListener('dragenter', show);
      document.removeEventListener('dragover', show);
      document.removeEventListener('dragleave', hide);
      document.removeEventListener('drop', drop);
    };
  }, [onFile]);

  const cls = ['drop', over ? 'over' : '', error ? 'error' : ''].filter(Boolean).join(' ');

  return (
    <div className="home">
      <div>
        <h1>Coupeur de sons</h1>
        <p className="tagline">Extrais le bon passage, puis envoie-le.</p>
      </div>

      <div className={cls}>
        <div className="ico">{error ? <IconAlert /> : <IconMusic />}</div>
        {loading ? (
          <>
            <h2>Analyse du fichier… {Math.round(progress * 100)} %</h2>
            <p>La forme d'onde se construit par tranches, sans charger tout le fichier.</p>
          </>
        ) : error ? (
          <>
            <h2>Fichier illisible</h2>
            <p>{error}</p>
          </>
        ) : over ? (
          <>
            <h2>Lâche pour importer</h2>
            <p className="formats">{FORMATS}</p>
          </>
        ) : (
          <>
            <h2>Importe un fichier audio</h2>
            <p className="formats">{FORMATS}</p>
          </>
        )}
      </div>

      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onFile(f);
        }}
      />
      <button className="btn primary block" onClick={() => input.current?.click()} disabled={loading}>
        {loading ? 'Patiente…' : error ? 'Choisir un autre fichier' : 'Choisir un fichier'}
      </button>
      <p className="privacy"><IconLock /> Tout reste sur ton appareil</p>
    </div>
  );
}
