import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computePeaks, renderBlock, resultLength, processChannels,
  resultToSource, sourceToResult, toInt16, encodeWav, fmtTime, shapeChunk, keptRanges,
} from '../src/lib/audio.ts';
import type { Options } from '../src/lib/audio.ts';

const SR = 8000;
const LEN = SR * 10; // 10 s

function ramp(): Float32Array[] {
  const l = new Float32Array(LEN);
  const r = new Float32Array(LEN);
  for (let i = 0; i < LEN; i++) {
    l[i] = Math.sin((i / SR) * 2 * Math.PI * 220);
    r[i] = -l[i] * 0.5;
  }
  return [l, r];
}

/** Rendu par blocs concaténé, pour comparer au rendu complet. */
function byBlocks(ch: Float32Array[], o: Options, block: number): Float32Array[] {
  const L = resultLength(ch[0].length, SR, o);
  const out = ch.map(() => new Float32Array(L));
  for (let a = 0; a < L; a += block) {
    const n = Math.min(block, L - a);
    const part = renderBlock(ch, SR, o, a, n);
    part.forEach((d, i) => out[i].set(d, a));
  }
  return out;
}

const modes: Options['mode'][] = ['keep', 'remove'];

for (const mode of modes) {
  test(`blocs === complet (${mode}, sans effet)`, () => {
    const ch = ramp();
    const o: Options = { start: 2.5, end: 7.25, mode };
    const full = processChannels(ch, SR, o);
    for (const block of [1152 * 16, 1000, 7777]) {
      const blk = byBlocks(ch, o, block);
      assert.equal(blk[0].length, full[0].length, 'longueur');
      for (let c = 0; c < 2; c++) assert.deepEqual(blk[c], full[c], `canal ${c}, bloc ${block}`);
    }
  });

  test(`blocs === complet (${mode}, fondus + gain)`, () => {
    const ch = ramp();
    const o: Options = { start: 1, end: 6, mode, fadeIn: 1, fadeOut: 1, gain: 1.4 };
    const full = processChannels(ch, SR, o);
    const blk = byBlocks(ch, o, 1152 * 16);
    for (let c = 0; c < 2; c++) assert.deepEqual(blk[c], full[c], `canal ${c}`);
  });
}

test('longueurs du résultat', () => {
  assert.equal(resultLength(LEN, SR, { start: 0, end: 10, mode: 'keep' }), LEN);
  assert.equal(resultLength(LEN, SR, { start: 0, end: 10, mode: 'remove' }), 0);
  assert.equal(resultLength(LEN, SR, { start: 2, end: 4, mode: 'keep' }), 2 * SR);
  assert.equal(resultLength(LEN, SR, { start: 2, end: 4, mode: 'remove' }), 8 * SR);
});

test('bornes hors limites et inversées', () => {
  assert.equal(resultLength(LEN, SR, { start: -5, end: 99, mode: 'keep' }), LEN);
  assert.equal(resultLength(LEN, SR, { start: 6, end: 3, mode: 'keep' }), 0);
});

test('fondu : début à 0, fin proche de 0', () => {
  const ch = ramp();
  const o: Options = { start: 0, end: 5, mode: 'keep', fadeIn: 1, fadeOut: 1 };
  const out = processChannels(ch, SR, o)[0];
  assert.equal(out[0], 0);
  assert.ok(Math.abs(out[out.length - 1]) < 1e-6, 'dernier échantillon quasi nul');
  // crête sur une fenêtre au milieu (un échantillon isolé peut tomber sur un zéro du sinus)
  let peak = 0;
  const c = Math.floor(out.length / 2);
  for (let i = c - 200; i < c + 200; i++) peak = Math.max(peak, Math.abs(out[i]));
  assert.ok(peak > 0.9, `milieu non atténué (crête ${peak})`);
});

test('écrêtage Int16', () => {
  const v = toInt16(new Float32Array([0, 1, -1, 2, -2, 0.5]));
  assert.equal(v[0], 0);
  assert.equal(v[1], 32767);
  assert.equal(v[2], -32768);
  assert.equal(v[3], 32767, 'au-dessus de 1 -> max');
  assert.equal(v[4], -32768, 'en dessous de -1 -> min');
});

