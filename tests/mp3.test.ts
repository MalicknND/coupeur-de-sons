import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeDelay, indexMp3, sliceRange } from '../src/lib/mp3.ts';

/** Fabrique un en-tête de trame MPEG1 couche III. */
function header(kbps: number, rate: number, padding = 0, mono = false): Uint8Array {
  const BR = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const RATES = [44100, 48000, 32000];
  const bi = BR.indexOf(kbps);
  const ri = RATES.indexOf(rate);
  assert.ok(bi > 0 && ri >= 0, 'paramètres de test valides');
  const h = new Uint8Array(4);
  h[0] = 0xff;
  h[1] = 0xfb; // MPEG1, couche III, sans CRC
  h[2] = (bi << 4) | (ri << 2) | (padding << 1);
  h[3] = mono ? 0xc0 : 0x00;
  return h;
}

function frameLen(kbps: number, rate: number, padding = 0) {
  return Math.floor((144 * kbps * 1000) / rate) + padding;
}

/** Suite de n trames identiques, précédée au besoin d'une étiquette ID3v2. */
function build(n: number, kbps = 128, rate = 44100, id3 = 0, mono = false): Uint8Array {
  const len = frameLen(kbps, rate);
  const out = new Uint8Array(id3 + n * len);
  if (id3) {
    out.set([0x49, 0x44, 0x33, 3, 0], 0); // "ID3", v2.3
    const size = id3 - 10;
    out[6] = (size >> 21) & 0x7f;
    out[7] = (size >> 14) & 0x7f;
    out[8] = (size >> 7) & 0x7f;
    out[9] = size & 0x7f;
  }
  for (let i = 0; i < n; i++) out.set(header(kbps, rate, 0, mono), id3 + i * len);
  return out;
}

test('indexe des trames à débit constant', () => {
  const idx = indexMp3(build(100));
  assert.ok(idx);
  assert.equal(idx.frames.length, 100);
  assert.equal(idx.sampleRate, 44100);
  assert.equal(idx.channels, 2);
  assert.equal(idx.samplesPerFrame, 1152);
  assert.equal(idx.totalSamples, 100 * 1152);
  assert.ok(Math.abs(idx.duration - (100 * 1152) / 44100) < 1e-9);
});

test('saute une étiquette ID3v2', () => {
  const idx = indexMp3(build(50, 128, 44100, 2048));
  assert.ok(idx);
  assert.equal(idx.audioStart, 2048);
  assert.equal(idx.frames.length, 50);
  assert.equal(idx.frames[0].offset, 2048);
});

test('reconnaît le mono et les autres fréquences', () => {
  const mono = indexMp3(build(20, 64, 48000, 0, true));
  assert.ok(mono);
  assert.equal(mono.channels, 1);
  assert.equal(mono.sampleRate, 48000);
});

test('refuse ce qui n\'est pas du MP3', () => {
  assert.equal(indexMp3(new Uint8Array(4096)), null);
  assert.equal(indexMp3(new Uint8Array([1, 2, 3])), null);
});

test('se resynchronise après des octets parasites', () => {
  const good = build(40);
  const noisy = new Uint8Array(good.length + 300);
  noisy.set(good.subarray(0, 417 * 10), 0);          // 10 trames
  noisy.fill(0x5a, 417 * 10, 417 * 10 + 300);        // bruit
  noisy.set(good.subarray(417 * 10), 417 * 10 + 300); // la suite
  const idx = indexMp3(noisy);
  assert.ok(idx);
  assert.equal(idx.frames.length, 40, 'toutes les trames retrouvées');
});

