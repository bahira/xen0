# Support-Function Branch-and-Bound

### Exact vector search over 2²⁰ keys with one dual bound, applied to 46 problems

> **Provenance.** Synthèse écrite à partir des README et des monographies
> `CODEX-V5/V6/V7/V8/V9` de `xeno-repos`. Les théorèmes ci-dessous sont
> élémentaires et prouvés ici ; **tous les chiffres mesurés sont ceux des
> dépôts**, rien n'a été ré-exécuté pour ce papier. Les runs de l'auteur sont en
> 8 cœurs (gVisor, gcc 12.2) ; les re-vérifications des dépôts sont en 2 cœurs
> (i7-7660U, WSL, gcc 13.3). Seules les colonnes déterministes (argmax, recall,
> comptages, `memcmp`) sont comparables entre machines.

---

## Résumé

Quarante-six problèmes distincts — attention, KDE, réseaux euclidiens, chimie,
sonar, ray tracing, décodage de codes, thermodynamique, finance, génomique,
QUBO, #P, transfert latent entre modèles — sont ramenés à la maximisation d'une
forme linéaire `⟨Q, K_t⟩` sur `N = 2²⁰` vecteurs, puis résolus exactement par le
même branch-and-bound. La borne de coupe est le minimum de deux fonctions
d'appui : Hölder sur la boîte englobante, Cauchy-Schwarz sur la boule centrée.
On montre que ce minimum majore exactement le support de l'enveloppe convexe
des points, mais n'est en général **pas** le support de l'intersection
boîte ∩ boule (contre-exemple 2D à l'appui) : c'est une approximation extérieure
plus serrée que chacune des deux, pas une égalité géométrique. On donne aussi
les deux corrections qui rendent l'implémentation exacte (arrondi extérieur et
terme d'erreur de requête), et l'on sépare soigneusement *exactitude de
l'algorithme* et *exactitude de l'arithmétique*. La dernière section recense les
contre-exemples : cas où l'élagage s'effondre, où le gain ne reproduit pas, ou où
l'estimateur préfère une fausse loi.

---

## 1. Cadre

Soit `K_t ∈ R^D`, `t = 0..N−1`, `N = 2²⁰`, rangés en **pages** de 256 et
**chunks** de 16 (hiérarchie à deux niveaux, `D = 64` dans les expériences
d'origine, `D = 128` dans la famille `-d128`, la dimension de tête de
Llama-3 / Qwen / DeepSeek).

Deux opérateurs suffisent :

```
Op 1  (argmax / branch-and-bound)   t* = argmax_t ⟨Q, K_t⟩
Op 2  (partition de Gibbs)          ln Z(β,Q) = ln Σ_t exp(β⟨Q,K_t⟩/√D)
                                   E_β[V] = (Σ_t w_t V_t) / (Σ_t w_t)
```

Toute la collection applique Op 1 (et Op 2 quand la thermodynamique intervient)
à un bloc de 256 ou 16 vecteurs, jamais à N d'un coup.

---

## 2. Les bornes

**Définition 1 (fonction d'appui).** Pour un ensemble convexe `C` et une
direction `Q`, `h_C(Q) = sup_{x∈C} ⟨Q,x⟩`. Pour un ensemble fini
`B = {K_t : t ∈ I}`, on note `h_B = h_{conv(B)} = max_{t∈I} ⟨Q,K_t⟩`.

### Lemme 2 (borne boîte, Hölder)

Soit `L_d ≤ K_t[d] ≤ U_d` pour tout `t ∈ B` et tout `d`. Alors

```
h_boîte(Q) = Σ_d max(Q_d·L_d, Q_d·U_d)  ≥  h_B(Q)
```

**Preuve.** Pour `x ∈ [L,U]`, `⟨Q,x⟩ = Σ_d Q_d x_d ≤ Σ_d max(Q_d L_d, Q_d U_d)`,
car chaque terme est maximisé indépendamment sur l'intervalle. Le membre de
droite est `h` de la boîte, et `B ⊆ boîte`. ∎

C'est exactement Hölder : `⟨Q,x⟩ ≤ ‖Q‖₁‖x‖∞`, raffiné coordonnée par
coordonnée. La borne est **directionnelle** : elle rejette un pic orthogonal à
Q.

### Lemme 3 (borne boule, Cauchy-Schwarz)

Soit `μ ∈ R^D` quelconque et `R = max_{t∈B} ‖K_t − μ‖₂`. Alors

```
h_boule(Q) = ⟨Q,μ⟩ + ‖Q‖₂·R  ≥  h_B(Q)
```

**Preuve.** `⟨Q,K_t⟩ = ⟨Q,μ⟩ + ⟨Q,K_t−μ⟩ ≤ ⟨Q,μ⟩ + ‖Q‖‖K_t−μ‖ ≤ ⟨Q,μ⟩ + ‖Q‖R`. ∎

La borne est **isotrope** : elle ignore la direction des écarts.

### Théorème 4 (conjonction duale)

```
UB(B) = min( h_boîte(Q), h_boule(Q) )  ≥  h_B(Q)  =  max_{t∈B} ⟨Q,K_t⟩
```

**Preuve.** Minimum de deux majorants. ∎

### Proposition 5 (ce que le minimum est, et n'est pas)

Puisque `conv(B) ⊆ boîte ∩ boule`,

```
h_B  ≤  h_{boîte ∩ boule}  ≤  min(h_boîte, h_boule) = UB
```

La première inégalité peut être stricte, donc `UB` n'est **pas** en général la
fonction d'appui de l'intersection.

**Contre-exemple.** `A = [0,1]²`, `B = disque((1,0), 0.5)`, direction
`u = (1,1)/√2`. Alors `h_A(u) = 2/√2 = 1.4142`, `h_B(u) = 1/√2 + 0.5 = 1.2071`,
donc `UB = 1.2071`. Mais `A∩B` est un quart de disque dont le support vaut
`max(x+y)/√2` sous `(x−1)²+y² ≤ 0.25`, `x,y ∈ [0,1]`, atteint en `(1, 0.5)` :
`1.5/√2 = 1.0607 < 1.2071`.

Donc `min(h_boîte, h_boule)` est une enveloppe extérieure valide et plus serrée
que chacune, mais pas l'enveloppe exacte. C'est une borne, pas une description.

### Corollaire 6 (exactitude du branch-and-bound)

Soit `m` le K-ième plus grand score exact déjà évalué. Si `UB(B) < m`, aucun
`t ∈ B` ne peut entrer dans le Top-K. En parcourant les blocs par `UB`
décroissante et en n'ouvrant que ceux qui violent la condition, l'ensemble
retourné est exactement le Top-K de la force brute (aux ex æquo près, départagés
par l'id).

Les dépôts utilisent des marges `DP` (page) et `DC` (chunk) : on saute dès que
`UB < m − DP`. Avec `DP = DC = 0` le résultat est exact ; avec des marges, on
accepte de perdre des candidats à `δ` du K-ième. C'est le compromis mesuré en
attention : `min cos = 0.9994` sous élagage au lieu de `1.0` sans élagage.

### Remarque 7 (quantification : arrondi extérieur et erreur de requête)

L'implémentation entière quantifie les clés et la requête. En arrondissant la
boîte **vers l'extérieur** (`⌊·⌋` pour L, `⌈·⌉` pour U) avec
`s_B = max_t ‖K_t‖∞ / 127`, et en quantifiant `Q` en `int16` avec
`q_s = ‖Q‖∞ / 32767`, `Q^{i16}_d = round(Q_d/q_s)`, `ε_{Q,1} = Σ_d |Q_d − Q^{i16}_d q_s|` :

```
⟨Q,K_t⟩/√D  ≤  ( Σ_d Q^{i16}_d · B*_d ) · q_s·s_B/√D  +  127·ε_{Q,1}·s_B/√D
avec B*_d = (Q^{i16}_d ≥ 0) ? U_d : L_d
```

Le second terme est le prix exact de la quantification de la requête. Pour les
familles à clés **exactes** (`{−1,+1}` des spins et des mots de code, one-hot des
16-mers CRISPR, hypercube quantique), `s_B = 1` et l'erreur de clé est nulle :
seule reste l'erreur de requête, corrigée par `q_l1_err`, et le décodeur « ne
peut pas manquer l'optimum global ».

### Remarque 8 (exactitude de l'algorithme ≠ exactitude de l'arithmétique)

La borne est exacte, le score L0 en int8 ne l'est pas. Mesuré sur le FGT
(`xpv4-fgt-63d`, σ = 0.50) : `logKDE` int8 pur `0.6185` contre `0.5756` pour la
vérité, parce que la quantification int8 déforme le terme `−½‖x‖²` à petit σ.
L'exactitude n'est retrouvée qu'après **rerank FP32 des chunks survivants**.
Toute la bibliothèque suit ce schéma : borne entière pour élaguer, réévaluation
exacte pour décider.

### Proposition 5′ (slack de la borne duale)

Pour tout bloc `B` de centre `μ` et de rayon `R = max_{t∈B} ‖K_t − μ‖`, et toute
direction `Q` :

```
0  ≤  UB(B) − h_B(Q)  ≤  2‖Q‖₂ R
```

**Preuve.** `UB ≤ h_boule = ⟨Q,μ⟩ + ‖Q‖R`. D'autre part, pour tout `t ∈ B`,
`⟨Q,K_t⟩ ≥ ⟨Q,μ⟩ − ‖Q‖‖K_t−μ‖ ≥ ⟨Q,μ⟩ − ‖Q‖R`, donc `h_B ≥ ⟨Q,μ⟩ − ‖Q‖R`. On
soustrait. ∎

Conséquences :

- le slack est proportionnel à `‖Q‖R` : il ne dépend **que** du rayon du bloc,
  pas du choix des coordonnées (une rotation change `R` mais pas les rayons
  intrinsèques d'un bloc donné) ;
- il explique la « malédiction de l'enveloppe » : sur un attracteur chaotique,
  `R` reste grand, donc `UB − h_B` reste grand et l'élagage s'effondre même
  quand la borne est exacte ;
- il donne la seule condition suffisante de coupe sans évaluation :
  `⟨Q,μ⟩ + ‖Q‖R < m`, et la borne dure : aucun raffinement de la borne duale
  ne peut faire mieux que `2‖Q‖R` sur un bloc de rayon `R`.



---

## 3. Le principe de relèvement

**Définition 9.** Un *lifting* est un couple d'applications `Φ` (requête) et `Ψ`
(clé) tel que le score d'intérêt s'écrive `s(q,x) = ⟨Φ(q), Ψ(x)⟩`. Un problème
« non linéaire » devient alors une instance de Op 1 / Op 2, et hérite des bornes
du Théorème 4 sans modification.

Les identités reposent sur trois briques seulement :

1. **compléter le carré** : `⟨q,x⟩ − ½‖x‖² = −½‖q−x‖² + ½‖q‖²` (Gaussienne,
   CVP, Wasserstein) ;
2. **homogénéiser une norme** : `[x, −‖x‖²]` transforme un ratio quadratique en
   forme linéaire (Tanimoto, Sharpe) ;
3. **encoder exactement en ±1 / one-hot** : un score combinatoire devient un
   produit scalaire entier sans quantification (spins, code, CRISPR, qubits).

Le cas des ratios mérite d'être isolé, car c'est le plus réutilisable :

**Lemme 10 (Dinkelbach).** Pour `f, g` affine en `x` avec `g(x) > 0`, maximiser
`f(x)/g(x)` sur un ensemble fini se fait en itérant
`λ ← f(x*)/g(x*)` où `x* = argmax_x [f(x) − λ g(x)]`. Chaque itération est une
instance linéaire exacte, et la suite `λ` est croissante et converge en un nombre
fini d'itérations vers le maximum global.

**Lemme 11 (level-set d'un ratio).** Pour `λ ∈ R`, `c₀ > 0` :

```
⟨Q_on, K⟩ / (⟨Q_off, K⟩ + c₀) > λ   ⟺   ⟨Q_on − λ Q_off, K⟩ > λ c₀
```

Donc on optimise une sélectivité dynamique on/off-target sur un index **gelé**,
sans ajouter de coordonnée ni ré-indexer : la requête change, la clé non. Mesuré
à 1,12 itération moyenne et 8/8 optima exacts.

### La table des 46 dépôts

Légende : **id.** = identité documentée dans le README ; **oracle** = le dépôt
atteste une comparaison à la force brute ; **outil** = pas un lifting mais un
noyau, un port ou une vérification.

| # | dépôt | domaine | clé `K_t` / requête `Q` | résultat mesuré |
|---:|---|---|---|---|
| 1 | xpv4-avx512 | noyaux SIMD | `Σ_d q_i16[d]·B*[d]` en `vpdpwssd` (16×16→int32) | bit-identique à AVX2, 32 voies au lieu de 16 ; oracle scalaire |
| 2 | xpv4-coulomb | électrostatique 1M | potentiel 1/r adouci = 14 gaussiennes + BVH multipôle Morton-3D | **0,1× (plus lent)**, err. relative 7,25e-6 → résultat négatif contrôlé |
| 3 | xpv4-crispr | génomique | one-hot 16-mer : `⟨Q,K⟩ = 16 − mismatches` | **54,8×**, 0,79 % de chunks, recall bit-exact |
| 4 | xpv4-crispr-d128 | génomique | one-hot 32-mer en 128D : positions identiques (Hamming) | oracle FP32 |
| 5 | xpv4-cuda-d128 | GPU | port CUDA du D=128, `atomicMax` empaqueté `(phi(s)<<32)\|tok` | **COMPILE-UNVERIFIED** : jamais compilé ni exécuté |
| 6 | xpv4-d128 | attention GQA | `⟨q,k⟩/√D` puis softmax ; page/chunk | 12,9×/23,7×/15,2× (batch 1/8/16), hits 16/16, min cos 0,9994 |
| 7 | xpv4-exact-vec-d128 | recherche vectorielle | `⟨Q,K_t⟩`, Top-K exact | même ensemble que la brute, 64/65 536 chunks |
| 8 | xpv4-exact-vecdb | recherche vectorielle | idem | **Top-1 107,9×, Top-10 85,5×, Top-50 18,4×**, recall 100 % |
| 9 | xpv4-fgt-63d | KDE gaussienne 63D | `K=[x,−½‖x‖²]`, `Q=[β√D·q, β√D]` | **9,1×** en 2 cœurs, logKDE exact après rerank ; int8 seul faux |
| 10 | xpv4-fgt-d128 | KDE 127D | `K=[x,−½‖x‖²]`, `Q=[q,1]` | oracle FP32 |
| 11 | xpv4-grain-audio | audio granulaire | index exact de grains vs moyenne de page 16:1 | cos **0,7257 vs 0,0842**, attaque **20,8 % vs 2,3 %**, 394× temps réel |
| 12 | xpv4-grain-audio-d128 | audio | kNN de grains 128D | 1,8 ms vs 51,9 ms brute, 0,391 % de chunks |
| 13 | xpv4-hopfield-d128 | thermodynamique | `s_t=⟨q,x_t⟩/√D`, `lnZ`, `F`, `⟨E⟩`, `S`, moyenne postérieure | oracle FP32 |
| 14 | xpv4-hopfield-thermo | thermodynamique | idem + dynamique de Hopfield | **3,5×/15,3×** ; bug `expf(m−s)` corrigé (S > ln N impossible) |
| 15 | xpv4-ising-20q | spin glass | `K_σ=[σ_i, σ_uσ_v] ∈ {−1,+1}⁶⁴`, `E(σ) = −⟨Q,K_σ⟩` | **1 188,6×**, 8/8 fondamentaux exacts, 0,11 % de chunks |
| 16 | xpv4-kv-router | KV cache CPU→GPU | route les chunks chauds + résumé 268 o | payload ÷**3 816**, cos 0,9999 (aiguille) |
| 17 | xpv4-kvrouter-d128 | KV cache | Top-K pages par borne exacte | Top-8 identique, **67/4096 pages (1,64 %)** |
| 18 | xpv4-lattice-d128 | CVP | `K=[v,‖v‖²]`, `Q=[2q,−1]` : `‖q‖²−‖q−v‖²` | oracle FP32 |
| 19 | xpv4-lattice-sieve | nearest pair 64D | `⟨q,v⟩` avec seuil `min_dot`, tri XENO-SORT | **4,4×/7,8×**, 8/8 recall |
| 20 | xpv4-lattice-sieve-d128 | nearest pair 128D | idem | oracle FP32 |
| 21 | xpv4-moe-d128 | routage MoE | top-M tokens par expert, `⟨token, expert⟩` | oracle par expert |
| 22 | xpv4-omp | poursuite sparse | `argmax_t \|⟨r,Φ_t⟩\| = max(⟨r,Φ⟩,⟨−r,Φ⟩)`, Gabor 1M atomes | argmax vs OMP force brute |
| 23 | xpv4-omp-d128 | poursuite sparse | 8 pas OMP, `argmax_t \|⟨r,Φ_t⟩\|` | oracle FP32 |
| 24 | xpv4-plato-d128 | transfert latent | `⟨q_B, sRk_A⟩ = ⟨sRᵀq_B, k_A⟩` (invariance orthogonale) | index donneur **inchangé** |
| 25 | xpv4-plato-telepathy | transfert latent | Procrustes polaire (Higham), `s = tr(RᵀM)/‖A‖²_F` | zéro rebuild KV |
| 26 | xpv4-policy-brain | contrôle sans poids | état `(x,vx,y,vy,regime)` → clé 64D, action scalaire | moyenne d'action `softmax(β)` |
| 27 | xpv4-policy-d128 | contrôle | `⟨q,K_t⟩`, action moyenne ; chemins FP32 et int8 | oracle FP32 ; sépare élagage et quantification |
| 28 | xpv4-quantum-d128 | simulateur quantique | `z_i=(−1)^{k_i}`, hamiltonien diagonal, `Q_i=−h_i` → `−E_k` | état fondamental + Gibbs exacts |
| 29 | xpv4-qubo-verify | vérification | scan exhaustif 2²⁰ intérieur par état extérieur ; certificat | 24Q/30Q/32Q **MATCH** ; 36Q/40Q **PROVEN OPTIMAL** |
| 30 | xpv4-reasoner-6hop | raisonnement associatif | Top-K exact, moyenne softmax des valeurs, 6 sauts | **6/6 arêtes**, cos 0,99998 |
| 31 | xpv4-reasoner-d128 | idem 128D | idem | 6/6 arêtes, Top-K identique à la brute |
| 32 | xpv4-rocs | chimie / ratio | `K=[x,−‖x‖²]`, `Q(τ)=[(1+τ)q,τ]`, Dinkelbach | **191,4×**, 0,0244 % de chunks, 8/8 |
| 33 | xpv4-rocs-d128 | chimie 128D | idem | Dinkelbach + oracle |
| 34 | xpv4-shannon-d128 | soft-MAP | `K_t=c_t ∈ {−1,+1}¹²⁸`, `score=⟨y,c_t⟩` | oracle FP32 |
| 35 | xpv4-shannon-map | décodage ML | `K=c ∈ {−1,+1}⁶⁴`, `q_l1_err` corrige la quantification | **99,1×/90,7×**, BER 1,000 %/0,350 %, 100/100 exactes |
| 36 | xpv4-sharpe | finance / ratio | `K=[w,−σ]`, `Q(λ)=[μ,λ]`, Dinkelbach | **45,1×**, 8,29 % de chunks, 8/8 |
| 37 | xpv4-sharpe-d128 | finance 128D | idem | Dinkelbach + oracle |
| 38 | xpv4-sonar-3d | localisation 3D | multi-hot 64D : 28 paires TDOA × 2 + 8 portées | pic exact, **0,00 m**, 9,5×/185,7× |
| 39 | xpv4-sonar-d128 | SRP-PHAT 128D | multi-hot, 120 dims actives + 8 zéros | oracle FP32 |
| 40 | xpv4-splat-ray | ray tracing | Veronese-Plücker 10D : `β‖o⊥‖² − β·dist² − γ·depth` | **17,7×**, PSNR 45,81 dB, 9,82 % de chunks |
| 41 | xpv4-splatray-d128 | idem 128D | 10 dims actives noyées dans 128 | oracle FP32 |
| 42 | xpv4-symreg | découverte symbolique | lois sur 64 points, centrées, normées à 8 ; Pearson = produit scalaire | **18,7×**, argmax exact, mais loi trouvée ≠ plantée |
| 43 | xpv4-symreg-d128 | idem 128D | 128 points de sonde, normés à √128 | oracle FP32 |
| 44 | xpv4-tristream-d128 | attention | `T0` = 32 dims de plus forte énergie `q_d²Σ_t x_td²` | 67,06 % de l'énergie, argmax T0 exact, 0,314 % de chunks |
| 45 | xpv4-xenosort | ordonnancement | SimHash 20 hyperplans + code de Gray + tri radix 10 bits | rayon **2,243 → 0,501**, 4,5× à signal moyen, **0,8× à fort signal** |
| 46 | xpv4-xenosort-d128 | ordonnancement | même tri, borne à D=128 | argmax exact, 0 borne violée, **aucun gain d'élagage** |

Notes de lecture de la table :

- Les lignes sans chiffre sont des variantes `-d128` dont le README fournit la
  formulation et l'oracle mais pas de tableau ; je ne leur invente pas de nombre.
- Les lignes 3, 15, 32, 35, 36, 38, 40 sont les cas où l'exactitude est vérifiée
  contre la force brute à grande échelle, pas seulement sur quelques requêtes.
- `D = 64` dans les dépôts d'origine, `D = 128` dans les `-d128` : c'est le même
  algorithme, pas un autre modèle.

---

## 4. Contre-exemples et modes d'échec

Un résultat négatif mesuré vaut mieux qu'un succès non reproduit. Voici ceux que
les dépôts documentent, classés par nature.

### 4.1 La géométrie de la borne

1. **La boule seule est isotrope.** En batch multi-agent, l'aiguille orthogonale
   d'un agent gonfle le rayon de sa page et sature le Top-8 de tous les autres :
   `327 683` chunks ouverts, `20,51 ms` pour `Ball-First Ultra`. L'intersection
   avec la boîte redescend à `8` chunks (`0,316 ms`).
2. **La boîte seule** souffre de l'effet coin à D=64 sur signaux modérés ; à
   strength 6, l'intersection réduit `1 890 → 670` chunks (2,82× plus serré).
3. **La borne n'est pas l'intersection.** Prop. 5 : `min(h_A,h_B)` peut dépasser
   strictement `h_{A∩B}` (1,2071 vs 1,0607). Ne pas lire `UB` comme une
   description de `boîte ∩ boule`.
4. **Trier ne sert à rien quand un seul chunk suffit.** XENO-SORT à fort signal :
   `0,8×` (plus lent), car l'index non trié n'ouvrait déjà qu'un chunk ; au
   signal moyen, `65 536 → 3 891` chunks et `4,5×`.
5. **La malédiction de l'enveloppe.** Sur un attracteur chaotique continu 63D
   (Lorenz-96), même après centrage et rééquilibrage, le rayon interne reste
   tel que 94,4–99,8 % des chunks s'ouvrent à β = 0,85 : le `4,94×` annoncé est
   surtout la vectorisation AVX2 sur 8 cœurs, reproduit à `1,16×` sur 2 cœurs.
6. **La borne dépend de la requête.** Toutes les bornes utilisent les max/min
   par dimension : elles supposent que `Q` est connu à l'indexation ou que les
   enveloppes sont requête-indépendantes. C'est le cas ici, mais un lifting
   dont la requête changerait la métrique exigerait de reconstruire les boîtes.

### 4.2 Performance

7. **Coulomb** : la somme de 14 gaussiennes est précise (7,25e-6) mais `0,1×`
   plus lente qu'un `sqrt` direct en 3D ; presque tous les chunks sont ouverts.
8. **ZeroCopy-MoE** : le routage Top-2 est exact, mais `0,73×` sur 2 cœurs ; les
   `2,2–3,6×` viennent du run 8 cœurs et d'une configuration différente
   (64 Mio de poids ici, 256 Mio dans le rapport).
9. **Self-speculative** : `0,48–0,49×` sur CPU, parce que le vérifieur coûte un
   forward exact complet ; l'acceptation élevée ne compense pas ce coût.
10. **XENO-CC** : `75,14 %` de taille reproduit exactement, mais `1,63×` vs
    `gcc -O3` et `0,33×` du AVX2 manuel en 2 cœurs : la bande passante
    économisée ne paie pas le décodage `vpshufb`.
11. **Pushdown XenoDB** : `0,12×` à `8,3×` selon le cache et le workload. Le
    profilage montre que le coût est le défaut de page `mmap`
    (250–390 ms pour toucher 22 Mio sous WSL), pas le décodage des tuiles : une
    requête qui ne lit que 205 tuiles coûte quand même des dizaines de ms.

### 4.3 Arithmétique

12. **Int8 sans rerank n'est pas exact** (Rem. 8) : `logKDE` 0,6185 vs 0,5756.
13. **La quantification de requête a un prix** (Rem. 7) : sans `q_l1_err`, la
    borne entière peut être franchie par le vrai max ; avec, le décodeur ne
    manque pas l'optimum.
14. **Les bornes flottantes peuvent être franchies par arrondi** : les marges
    `DP/DC` absorbent ce résidu, au prix de l'exactitude stricte du Top-K.

### 4.4 Estimateur et découverte

15. **Symreg** : l'index est exact (même argmax que la brute), mais avec 25 % de
    bruit une Lorentzienne (`R = 0,964`) corrèle mieux que la loi plantée
    (oscillateur amorti, `R = 0,96365`, rang 13 sur 1 048 576). L'exactitude de
    la recherche n'implique pas l'identification du modèle : c'est une
    propriété de l'estimateur et du bruit.
16. **KV Hölder** : la borne est exacte (0 faux négatif), mais le gain réel
    dépend de la distribution des exposants : 508/512 pages ici, pas une
    garantie universelle.

### 4.5 Implémentation

17. **Le port CUDA D=128** n'a jamais été compilé (pas de GPU, pas de `nvcc`)
    et sa correction est déclarée non prouvée par son propre README.
18. **Les speedups ne sont pas comparables entre machines** : 8 cœurs gVisor
    contre 2 cœurs WSL. Les dépôts eux-mêmes séparent les colonnes
    déterministes des chronos.

---

## 5. Ce qui est prouvé, mesuré, ouvert

**Prouvé (dans ce papier).** Les Lemmes 2 et 3, le Théorème 4, la Prop. 5 avec
son contre-exemple, le Cor. 6, et les Lemmes 10–11 (Dinkelbach et level-set).
Les bornes sont exactes au sens où aucune clé du bloc ne peut les dépasser.

**Prouvé (dans les dépôts, par oracle).** L'égalité du Top-K avec la force brute
sur les cas listés (8/8, 16/16, 100/100, 200/200 trames), le certificat
d'optimalité QUBO jusqu'à 40 qubits, et `0 violation de borne` sur les
configurations testées.

**Mesuré (machine-dépendant).** Tous les speedups, ratios de chunks, et gains
de payload. Fiables : les ratios et comptages. Fragiles : les temps.

**Ouvert.**

1. **Taux d'élagage.** Prouver qu'un élagage sous-linéaire a lieu pour des
   données aléatoires à clustering donné, et caractériser quand
   `min(h_boîte,h_boule)` est proche de `h_B`. C'est un problème de géométrie
   convexe et de valeurs extrêmes, non résolu ici.
2. **Noyaux généraux.** Tout noyau défini positif s'écrit
   `K(q,x) = ⟨Φ(q),Φ(x)⟩` : le Théorème 4 s'applique alors formellement, mais
   les boîtes dépendent de `Φ(t)` sur N points, et l'on ne sait pas les budgeter
   sans matérialiser la feature map. Un résultat de complexité manque.
3. **Dinkelbach composé.** Optimiser un ratio de deux noyaux levés (sélectivité ×
   Gaussienne, par exemple) sans ré-indexation : le level-set reste un
   demi-espace seulement si le dénominateur est linéaire.
4. **Exactitude arithmétique.** Donner une analyse d'erreur formelle de la borne
   entière avec arrondi extérieur, et étendre l'accumulateur BF16 exact
   (`xeno-exact-numerics`) aux fenêtres FP32.

---

## 6. Références

Les sources sont les 46 dépôts `xpv4-*` et les monographies
`xeno-repos/xeno-photon/CODEX-V5.md`, `CODEX-V6.0.md`, `CODEX-V7.0.md`,
`CODEX-V8.0.md`, `CODEX-V9.0.md`, avec les audits `AUDIT-CODEX-V6.0.md`,
`V7.0`, `V8.0`, `V9.0`, `AUDIT-XENO-PHOTON-V3.md`, `V4.md`,
`AUDIT-XENOPLATO-NOTEBOOK.md`. Les noms de dépôts de la table sont ceux de
`C:\Users\Yuri\Documents\xeno-repos`.

---

*Ce papier est une synthèse d'agent : il ne prétend pas à l'originalité des
résultats mesurés, seulement à leur mise en forme commune et à la séparation
explicite entre le prouvé, le mesuré et l'ouvert.*
