# GOAL PLAN — « vazy fais tout »

## Objectif (reformulé)

Prototyper les **cinq directions** proposées à partir de `xeno-repos`, chacune avec
sa démonstration exécutable, sa preuve ou son théorème quand il y en a un, et un
test qui échoue si la propriété revendiquée est fausse :

1. **M1** échantillonnage exact du softmax géant (Op 2) avec certificat ;
2. **M2** recherche exacte directement sur des blocs compressés (octets lus) ;
3. **M3** acquisition optimale de coordonnées (sac à dos fractionnaire) ;
4. **M4** compilateur de liftings (dimension minimale = rang, certificat) ;
5. **M5** inférence vérifiable (serveur qui rend `(argmax, certificat)`).

Ce sont des **prototypes de démonstration**, pas des produits : le but est de
prouver l'idée, pas de l'industrialiser.

## Contraintes

- Tout en Node.js v24, sans dépendance externe (zlib est un module natif).
  Réutilisation du cœur exact de l'atlas : `xpv4-core.js`.
- Chaque module expose `selfTest(log)` qui **jette** en cas d'échec, et se lance
  seul : `node xen0-lab/mX_*.js`.
- Aucune publication non approuvée : le dépôt `bahira/xen0` (public, GitHub Pages)
  a été créé sur demande explicite de l'utilisateur.
- Tout chiffre affiché vient d'un vrai run. Les docs disent ce qui n'a pas été
  vérifié.

## Jalons et critères « done »

| # | Jalon | Critère « done » | Type | État |
|---|---|---|---|---|
| M0 | squelette du labo | `xen0-lab/test_all.js` exécute chaque module ; le cœur de l'atlas s'importe sans modification | rapide | **fait** |
| M3 | acquisition sac à dos | glouton `|Q_d|/c_d` certifié optimal pour le LP (dualité) sur 2000 instances, et jamais battu sur 720 permutations ; meilleur coût moyen que `impact` et aléatoire | rapide | **fait** |
| M5 | inférence vérifiable | certificat honnête accepté, 4 tricheurs rejetés, vérification 200× moins chère que la recherche | rapide | **fait** |
| M1 | échantillonnage exact | χ² sous le seuil 1 % à β=0,12 et β=1,02 ; enveloppe vérifiée par chunk ; coût mesuré = prédit `1 + W_cold/Z` | moyen | **fait** (efficace à β faible : 3,75 propositions ; exact mais coûteux à β=1 : 591, limite documentée) |
| M2 | domaine compressé | Top-K identique à la force brute, octets lus 18 % / 33 % du compressé | moyen | **fait** (répertoire quantifié int8 + deflate, 4,0× plus petit ; empreinte 0,997 du brut) |
| M2b | vrai codec XENO intégré | pages packées par `xeno.exe`, Top-10 exact, octets lus 3,11 % | moyen | **fait** (XENO 65,47 % vs zlib 77,55 %) |
| M4 | compilateur de liftings | rang minimal = dimension certifiée sur 4 cas, erreur de reconstruction ≤ 1e-9, certificat « rien en dessous » sur le rang plein | moyen | **fait** |
| M6 | RAG vérifié combiné | service HTTP : Top-K exact sur données compressées, certificat accepté/rejeté correctement, échantillonnage exact certifié ; ratio de vérification 167× dans la config retenue | moyen | **fait** (ratio non garanti : 7,6× à 49× selon N, D) |

## Ordonnancement

1. **M0** (squelette) puis **M3** et **M5** (rapides, faits directement).
2. **M2** et **M4** lancés en parallèle en subagents (travail indépendant).
3. **M1** pendant que les subagents tournent.
4. Revue socratique de M2 et M4 à leur retour, correction, puis `test_all`.

## Revue socratique (M2, M4)

**M2.** *Qu'as-tu vérifié exactement ?* Top-K identique à la force brute pour K=1
et K=16, et `bytesRead <` total compressé. *Qu'est-ce qui falsifierait ?* Un
désaccord d'ids ou de scores, ou `bytesRead ≥` total. *Quel chiffre vient d'un
run ?* Tous : je les ai reproduits en relançant `test_all`. *Qu'as-tu pas
vérifié ?* Le répertoire non compressé coûte 211 072 B pour 55 500 B économisés :
l'empreinte totale est **pire** que le brut. Résolu : inscrit dans `M2.md` comme
limite explicite ; le jalon prouve la logique de recherche, pas un gain mémoire.

**M4.** *Qu'as-tu vérifié ?* Rang numérique = dimension revendiquée sur 4 cas, et
reconstruction `|⟨Φ(q),Ψ(x)⟩ − s(q,x)| ≤ 1e-9` sur des points aléatoires.
*Qu'est-ce qui falsifierait ?* Un rang inférieur à la dimension annoncée sur un
cas où l'on sait que le lifting minimal vaut D+1. *Quel chiffre vient d'un run ?*
Tous, reproduits. *Qu'as-tu pas vérifié ?* Le rang est estimé sur des matrices
échantillonnées avec une tolérance : c'est un certificat numérique, pas une
preuve symbolique. Résolu : accepté comme tel, la limite est inscrite dans
`M4.md`.

## Journal

| # | Statut | Vérifié | Risque résiduel |
|---|---|---|---|
| M0 | fait | `node xen0-lab/test_all.js` : 6 modules, 0 skip | aucun |
| M3 | fait | dualité LP close 2000/2000 ; 720 permutations jamais battues | ordres gloutons intégral, pas LP fractionnaire |
| M5 | fait | 4 tricheurs rejetés, 200× moins cher | répertoire supposé de confiance |
| M1 | fait | χ² 4107 < 4307, acceptation 0,2585 | β modéré : à fort β l'enveloppe s'effondre (garde ajoutée) |
| M2 | fait | Top-K exact, 0,33 / 0,48 des octets | répertoire 211 KB > 55 KB économisés |
| M4 | fait | rang = dimension sur 4 cas | rang estimé, tolérance 1e-9 |