test('la découpe tombe sur une frontière de trame et recule un peu', () => {
  const bytes = build(1000);
  const idx = indexMp3(bytes);
  assert.ok(idx);
  const sr = idx.sampleRate;
  const s = sliceRange(bytes, idx, 10, 12);

  // le début de la tranche est bien une trame
  assert.equal(s.bytes[0], 0xff);
  assert.equal(s.bytes[1] & 0xe0, 0xe0);

  // on démarre avant la cible (réservoir de bits), jamais après
  assert.ok(s.startTime <= 10, `startTime ${s.startTime} <= 10`);
  assert.ok(10 - s.startTime < 0.4, 'mais pas trop tôt');

  // la tranche couvre bien jusqu'à 12 s
  const covered = (s.bytes.length / (idx.frames[1].offset - idx.frames[0].offset))
    * idx.samplesPerFrame / sr;
  assert.ok(s.startTime + covered >= 12, 'la fin demandée est incluse');
});

test('découpe aux bords : début et fin du fichier', () => {
  const bytes = build(500);
  const idx = indexMp3(bytes);
  assert.ok(idx);
  const head = sliceRange(bytes, idx, 0, 1);
  assert.equal(head.startTime, 0);
  const tail = sliceRange(bytes, idx, idx.duration - 1, idx.duration);
  assert.ok(tail.startTime < idx.duration);
  assert.equal(
    tail.bytes.length + (idx.frames.findIndex((f) => f.sample / idx.sampleRate >= tail.startTime) >= 0 ? 0 : 0) > 0,
    true,
  );
});

test('une plage plus large que le fichier reste dans les bornes', () => {
  const bytes = build(100);
  const idx = indexMp3(bytes);
  assert.ok(idx);
  const s = sliceRange(bytes, idx, -5, 9999);
  assert.equal(s.startTime, 0);
  assert.equal(s.bytes.length, bytes.length - idx.audioStart);
});

test('le retard d\'amorçage suit la taille de trame', () => {
  const v1 = indexMp3(build(50, 128, 44100));
  assert.ok(v1);
  assert.equal(v1.samplesPerFrame, 1152);
  assert.equal(decodeDelay(v1), 2257, 'MPEG1 : 1105 + 1152, mesuré contre ffmpeg');
});

test('ignore de faux en-têtes avant les vraies trames (ID3 de taille 0 suivi d\'octets parasites)', () => {
  const real = build(60, 128, 44100);
  // Étiquette ID3 qui annonce une taille nulle, puis des octets parasites dont
  // une suite ff e3 78 f0 : un en-tête MPEG 2.5 valide à 8 kHz, mono, relevé
  // dans un vrai fichier. Le prendre pour une trame décale tout l'index.
  const junk = new Uint8Array([
    0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0,
    0xc6, 0xb4, 0x00, 0x94, 0xfb, 0x11, 0x44, 0x01, 0x91, 0x68, 0x01, 0xf0,
    0xe2, 0x2c, 0x72, 0x12, 0xff, 0xe3, 0x78, 0xf0, 0x2f, 0x91, 0x00, 0x00,
  ]);
  const file = new Uint8Array(junk.length + real.length);
  file.set(junk, 0);
  file.set(real, junk.length);
  const idx = indexMp3(file);
  assert.ok(idx);
  assert.equal(idx.sampleRate, 44100);
  assert.equal(idx.channels, 2);
  assert.equal(idx.samplesPerFrame, 1152);
  assert.equal(idx.frames.length, 60);
  assert.equal(idx.frames[0].offset, junk.length);
});

test('une trame aux paramètres différents au milieu du flux est ignorée', () => {
  const a = build(30, 128, 44100);
  const stray = new Uint8Array(header(64, 48000, 0, true)); // faux positif isolé
  const b = build(30, 128, 44100);
  const file = new Uint8Array(a.length + stray.length + b.length);
  file.set(a, 0);
  file.set(stray, a.length);
  file.set(b, a.length + stray.length);
  const idx = indexMp3(file);
  assert.ok(idx);
  assert.equal(idx.sampleRate, 44100);
  assert.equal(idx.channels, 2);
  assert.equal(idx.frames.length, 60);
});