test('taille et en-tête WAV', () => {
  const n = 100;
  const ch = [new Float32Array(n), new Float32Array(n)];
  const buf = encodeWav(ch, SR);
  assert.equal(buf.byteLength, 44 + n * 2 * 2);
  const v = new DataView(buf);
  assert.equal(String.fromCharCode(v.getUint8(0), v.getUint8(1), v.getUint8(2), v.getUint8(3)), 'RIFF');
  assert.equal(v.getUint16(22, true), 2, 'canaux');
  assert.equal(v.getUint32(24, true), SR, 'fréquence');
});

test('resultToSource', () => {
  assert.equal(resultToSource(1, 2, 5, 'keep'), 3);
  assert.equal(resultToSource(1, 2, 5, 'remove'), 1);
  assert.equal(resultToSource(3, 2, 5, 'remove'), 6);
});

test('computePeaks borné à [-1,1]', () => {
  const peaks = computePeaks(ramp(), 200);
  assert.equal(peaks.length, 400);
  for (let i = 0; i < peaks.length; i += 2) {
    assert.ok(peaks[i] <= peaks[i + 1], 'min <= max');
    assert.ok(peaks[i] >= -1.0001 && peaks[i + 1] <= 1.0001);
  }
});

test('fmtTime', () => {
  assert.equal(fmtTime(0), '0:00.0');
  assert.equal(fmtTime(83.456), '1:23.5');
  assert.equal(fmtTime(-3), '0:00.0');
  assert.equal(fmtTime(4138.9), '68:58.9');
});

test('sourceToResult est bien l\'inverse de resultToSource', () => {
  // keep
  assert.equal(sourceToResult(3, 2, 5, 'keep'), 1);
  assert.equal(sourceToResult(0, 2, 5, 'keep'), 0, 'avant la selection -> 0');
  assert.equal(sourceToResult(9, 2, 5, 'keep'), 3, 'apres la selection -> fin');
  // remove
  assert.equal(sourceToResult(1, 2, 5, 'remove'), 1);
  assert.equal(sourceToResult(6, 2, 5, 'remove'), 3);
  assert.equal(sourceToResult(3.5, 2, 5, 'remove'), 2, 'dans la zone coupee -> coupure');
  // aller-retour
  for (const mode of ['keep', 'remove']) {
    for (const r of [0, 0.75, 2.5]) {
      const back = sourceToResult(resultToSource(r, 2, 5, mode), 2, 5, mode);
      assert.ok(Math.abs(back - r) < 1e-9, `${mode} r=${r} -> ${back}`);
    }
  }
});

test('shapeChunk donne le même résultat que le rendu complet', () => {
  const ch = ramp();
  const o: Options = { start: 1, end: 6, mode: 'keep', fadeIn: 1, fadeOut: 1, gain: 1.3 };
  const full = processChannels(ch, SR, o)[0];
  const L = full.length;
  // on refait le même résultat en appliquant les effets bloc par bloc
  const plain: Options = { ...o, fadeIn: 0, fadeOut: 0, gain: 1 };
  const out = new Float32Array(L);
  const BLOCK = 997; // taille volontairement non ronde
  for (let a = 0; a < L; a += BLOCK) {
    const n = Math.min(BLOCK, L - a);
    const part = renderBlock(ch, SR, plain, a, n)[0];
    shapeChunk(part, a, L, SR, o);
    out.set(part, a);
  }
  for (let i = 0; i < L; i++) {
    assert.ok(Math.abs(out[i] - full[i]) < 1e-6, `échantillon ${i}`);
  }
});

test('keptRanges décrit les plages à conserver', () => {
  assert.deepEqual(keptRanges(10, { start: 2, end: 5, mode: 'keep' }), [[2, 5]]);
  assert.deepEqual(keptRanges(10, { start: 2, end: 5, mode: 'remove' }), [[0, 2], [5, 10]]);
  assert.deepEqual(keptRanges(10, { start: 0, end: 5, mode: 'remove' }), [[5, 10]]);
  assert.deepEqual(keptRanges(10, { start: 5, end: 10, mode: 'remove' }), [[0, 5]]);
  assert.deepEqual(keptRanges(10, { start: 0, end: 10, mode: 'remove' }), []);
  assert.deepEqual(keptRanges(10, { start: 4, end: 4, mode: 'keep' }), []);
});
