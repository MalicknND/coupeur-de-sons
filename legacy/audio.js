/* Fonctions audio pures (sans DOM) : testables sous Node. */
(function (root) {
  'use strict';

  /** Min/max par colonne pour dessiner la waveform. Retourne Float32Array(2n). */
  function computePeaks(channels, n) {
    const len = channels[0].length;
    const out = new Float32Array(n * 2);
    const step = len / n;
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * step);
      const b = Math.max(a + 1, Math.floor((i + 1) * step));
      const stride = Math.max(1, ((b - a) / 64) | 0);
      let mn = 1, mx = -1;
      for (let c = 0; c < channels.length; c++) {
        const d = channels[c];
        for (let j = a; j < b && j < len; j += stride) {
          const v = d[j];
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
      }
      out[2 * i] = mn > mx ? 0 : mn;
      out[2 * i + 1] = mn > mx ? 0 : mx;
    }
    return out;
  }

  function bounds(len, sr, o) {
    const s = Math.max(0, Math.min(len, Math.round(o.start * sr)));
    const e = Math.max(s, Math.min(len, Math.round(o.end * sr)));
    return { s: s, e: e };
  }

  /** Nombre d'échantillons du résultat. */
  function resultLength(len, sr, o) {
    const b = bounds(len, sr, o);
    return o.mode === 'remove' ? len - (b.e - b.s) : b.e - b.s;
  }

  /**
   * Rend n échantillons du résultat à partir de l'indice de sortie a,
   * sans jamais copier tout le fichier (utile pour les longs fichiers).
   * mode 'keep'   : garde [start, end]
   * mode 'remove' : supprime [start, end]
   */
  function renderBlock(channels, sr, o, a, n) {
    const len = channels[0].length;
    const b = bounds(len, sr, o);
    const s = b.s, e = b.e;
    const L = o.mode === 'remove' ? len - (e - s) : e - s;
    a = Math.max(0, a);
    n = Math.max(0, Math.min(n, L - a));
    const fi = Math.min(Math.round((o.fadeIn || 0) * sr), L);
    const fo = Math.min(Math.round((o.fadeOut || 0) * sr), L);
    const g = o.gain == null ? 1 : o.gain;

    return channels.map(function (src) {
      const out = new Float32Array(n);
      if (o.mode === 'remove') {
        const n1 = Math.max(0, Math.min(n, s - a));      // partie avant la coupe
        if (n1 > 0) out.set(src.subarray(a, a + n1), 0);
        if (n > n1) {                                     // partie après la coupe
          const from = a + n1 + (e - s);
          out.set(src.subarray(from, from + (n - n1)), n1);
        }
      } else {
        out.set(src.subarray(s + a, s + a + n), 0);
      }
      if (fi > a) {
        for (let i = 0; i < n && a + i < fi; i++) out[i] *= (a + i) / fi;
      }
      if (fo > 0 && a + n > L - fo) {
        for (let i = Math.max(0, L - fo - a); i < n; i++) out[i] *= (L - 1 - (a + i)) / fo;
      }
      if (g !== 1) for (let i = 0; i < n; i++) out[i] *= g;
      return out;
    });
  }

  /** Version « tout d'un coup » (fichiers courts, export WAV). */
  function processChannels(channels, sr, o) {
    const L = resultLength(channels[0].length, sr, o);
    return renderBlock(channels, sr, o, 0, L);
  }

  /** Temps dans le résultat -> temps dans la source (pour le curseur de lecture). */
  function resultToSource(t, start, end, mode) {
    if (mode === 'remove') return t < start ? t : t + (end - start);
    return start + t;
  }

  /** Float32 [-1,1] -> Int16 avec écrêtage. */
  function toInt16(f) {
    const out = new Int16Array(f.length);
    for (let i = 0; i < f.length; i++) {
      const x = Math.max(-1, Math.min(1, f[i]));
      out[i] = x < 0 ? x * 0x8000 : x * 0x7fff;
    }
    return out;
  }

  /** PCM 16 bits little-endian, canaux entrelacés. */
  function encodeWav(channels, sr) {
    const nCh = channels.length;
    const len = channels[0].length;
    const dataSize = len * nCh * 2;
    const buf = new ArrayBuffer(44 + dataSize);
    const v = new DataView(buf);
    function str(off, s) { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); }
    str(0, 'RIFF'); v.setUint32(4, 36 + dataSize, true); str(8, 'WAVE');
    str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, nCh, true); v.setUint32(24, sr, true);
    v.setUint32(28, sr * nCh * 2, true); v.setUint16(32, nCh * 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, dataSize, true);
    let p = 44;
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < nCh; c++) {
        const x = Math.max(-1, Math.min(1, channels[c][i]));
        v.setInt16(p, x < 0 ? x * 0x8000 : x * 0x7fff, true);
        p += 2;
      }
    }
    return buf;
  }

  /** 83.456 -> "1:23.5" */
  function fmtTime(t) {
    t = Math.max(0, t);
    const m = Math.floor(t / 60);
    const s = t - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }

  const api = { computePeaks, resultLength, renderBlock, processChannels, resultToSource, toInt16, encodeWav, fmtTime };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AudioCore = api;
})(typeof self !== 'undefined' ? self : this);
