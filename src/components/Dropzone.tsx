import { useEffect, useRef, useState } from 'react';

interface Props {
  onFile: (file: File) => void;
  loading: boolean;
  error: string;
}

const ACCEPT = 'audio/*,.mp3,.m4a,.wav,.ogg,.oga,.aac,.flac,.opus';

export function Dropzone({ onFile, loading, error }: Props) {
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

  return (
    <div className={over ? 'drop over' : 'drop'}>
      <div className="ico" aria-hidden="true">✂️</div>
      <h2>{loading ? 'Décodage…' : 'Importe un fichier audio'}</h2>
      <p>
        {error
          ? error
          : 'MP3, M4A, WAV, OGG, FLAC… Choisis le début et la fin, écoute, puis exporte.'}
      </p>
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
      <button className="btn primary" onClick={() => input.current?.click()} disabled={loading}>
        {loading ? 'Patiente…' : 'Choisir un fichier'}
      </button>
      <span className="badge">🔒 Tout reste sur ton appareil</span>
    </div>
  );
}
