/**
 * Mesure la durée d'un fichier audio sans le décoder : l'élément <audio> lit
 * les métadonnées du conteneur en quelques dizaines de millisecondes et ne
 * charge rien en mémoire. Cela permet de refuser un fichier trop lourd avant
 * que decodeAudioData ne fasse tomber l'onglet.
 */
export function probeDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const el = new Audio();
    const done = (fn: () => void) => {
      el.removeAttribute('src');
      URL.revokeObjectURL(url);
      fn();
    };
    el.preload = 'metadata';
    el.addEventListener('loadedmetadata', () => {
      const d = el.duration;
      done(() => (Number.isFinite(d) && d > 0 ? resolve(d) : reject(new Error('durée inconnue'))));
    });
    el.addEventListener('error', () => done(() => reject(new Error('format non reconnu'))));
    el.src = url;
  });
}

/**
 * decodeAudioData produit du Float32 non compressé, rééchantillonné au taux du
 * contexte : 4 octets par échantillon et par canal. Un fichier d'une heure en
 * stéréo pèse donc environ 1,4 Go — au-delà de ce qu'un iPhone accepte.
 */
export function estimatePcmBytes(seconds: number, sampleRate: number, channels = 2): number {
  return seconds * sampleRate * channels * 4;
}

/**
 * Budget volontairement prudent : Safari sur iPhone tue l'onglet bien avant le
 * gigaoctet, et l'encodeur a besoin de place par-dessus. Mieux vaut un refus
 * lisible qu'un rechargement brutal.
 */
export const PCM_BUDGET_BYTES = 400 * 1024 * 1024;

export function maxDurationSeconds(sampleRate: number, channels = 2): number {
  return PCM_BUDGET_BYTES / (sampleRate * channels * 4);
}
