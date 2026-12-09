/** AudioContext partagé, créé au premier geste utilisateur (contrainte iOS). */
let ctx: AudioContext | null = null;

type Ctor = typeof AudioContext;

export function getAudioContext(): AudioContext {
  if (!ctx) {
    const W = window as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
    const Ctx = W.AudioContext ?? W.webkitAudioContext;
    if (!Ctx) throw new Error("ce navigateur ne gère pas l'audio Web");
    ctx = new Ctx();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}
