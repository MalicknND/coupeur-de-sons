import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fmtSize, fmtTime, sourceToResult, type Mode, type Options } from './lib/audio';
import {
  Cancelled, canShareFiles, estimateBytes, render, saveBlob, shareFile, type Format,
} from './lib/exporter';
import { useAudioSource } from './hooks/useAudioSource';
import { usePlayer } from './hooks/usePlayer';
import { Dropzone } from './components/Dropzone';
import { Tools } from './components/Tools';
import { Waveform, MIN_SEL } from './components/Waveform';
import { Bounds } from './components/Bounds';
import { Settings } from './components/Settings';
import { ActionBar } from './components/ActionBar';

const WAV_MAX_S = 300; // au-delà, un WAV devient ingérable (≈ 50 Mo/min)

interface Status {
  text: string;
  kind: '' | 'ok' | 'err';
}

export function App() {
  const { source, loading, progress: loadProgress, error, load, clear } = useAudioSource();

  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [mode, setMode] = useState<Mode>('keep');
  const [gain, setGain] = useState(100);
  const [fadeIn, setFadeIn] = useState(false);
  const [fadeOut, setFadeOut] = useState(false);
  const [fmt, setFmt] = useState<Format>('mp3-128');

  /** Tête de lecture, en temps du fichier d'origine. */
  // Repères posés explicitement. Non posé, A vaut 0 et B la fin du fichier :
  // c'est ce qui distingue « je n'ai rien choisi » de « j'ai choisi le début ».
  const [aSet, setASet] = useState(false);
  const [bSet, setBSet] = useState(false);
  const [cursor, setCursor] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState<Status>({ text: '', kind: '' });
  const [shareReady, setShareReady] = useState(false);
  const pending = useRef<{ key: string; file: File } | null>(null);
  const cancel = useRef(false);
  const [canShare] = useState(canShareFiles);

  const opts: Options = useMemo(
    () => ({
      start, end, mode,
      fadeIn: fadeIn ? 1 : 0,
      fadeOut: fadeOut ? 1 : 0,
      gain: gain / 100,
    }),
    [start, end, mode, fadeIn, fadeOut, gain],
  );

  // Les deux repères posés : le passage tourne en boucle.
  const loop = aSet && bSet;
  const player = usePlayer(source?.url ?? null, source?.duration ?? 0, opts, loop);
  const resultSeconds = source
    ? (mode === 'remove' ? source.duration - (end - start) : end - start)
    : 0;

  // Nouveau fichier : on repart de zéro.
  useEffect(() => {
    if (!source) return;
    setStart(0);
    setEnd(source.duration);
    setASet(false);
    setBSet(false);
    setCursor(null);
    setStatus({ text: '', kind: '' });
    pending.current = null;
    setShareReady(false);
  }, [source]);

  // Un réglage modifié invalide le fichier déjà encodé et prêt à partager,
  // et périme le message de la dernière exportation : il ne décrit plus l'état.
  useEffect(() => {
    pending.current = null;
    setShareReady(false);
    setStatus({ text: '', kind: '' });
  }, [opts, fmt]);

  // Changer un réglage invalide l'aperçu du résultat déjà planifié — mais ne
  // doit JAMAIS couper l'écoute de l'original, sinon marquer A puis B est impossible.
  const tagRef = useRef(player.tag);
  tagRef.current = player.tag;
  const stopRef = useRef(player.stop);
  stopRef.current = player.stop;
  const optsKey = `${start}|${end}|${mode}|${fadeIn}|${fadeOut}|${gain}`;
  useEffect(() => {
    if (tagRef.current === 'result') stopRef.current();
  }, [optsKey]);

  const allowWav = resultSeconds > 0 && resultSeconds <= WAV_MAX_S;
  useEffect(() => {
    if (fmt === 'wav' && !allowWav) setFmt('mp3-128');
  }, [fmt, allowWav]);

  /* ---------- Lecture ---------- */
  const playSource = useCallback(() => {
    if (!source) return;
    if (player.tag === 'source') player.stop();
    else player.play(cursor ?? 0, 'source');
  }, [source, player, cursor]);

  const playResult = useCallback(() => {
    if (!source) return;
    if (player.tag === 'result') player.stop();
    else player.play(cursor == null ? 0 : sourceToResult(cursor, start, end, mode), 'result');
  }, [source, player, cursor, start, end, mode]);

  const onSeek = useCallback(
    (t: number) => {
      setCursor(t);
      if (!source) return;
      if (player.tag === 'source') player.play(t, 'source');
      else if (player.tag === 'result') player.play(sourceToResult(t, start, end, mode), 'result');
    },
    [source, player, start, end, mode],
  );

  /* ---------- Marquage A / B ---------- */
  // A et B prennent la position de lecture courante ; à l'arrêt, la tête de lecture.
  // Arrondi au dixième, comme l'affichage et les boutons ± : sinon A 3,0 et B 7,0
  // donneraient un résultat de 4,1 s, ce qui se lit comme une erreur.
  const markAt = useCallback(
    () => Math.round((player.getSourcePosition() ?? cursor ?? 0) * 10) / 10,
    [player, cursor],
  );

  // Second appui : le repère est retiré, et la borne revient à son défaut.
  const onMarkA = useCallback(() => {
    if (!source) return;
    if (aSet) {
      setASet(false);
      setStart(0);
      return;
    }
    const t = Math.max(0, Math.min(markAt(), source.duration - MIN_SEL));
    setStart(t);
    setASet(true);
    // A posé après B : on repousse B à la fin plutôt que de refuser le geste.
    setEnd((e) => {
      if (e > t + MIN_SEL) return e;
      setBSet(false);
      return source.duration;
    });
  }, [source, aSet, markAt]);

  const onMarkB = useCallback(() => {
    if (!source) return;
    if (bSet) {
      setBSet(false);
      setEnd(source.duration);
      return;
    }
    const t = Math.min(source.duration, Math.max(markAt(), MIN_SEL));
    setEnd(t);
    setBSet(true);
    setStart((s) => {
      if (s < t - MIN_SEL) return s;
      setASet(false);
      return 0;
    });
  }, [source, bSet, markAt]);

  /* ---------- Sélection ---------- */
  // Déplacer une poignée vaut pose du repère : le geste est explicite.
  const onChangeBounds = useCallback((s: number, e: number) => {
    setStart((prev) => {
      if (prev !== s) setASet(true);
      return s;
    });
    setEnd((prev) => {
      if (prev !== e) setBSet(true);
      return e;
    });
  }, []);

  const onNudge = useCallback(
    (which: 'start' | 'end', delta: number) => {
      if (!source) return;
      if (which === 'start') {
        setASet(true);
        setStart((s) => Math.max(0, Math.min(s + delta, end - MIN_SEL)));
      } else {
        setBSet(true);
        setEnd((e) => Math.min(source.duration, Math.max(e + delta, start + MIN_SEL)));
      }
    },
    [source, start, end],
  );

  const onReset = useCallback(() => {
    if (!source) return;
    setStart(0);
    setEnd(source.duration);
    setASet(false);
    setBSet(false);
  }, [source]);

  /* ---------- Export ---------- */
  const run = useCallback(
    async (kind: 'save' | 'share') => {
      if (!source || busy) return;
      const key = JSON.stringify([opts, fmt]);

      // Second appui : le fichier est déjà encodé, on ouvre le partage tout de suite
      // (la feuille de partage exige un geste récent, cf. iOS).
      if (kind === 'share' && pending.current && pending.current.key === key) {
        const file = pending.current.file;
        pending.current = null;
        setShareReady(false);
        try {
          const r = await shareFile(file);
          setStatus(r === 'ok' ? { text: 'Partagé ✔', kind: 'ok' } : { text: '', kind: '' });
        } catch (e) {
          setStatus({ text: `Partage impossible : ${(e as Error).message}`, kind: 'err' });
        }
        return;
      }

      if (!resultSeconds) {
        setStatus({ text: 'La sélection est vide.', kind: 'err' });
        return;
      }

      player.stop();
      cancel.current = false;
      setBusy(true);
      setProgress(0);
      setStatus({ text: '', kind: '' });
      try {
        const { blob, ext, mime } = await render(
          source.reader, source.duration, opts, fmt, setProgress, () => cancel.current,
        );
        const filename = `${source.name}-coupe.${ext}`;
        if (kind === 'share') {
          const file = new File([blob], filename, { type: mime });
          const r = await shareFile(file);
          if (r === 'gesture') {
            pending.current = { key, file };
            setShareReady(true);
            setStatus({ text: 'Encodage terminé. Appuie à nouveau pour ouvrir le partage.', kind: 'ok' });
          } else {
            setStatus(r === 'ok' ? { text: 'Partagé ✔', kind: 'ok' } : { text: '', kind: '' });
          }
        } else {
          saveBlob(filename, blob);
          setStatus({ text: `Enregistré · ${fmtSize(blob.size)} ✔`, kind: 'ok' });
        }
      } catch (e) {
        if (e instanceof Cancelled) setStatus({ text: 'Encodage annulé.', kind: '' });
        else setStatus({ text: `Impossible : ${(e as Error).message}`, kind: 'err' });
      } finally {
        setBusy(false);
        setProgress(0);
      }
    },
    [source, busy, opts, fmt, resultSeconds, player],
  );

  const sizeLabel = source ? fmtSize(estimateBytes(resultSeconds, fmt, source.channelCount)) : '—';
  const busyLabel = fmt === 'wav' ? 'Préparation WAV' : 'Encodage MP3';
  // Une sélection vide bloque l'export : on le dit, plutôt que de laisser un bouton mort.
  const emptyText =
    source && resultSeconds <= 0
      ? mode === 'remove'
        ? "Rien à exporter : tout le fichier est supprimé."
        : "Rien à exporter : la sélection est vide."
      : '';
  const statusText = status.text || emptyText;
  const statusKind = status.text ? status.kind : '';

  return (
    <div className="app">
      {!source ? (
        <Dropzone onFile={load} loading={loading} progress={loadProgress} error={error} />
      ) : (
        <>
          <div className="card file">
            <div className="meta">
              <div className="name" title={source.fileName}>{source.fileName}</div>
              <div className="sub">
                {fmtTime(source.duration)} · {source.channelCount === 1 ? 'mono' : 'stéréo'} ·{' '}
                {Math.round(source.sampleRate / 1000)} kHz
                {source.ranged && ' · lecture par plage'}
              </div>
            </div>
            <button className="btn sm" onClick={clear}>Changer</button>
          </div>

          <Tools active="trim" />

          <Waveform
            peaks={source.peaks}
            duration={source.duration}
            start={start}
            end={end}
            mode={mode}
            cursor={cursor}
            playing={player.playing}
            disabled={busy}
            getSourcePosition={player.getSourcePosition}
            onChange={onChangeBounds}
            onSeek={onSeek}
          />

          <Bounds
            start={start}
            end={end}
            duration={source.duration}
            mode={mode}
            resultSeconds={resultSeconds}
            sizeLabel={sizeLabel}
            disabled={busy}
            onNudge={onNudge}
            onMode={setMode}
            onReset={onReset}
          />

          <Settings
            gain={gain}
            fadeIn={fadeIn}
            fadeOut={fadeOut}
            fmt={fmt}
            allowWav={allowWav}
            disabled={busy}
            onGain={setGain}
            onFadeIn={setFadeIn}
            onFadeOut={setFadeOut}
            onFmt={setFmt}
          />

          <p className="hint">
            Lance <b>Original</b>, puis appuie sur <b>A</b> au début du passage et sur <b>B</b> à la
            fin. Ajuste ensuite avec les poignées ou les boutons ±.
          </p>

          <ActionBar
            tag={player.tag}
            start={start}
            end={end}
            aSet={aSet}
            bSet={bSet}
            loop={loop}
            cursor={cursor}
            getSourcePosition={player.getSourcePosition}
            busy={busy}
            progress={progress}
            busyLabel={busyLabel}
            status={statusText}
            statusKind={statusKind}
            canShare={canShare}
            shareReady={shareReady}
            disabled={!resultSeconds}
            onPlaySource={playSource}
            onPlayResult={playResult}
            onMarkA={onMarkA}
            onMarkB={onMarkB}
            onShare={() => void run('share')}
            onExport={() => void run('save')}
            onCancel={() => { cancel.current = true; }}
          />
        </>
      )}
    </div>
  );
}
