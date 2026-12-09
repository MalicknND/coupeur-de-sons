# Coupeur de sons

PWA de découpe audio, 100 % côté client. Aucun fichier n'est envoyé sur un serveur :
tout le décodage, le rendu et l'encodage se font dans le navigateur.

## Démarrer

```bash
npm install
npm run dev        # http://localhost:5173
```

## Scripts

| Commande        | Effet                                        |
| --------------- | -------------------------------------------- |
| `npm run dev`   | serveur de développement                     |
| `npm run build` | vérification TypeScript puis build dans `dist/` |
| `npm run preview` | sert `dist/` (option `--host` pour le réseau local) |
| `npm test`      | tests Node du cœur audio                     |

## Marquage A / B

Inspiré de tc.audio, adapté à la découpe plutôt qu'à la répétition.

1. **▶ Original** lit le fichier entier.
2. **A** pose le début du passage à la position de lecture, **B** la fin.
3. **▶ Résultat** vérifie la coupe ; les poignées et les boutons ± affinent.

Deux règles de robustesse : poser A après B repousse B à la fin du fichier, poser
B avant A ramène A à zéro — aucun geste n'est refusé. Les positions sont arrondies
au dixième de seconde, comme l'affichage et les boutons ±, pour que
`résultat = B − A` se lise juste.

Le point important : marquer A puis B **n'interrompt pas la lecture**. L'aperçu du
résultat, lui, s'arrête dès qu'un réglage change, puisqu'il devient caduc.

## Déployer

Le déploiement est automatique : chaque push sur `main` déclenche
`.github/workflows/deploy.yml`, qui installe, lance les tests, construit et publie
sur GitHub Pages.

Une seule chose à faire une fois, dans le dépôt :
**Settings → Pages → Source : GitHub Actions**.

Le site vit sous `/coupeur-de-sons/`, d'où le script dédié :

```bash
npm run build:pages    # tsc --noEmit && vite build --base=/coupeur-de-sons/
```

Si tu renommes le dépôt, change ce `--base`, sinon les fichiers sont cherchés à la racine.

Le partage de fichiers et l'installation PWA exigent **HTTPS** (ou `localhost`).

## Architecture

```
src/
  lib/audio.ts      fonctions pures : crêtes, rendu par blocs, WAV, formats
  lib/exporter.ts   encodage MP3 (lamejs) et WAV, partage, enregistrement
  lib/ctx.ts        AudioContext partagé, créé au premier geste (contrainte iOS)
  hooks/            useAudioSource (décodage), usePlayer (lecture par morceaux)
  components/       Dropzone, Tools, Waveform, Bounds, Settings, ActionBar
tests/              tests du cœur audio (node --test, TypeScript natif)
legacy/             version vanilla d'origine, conservée en secours
```

### Règles de conception

- **Jamais de copie complète du fichier en mémoire.** `renderBlock(channels, sr, opts, a, n)`
  produit `n` échantillons du résultat à partir de l'indice `a`. Lecture et encodage
  consomment le fichier par blocs ; un fichier d'une heure ne tient jamais en entier
  dans un tampon de sortie.
- **lamejs est importé à la demande** (`import()`), donc dans un chunk séparé précaché
  par le service worker : le premier chargement reste léger et l'app fonctionne hors
  ligne, encodeur compris.
- **MP3 par défaut.** WAV proposé seulement en dessous de 5 min (≈ 50 Mo/min).

## Mesures

Encodage MP3 128 kbps mesuré à **~16× le temps réel** sur un Linux x86.
Un extrait de 5 min prend donc ~20 s ; un fichier de 69 min, plusieurs minutes.
Un téléphone est sensiblement plus lent — à mesurer sur l'appareil.

## Vérifié

- 13 tests du cœur audio : rendu par blocs identique au rendu complet (modes garder et
  supprimer), fondus, bornes hors limites, écrêtage Int16, en-tête WAV, conversions de temps.
- Parcours complet dans Chromium (Playwright, viewport 414×896) : import, décodage,
  waveform, glisser des poignées, glisser-pour-sélectionner, tap pour placer la lecture,
  bascule des modes, réglages, lecture, export. Aucune erreur console.
- Scénario A/B de bout en bout : lecture de l'original, A posé à 3,0 s, B à 7,1 s,
  lecture jamais interrompue entre les deux, résultat 4,1 s cohérent ; rattrapage de
  B avant A et de A après B ; arrêt de l'aperçu au changement de mode.
- Build sous-chemin servi sur `/coupeur-de-sons/` : scénario complet rejoué dessus,
  chemins des assets, du manifeste et du service worker corrects.
- Hors ligne : service worker actif au scope `/coupeur-de-sons/`, 10 entrées en cache
  dont l'encodeur MP3. Page rechargée réseau coupé, import, découpe et export réussis
  (9,04 s à 128 kbps produits sans réseau).
- MP3 exporté par le navigateur contrôlé avec ffprobe : débit et durée conformes,
  contenu fréquentiel correct, fondus appliqués. Mode « supprimer » : 18,05 s
  attendus sur une source de 30 s avec 12 s retirées.

## Pas encore vérifié

- Aucun test sur un vrai téléphone, ni sur Safari / iOS.
- Installation PWA et rendu du partage dans WhatsApp non testés.
- Temps d'encodage d'un fichier long sur mobile non mesuré.
- Le workflow GitHub Pages n'a jamais été exécuté : vérifié localement, pas sur CI.
