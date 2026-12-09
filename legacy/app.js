(function () {
  'use strict';
  const A = window.AudioCore;
  const $ = (id) => document.getElementById(id);

  const st = {
    ctx: null,
    channels: null,   // Float32Array[] de la source
    sr: 44100,
    duration: 0,
    name: 'audio',
    start: 0,
    end: 0,
    mode: 'keep',
    peaks: null,
    drag: null,       // 'start' | 'end'
    playStartedAt: 0,
    playOffset: 0,    // décalage (s) dans le résultat où l'aperçu démarre
    playing: false,
    cursor: null,     // temps source du curseur de lecture
    raf: 0,
    busy: false,
    token: 0,
    sources: [],
    timer: 0,
    seeking: false,
  };

  const canvas = $('canvas');
  const g = canvas.getContext('2d');
  const MIN_SEL = 0.05;

  /* ---------- Contexte audio ---------- */
  function ctx() {
    if (!st.ctx) st.ctx = new (window.AudioContext || window.webkitAudioContext)();
    return st.ctx;
  }

  function decode(arrayBuffer) {
    const c = ctx();
    return new Promise((res, rej) => {
      const p = c.decodeAudioData(arrayBuffer, res, rej); // forme callback pour Safari ancien
      if (p && p.then) p.then(res, rej);
    });
  }

  /* ---------- Import ---------- */
  async function loadFile(file) {
    if (!file) return;
    stop();
    toast('Décodage…');
    try {
      const buf = await decode(await file.arrayBuffer());
      st.channels = [];
      for (let c = 0; c < buf.numberOfChannels; c++) st.channels.push(buf.getChannelData(c));
      st.sr = buf.sampleRate;
      st.duration = buf.duration;
      st.name = file.name.replace(/\.[^.]+$/, '') || 'audio';
      st.start = 0;
      st.end = buf.duration;
      st.cursor = null;
      $('empty').classList.add('hidden');
      $('editor').classList.remove('hidden');
      $('fname').textContent = file.name;
      $('fdur').textContent = A.fmtTime(buf.duration) + ' · ' + buf.numberOfChannels + ' canal(aux) · ' + Math.round(buf.sampleRate / 1000) + ' kHz';
      resize();
      refresh();
      toast('');
    } catch (err) {
      toast('Impossible de lire ce fichier (format non pris en charge ?)');
    }
  }

  $('pick').onclick = () => $('file').click();
  $('change').onclick = () => $('file').click();
  $('file').onchange = (e) => { loadFile(e.target.files[0]); e.target.value = ''; };

  const drop = $('empty');
  ['dragenter', 'dragover'].forEach((t) => document.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => document.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  document.addEventListener('drop', (e) => loadFile(e.dataTransfer && e.dataTransfer.files[0]));

  /* ---------- Waveform ---------- */
  function resize() {
    const r = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    if (st.channels) st.peaks = A.computePeaks(st.channels, canvas.width);
    draw();
  }
  window.addEventListener('resize', () => { if (st.channels) resize(); });

  function xOf(t) { return (t / st.duration) * canvas.width; }

  function draw() {
    if (!st.channels) return;
    const W = canvas.width, H = canvas.height, mid = H / 2;
    g.clearRect(0, 0, W, H);

    const sx = xOf(st.start), ex = xOf(st.end);
    const removing = st.mode === 'remove';

    g.fillStyle = removing ? 'rgba(255,77,157,.18)' : 'rgba(47,123,255,.20)';
    g.fillRect(sx, 0, ex - sx, H);

    const p = st.peaks;
    for (let i = 0; i < W; i++) {
      const inside = i >= sx && i <= ex;
      const kept = removing ? !inside : inside;
      g.fillStyle = kept ? '#6fa8ff' : '#3a4670';
      const top = mid - p[2 * i + 1] * mid * 0.95;
      const bot = mid - p[2 * i] * mid * 0.95;
      g.fillRect(i, top, 1, Math.max(1, bot - top));
    }

    if (st.cursor != null) {
      g.fillStyle = '#ffffff';
      g.fillRect(Math.round(xOf(st.cursor)) - 1, 0, 2, H);
    }

    // poignées (le rond reste entièrement visible même aux extrémités)
    const hw = Math.max(3, Math.round(W / 200));
    const r = hw * 2.6;
    [[sx, '#2f7bff'], [ex, '#7c3aed']].forEach(([x, col]) => {
      const cx = Math.max(r, Math.min(W - r, x));
      g.fillStyle = col;
      g.fillRect(x - hw / 2, 0, hw, H);
      g.beginPath();
      g.arc(cx, mid, r, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#fff';
      g.fillRect(cx - hw * 0.8, mid - hw * 1.2, hw * 0.5, hw * 2.4);
      g.fillRect(cx + hw * 0.3, mid - hw * 1.2, hw * 0.5, hw * 2.4);
    });
  }

  /* ---------- Interaction poignées ---------- */
  const wave = $('wave');
  function timeAt(ev) {
    const r = wave.getBoundingClientRect();
    return Math.max(0, Math.min(st.duration, ((ev.clientX - r.left) / r.width) * st.duration));
  }
  wave.addEventListener('pointerdown', (ev) => {
    if (!st.channels) return;
    const t = timeAt(ev);
    st.drag = Math.abs(t - st.start) <= Math.abs(t - st.end) ? 'start' : 'end';
    wave.setPointerCapture(ev.pointerId);
    setBound(st.drag, t);
  });
  wave.addEventListener('pointermove', (ev) => { if (st.drag) setBound(st.drag, timeAt(ev)); });
  ['pointerup', 'pointercancel'].forEach((t) => wave.addEventListener(t, () => { st.drag = null; }));

  function setBound(which, t) {
    stop();
    if (which === 'start') st.start = Math.max(0, Math.min(t, st.end - MIN_SEL));
    else st.end = Math.min(st.duration, Math.max(t, st.start + MIN_SEL));
    st.cursor = null;
    refresh();
  }
  document.querySelectorAll('[data-n]').forEach((b) => {
    b.onclick = () => {
      const which = b.dataset.n;
      setBound(which, st[which] + parseFloat(b.dataset.d));
    };
  });

  /* ---------- Options ---------- */
  document.querySelectorAll('#mode button').forEach((b) => {
    b.onclick = () => {
      stop();
      st.mode = b.dataset.mode;
      document.querySelectorAll('#mode button').forEach((x) => x.classList.toggle('on', x === b));
      refresh();
    };
  });
  $('gain').oninput = () => { $('gainOut').textContent = $('gain').value + ' %'; stop(); };
  $('fadeIn').onchange = stop;
  $('fadeOut').onchange = stop;

  function opts() {
    return {
      start: st.start, end: st.end, mode: st.mode,
      fadeIn: $('fadeIn').checked ? 1 : 0,
      fadeOut: $('fadeOut').checked ? 1 : 0,
      gain: parseInt($('gain').value, 10) / 100,
    };
  }
  function resultDuration() {
    const sel = st.end - st.start;
    return st.mode === 'remove' ? st.duration - sel : sel;
  }
  function refresh() {
    $('outStart').textContent = A.fmtTime(st.start);
    $('outEnd').textContent = A.fmtTime(st.end);
    $('resDur').textContent = A.fmtTime(resultDuration());
    if (!st.playing) $('seek').value = 0;
    draw();
  }

  /* ---------- Lecture du résultat complet, par morceaux (même pour un long fichier) ---------- */
  const CHUNK_S = 10;      // durée d'un morceau rendu à la volée
  const AHEAD_S = 25;      // on garde ~25 s planifiées d'avance
  const PREVIEW_END_S = 10; // bouton « Fin » : les 10 dernières secondes

  function resultSeconds() {
    return A.resultLength(st.channels[0].length, st.sr, opts()) / st.sr;
  }

  function play(fromSec, toSec) {
    if (!st.channels) return;
    stop();
    const c = ctx();
    if (c.state === 'suspended') c.resume();
    const o = opts();
    const L = A.resultLength(st.channels[0].length, st.sr, o);
    if (!L) { toast('Rien à écouter : la sélection est vide.'); return; }
    const sr = st.sr;
    let next = Math.max(0, Math.min(L - 1, Math.round(fromSec * sr)));
    const endIdx = toSec == null ? L : Math.min(L, Math.round(toSec * sr));
    let when = c.currentTime + 0.08;
    st.playStartedAt = when;
    st.playOffset = next / sr;
    st.playing = true;
    st.sources = [];
    const token = ++st.token;

    function schedule() {
      if (token !== st.token) return;
      while (next < endIdx && when - c.currentTime < AHEAD_S) {
        const n = Math.min(CHUNK_S * sr, endIdx - next);
        const chans = A.renderBlock(st.channels, sr, o, next, n);
        const ab = c.createBuffer(chans.length, n, sr);
        chans.forEach((d, i) => ab.copyToChannel(d, i));
        const src = c.createBufferSource();
        src.buffer = ab;
        src.connect(c.destination);
        src.start(when);
        st.sources.push(src);
        when += n / sr;
        next += n;
        if (next >= endIdx) src.onended = () => { if (token === st.token) stop(); };
      }
    }
    schedule();
    st.timer = setInterval(schedule, 1000);
    $(toSec == null ? 'playStart' : 'playEnd').textContent = '■ Stop';
    tick();
  }

  function tick() {
    if (!st.playing) return;
    const t = Math.max(0, st.playOffset + (st.ctx.currentTime - st.playStartedAt));
    st.cursor = A.resultToSource(t, st.start, st.end, st.mode);
    if (!st.seeking) $('seek').value = Math.round((t / resultSeconds()) * 1000);
    draw();
    st.raf = requestAnimationFrame(tick);
  }

  function stop() {
    st.token++;
    clearInterval(st.timer);
    (st.sources || []).forEach((s) => { s.onended = null; try { s.stop(); } catch (e) { /* déjà arrêté */ } });
    st.sources = [];
    cancelAnimationFrame(st.raf);
    const was = st.playing;
    st.playing = false;
    st.cursor = null;
    $('playStart').textContent = '▶ Écouter';
    $('playEnd').textContent = '⏭ Fin (10 s)';
    if (was) { $('seek').value = 0; draw(); }
  }

  $('playStart').onclick = () => (st.playing ? stop() : play($('seek').value / 1000 * resultSeconds(), null));
  $('playEnd').onclick = () => {
    if (st.playing) { stop(); return; }
    const R = resultSeconds();
    play(Math.max(0, R - PREVIEW_END_S), R);
  };

  // Curseur de position : on le déplace, on relâche, et la lecture reprend à cet endroit.
  const seek = $('seek');
  seek.addEventListener('input', () => {
    if (!st.channels) return;
    st.seeking = true;
    const t = seek.value / 1000 * resultSeconds();
    st.cursor = A.resultToSource(t, st.start, st.end, st.mode);
    draw();
  });
  seek.addEventListener('change', () => {
    st.seeking = false;
    if (st.channels) play(seek.value / 1000 * resultSeconds(), null);
  });

  /* ---------- Export ---------- */
  let dl = null; // capacité « downloads » (uniquement quand la page est hébergée sur claude.ai)
  try {
    if (window.claude && window.claude.use) {
      window.claude.use('downloads').then((d) => {
        dl = d;
        updateShareButton();
        if (d) { // cet hébergeur n'accepte pas .wav : MP3 uniquement
          const w = document.querySelector('#fmt option[value="wav"]');
          if (w) w.remove();
        }
      }, () => {});
    }
  } catch (e) { /* ignore */ }

  async function saveBlob(filename, blob) {
    if (dl) { await dl.save({ filename, data: blob }); return; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  // Partage via la feuille de partage du système (WhatsApp, Messages, AirDrop…).
  function canShareFiles() {
    try {
      return !!(navigator.canShare && navigator.canShare({ files: [new File([''], 'a.mp3', { type: 'audio/mpeg' })] }));
    } catch (e) { return false; }
  }
  async function shareFile(file) {
    try { await navigator.share({ files: [file], title: file.name }); return 'ok'; }
    catch (e) {
      if (e.name === 'AbortError') return 'cancel';
      if (e.name === 'NotAllowedError') return 'gesture'; // geste expiré pendant l'encodage
      throw e;
    }
  }

  /** Encode en MP3 par blocs (aucune copie complète du fichier), avec progression. */
  async function encodeMp3(o, L, kbps, onProgress) {
    if (!window.lamejs) throw new Error("l'encodeur MP3 n'est pas chargé (connexion nécessaire au premier lancement)");
    const nCh = Math.min(2, st.channels.length);
    const src = st.channels.slice(0, nCh);
    const enc = new window.lamejs.Mp3Encoder(nCh, st.sr, kbps);
    const BLOCK = 1152 * 16;
    const parts = [];
    let a = 0, last = performance.now();
    while (a < L) {
      const n = Math.min(BLOCK, L - a);
      const ch = A.renderBlock(src, st.sr, o, a, n);
      const l = A.toInt16(ch[0]);
      const out = nCh > 1 ? enc.encodeBuffer(l, A.toInt16(ch[1])) : enc.encodeBuffer(l);
      if (out.length) parts.push(out);
      a += n;
      if (performance.now() - last > 60) {
        onProgress(a / L);
        await new Promise((r) => setTimeout(r));
        last = performance.now();
      }
    }
    const tail = enc.flush();
    if (tail.length) parts.push(tail);
    return new Blob(parts, { type: 'audio/mpeg' });
  }

  async function render(o, L) {
    const fmt = $('fmt').value;
    if (fmt === 'wav') {
      return { blob: new Blob([A.encodeWav(A.processChannels(st.channels, st.sr, o), st.sr)], { type: 'audio/wav' }), ext: 'wav', mime: 'audio/wav' };
    }
    const kbps = parseInt(fmt.split('-')[1], 10);
    const blob = await encodeMp3(o, L, kbps, (p) => toast('Encodage MP3… ' + Math.round(p * 100) + ' %'));
    return { blob, ext: 'mp3', mime: 'audio/mpeg' };
  }

  let pending = null; // fichier prêt à partager (si le geste a expiré pendant l'encodage)

  async function run(mode) {
    if (!st.channels || st.busy) return;
    const o = opts();
    const key = JSON.stringify([o, $('fmt').value]);
    const sharing = mode === 'share';

    if (sharing && pending && pending.key === key) {            // 2e appui : on partage direct
      const f = pending.file; pending = null;
      $('share').textContent = 'Partager (WhatsApp…)';
      const r = await shareFile(f).catch((e) => { toast('Partage impossible : ' + e.message); return 'err'; });
      if (r === 'ok') toast('Partagé ✔');
      return;
    }

    const L = A.resultLength(st.channels[0].length, st.sr, o);
    if (!L) { toast('Rien à exporter : la sélection est vide.'); return; }
    stop();
    st.busy = true;
    $('export').disabled = true; $('share').disabled = true;
    try {
      const { blob, ext, mime } = await render(o, L);
      const filename = st.name + '-coupe.' + ext;
      if (sharing) {
        const file = new File([blob], filename, { type: mime });
        const r = await shareFile(file);
        if (r === 'gesture') {
          pending = { key, file };
          $('share').textContent = '✔ Prêt — appuie pour partager';
          toast("Encodage terminé. Appuie à nouveau sur le bouton pour ouvrir le partage.");
        } else toast(r === 'ok' ? 'Partagé ✔' : '');
      } else {
        toast('Enregistrement…');
        await saveBlob(filename, blob);
        toast('Fichier exporté ✔');
      }
    } catch (e) {
      toast('Impossible : ' + (e && e.message ? e.message : 'erreur'));
    } finally {
      st.busy = false;
      $('export').disabled = false; $('share').disabled = false;
    }
  }
  $('export').onclick = () => run('save');
  $('share').onclick = () => run('share');

  // Le bouton Partager n'apparaît que si le navigateur sait partager des fichiers
  // (iPhone, Android, Safari Mac…) et hors page de test claude.ai (où c'est bloqué).
  function updateShareButton() {
    const show = !dl && canShareFiles();
    $('share').classList.toggle('hidden', !show);
    $('export').classList.toggle('primary', !show);
  }
  updateShareButton();
  setTimeout(updateShareButton, 1500); // après résolution de la capacité « downloads »

  function toast(msg) { $('toast').textContent = msg; }

  /* ---------- PWA ---------- */
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
