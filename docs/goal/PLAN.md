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

- Tout en Node.js v24, sans dépendance externe (zlib et crypto sont des modules
  natifs). Réutilisation du cœur exact de l'atlas : `atlas/xpv4-core.js`.
- Chaque module expose `selfTest(log)` qui **jette** en cas d'échec, et se lance
  seul : `node xen0-lab/mX_*.js`.
- Aucune publication, aucun push : uniquement des fichiers locaux.
- Tout chiffre affiché vient d'un vrai run. Les docs disent ce qui n'a pas été
  vérifié.

## Jalons et critères « done »

| # | Jalon | Critère « done » | Type |
|---|---|---|---|
| M0 | squelette du labo | `xen0-lab/test_all.js` charge et exécute chaque module ; le cœur de l'atlas s'importe sans modification | rapide |
| M3 | acquisition sac à dos | le glouton `|Q_d|/c_d` atteint l'optimum LP (vérifié contre une résolution exacte) sur ≥ 1000 instances, et il fait mieux que les heuristiques `impact` et `density` | rapide |
| M5 | inférence vérifiable | serveur honnête accepté, serveur tricheur rejeté à coup sûr en mode complet ; coût de vérification mesuré ≥ 100× moins cher que la force brute ; détection du mode échantillonné conforme à la théorie | rapide |
| M1 | échantillonnage exact | χ² passe à N=1024 (seuil 1 %), TV ≤ 0,03 à N=65536, certificat de support vérifié, taux d'acceptation mesuré | moyen |
| M2 | domaine compressé | Top-K identique à la force brute, octets lus << octets compressés totaux, ratio mesuré | moyen |
| M4 | compilateur de liftings | rang minimal calculé pour ≥ 4 scores, égal aux dimensions connues, et certificat « pas de lifting de dimension < r » démontré sur un score de rang plein | moyen |

## Ordonnancement

1. **M0** (squelette) puis **M3** et **M5** (rapides, faits directement).
2. **M2** et **M4** lancés en parallèle en subagents (travail indépendant).
3. **M1** pendant que les subagents tournent.
4. Revue socratique de M2 et M4 à leur retour, correction, puis `test_all`.

## Journal

| # | Statut | Vérifié | Risque résiduel |
|---|---|---|---|
| M0 | à faire | | |
| M3 | à faire | | |
| M5 | à faire | | |
| M1 | à faire | | |
| M2 | à faire (subagent) | | |
| M4 | à faire (subagent) | | |
