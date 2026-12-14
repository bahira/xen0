# Rapport — `C:\Users\Yuri\Documents\xeno-repos`

> Méthode : j'ai lu les README de tous les dépôts (69 dossiers), les monographies
> `CODEX-V6.0.md` / `CODEX-V9.0.md` et l'audit `AUDIT-CODEX-V9.0.md`.
> **Rien n'a été recompilé ni ré-exécuté ici.** Les chiffres cités sont ceux
> documentés dans les dépôts ; les sections « Honest limits » sont reprises
> telles quelles quand elles contredisent une annonce.

---

## 1. Panorama

Deux familles, un même socle :

| Famille | Nb | Nature |
|---|---:|---|
| `xeno-*` | 20 | Systèmes d'ingénierie : codec, OS-fs, kernel bare-metal, DB, KV, MoE, GPU, DNA, quantum, vidéo, prototypes, papers, PHOTON |
| `xpv4-*` | 46 | Expériences mathématiques : un domaine par dépôt, chacun réduit à une recherche vectorielle exacte |
| `xenocc`, `xenocodec` | 2 | Compilateur « tensor-in-FMA » et bindings Python PyPI |

Chaque `xpv4-*` existe souvent en **paire** : version de base (D=64, cas d'usage
complet) et version `-d128` (même expérience re-jouée à D=128, la dimension de
tête standard des LLM, avec oracle force brute). C'est une campagne
d'ablation systématique, pas 46 projets indépendants.

Taille réelle : presque tout est du texte et du code C. Seuls vrais
« payloads » : `xeno-db/suite/sensors.xenodb` (22,2 Mo), `xeno-video/data/screen.xv`
(7,3 Mo) et les binaires de `xeno-photon/code/` (`libxpv4.dll`, `xp_v4_portable.exe`…).

---

## 2. Le motif caché principal : une algèbre universelle de recherche exacte

Toute la collection converge vers **deux opérateurs** sur N = 2^20 vecteurs
`K_t ∈ R^D` (CODEX v6.0, Parte I) :

```
Opérateur 1 (argmax / branch-and-bound) : t* = argmax_t <Q, K_t>
Opérateur 2 (partition de Gibbs)         : ln Z(β,Q) = ln Σ_t exp(β <Q,K_t> / √D)
```

et **une borne double** réutilisée dans une vingtaine de dépôts :

```
UB(B) = min( UB_box(B), UB_ball(B) )

UB_box (Hölder, directionnelle)  = Σ_d max(Q_d·L_B[d], Q_d·U_B[d])
UB_ball (Cauchy-Schwarz, centrée) = <Q, μ_B> + ||Q||·R_B,  R_B = max_t ||K_t − μ_B||
```

Lecture géométrique (c'est le vrai joyau, et il est rarement dit explicitement) :
`UB_box` et `UB_ball` sont des **fonctions d'appui** (`h_C(Q) = sup_{x∈C} <Q,x>`)
de deux convexes englobants, la boîte et la boule centrée. Le `min` est la
fonction d'appui de leur intersection. L'algorithme est donc un encadrement
convexe :

- **dedans** : `conv{K_t : t ∈ B}` (jamais un point raté) ;
- **dehors** : `boîte ∩ boule` (jamais une borne fausse) ;
- on coupe dès que `UB(B) < m_best − marge`.

Le dépôt `xpv4-exact-vecdb` démontre le résultat directement : Top-1, Top-10,
Top-50, **recall 100 %** contre la force brute, 1 à 2 352 chunks scannés sur
65 536, index 3,3× plus petit que les vecteurs FP32. Ce n'est pas une heuristique
de type HNSW : c'est exact par construction, et le programme sort en erreur si
l'argmax diffère de l'oracle.

Pourquoi le `min` et pas une seule borne (Théorème 3) : la boule seule est
isotrope et explose en batch multi-agent (`327 683` chunks ouverts), la boîte
seule souffre de l'« effet coin » en D=64 ; l'intersection réduit `1 890 → 670`
chunks à strength 6.

---

## 3. Les relèvements (« liftings ») : un catalogue de joyaux

L'idée récurrente : transformer un problème **non linéaire** en un produit
scalaire **exact**, en ajoutant une coordonnée quadratique ou une norme.

| Domaine | Clé `K_t` | Requête `Q` | Identité |
|---|---|---|---|
| Gaussienne / KDE (FGT) | `[x, −½‖x‖²]` | `[βq, β]` | `= −½β‖q−x‖² + ½β‖q‖²` |
| CVP réseau | `[v, ‖v‖²]` | `[2q, −1]` | `= ‖q‖² − ‖q−v‖²` |
| Ray-tracing de splats | Veronese-Plücker 10D | ray `(o,d)` | `= β‖o⊥‖² − β·dist²(p,ray) − γ·depth` |
| QUBO / spin glass | `[σ_i, σ_uσ_v]` ∈ {−1,+1}⁶⁴ | `[h, J]` | `E(σ) = −<Q,K_σ>` |
| CRISPR off-target | one-hot 16-mers | one-hot guide | `= 16 − mismatches` (exact) |
| ROCS / Tanimoto | `[x, −‖x‖²]` | `[(1+τ)q, τ]` | `> τ‖q‖² ⟺ ROCS > τ` |
| Sharpe | `[w, −σ]` | `[μ, λ]` | `> r_f ⟺ Sharpe > λ` |
| Shannon soft-MAP | mots de code ±1 | LLR | `score = <y,K_t>` |
| Hopfield / thermo | patterns | `q/√D` | `s_t = <q,x_t>/√D` |
| Qubits (hypercube) | `z_i = ±1` | `Q_i = −h_i` | `= −E_k` (état fondamental) |
| Sonar SRP-PHAT | multi-hot (1 bin/paire) | poids GCC-PHAT | `= Σ_k Q[k, bin_k(p)]` |
| TriStream | 32 dims à plus forte énergie | `q` | 67 % de l'énergie du score |

Deux motifs de composition reviennent :

1. **Dinkelbach** (ROCS, Sharpe, sélectivité thérapeutique) : un ratio se
   maximise en résolvant une suite de problèmes linéaires exacts
   `λ ← ratio(argmax <Q(λ),K>)`. Convergence globale au meilleur ratio, souvent
   en 1 à 3 itérations mesurées.
2. **Le level-set d'un ratio est un demi-espace** :
   `⟨Q_on,K⟩ / (⟨Q_off,K⟩ + c₀) > λ ⟺ ⟨Q_on − λQ_off, K⟩ > λ c₀`.
   Conséquence : on optimise une sélectivité médicamenteuse dynamique sur une
   base **gelée**, sans ajouter de dimension ni ré-indexer. C'est l'identité
   la plus réutilisable du lot.

---

## 4. Autres joyaux, hors recherche vectorielle

### 4.1 BF16 exact et associatif (`xeno-exact-numerics`)

`BF16 = (−1)^S · (128+M)/128 · 2^(E−127)` : la mantisse est un entier exact de
9 bits. En groupant par exposant, un produit scalaire devient une somme de
termes `int64` **exacts** :

- addition **associative** : `1T == 8T`, `memcmp == 0`, résultat fonction des
  entrées seules (pas de l'ordre de réduction) ;
- pas d'annulation catastrophique : `+1e18 + π − 1e18 = π` exactement (FP32 :
  `−4.08e13` ; FP64 : `0.000`) ;
- **matmul à double aveugle** : le serveur calcule sur des poids/activations
  qu'il ne voit pas, rend 49 `int64` (392 o), erreur `0.00e+00` ;
- **inférence vérifiable** : preuve de Freivalds dans `GF(2^61−1)`, un tricheur
  à 1 bit attrapé avec probabilité `1 − 2^−61`.

C'est, à mon avis, l'idée la plus transférable du dossier : un accumulateur
flottant exact (« superaccumulator ») qui rend le calcul reproductible et
vérifiable, et qui se prête directement à `vpmaddwd`.

### 4.2 #P-complet exact sur 30 spins (`XENO-SHARP-P-30Q`)

Au-delà de `E_min`, calcul de `ln Z(β)`, aimantations exactes `<σ_i>_β` à
1,78e-15, et **dégénérescence** `Ω_GS = e^S` détectée parmi 1,074 milliard
d'états (48 états ouverts, 0,0000045 %). L'astuce : la fenêtre
`[E_min, E_min + 28/β]` est sûre car l'extérieur contribue `< e^−28 ≈ 6,9e−13`.
L'audit indépendant (`x_sharp_p.c` réécrit depuis la spec) retrouve
`Ω_eff = 6.00032`, `S = 1.791813 ≈ ln 6`, `|F − F_full| ≤ 1e-13`.

### 4.3 Thermodynamique exacte et le bug « impossible »

`xpv4-hopfield-thermo` documente une perte d'entropie : `S = 39.3` nat > `ln N`,
**impossible**. Cause : `expf(m − s)` au lieu de `expf(s − m)` dans un fallback où
`s ≤ m`, donc un poids ≥ 1 (jusqu'à e²⁰). Leçon générale : `S > ln N` est un
invariant de contrôle gratuit pour tout oracle de partition fonctionnant par
grossissement.

### 4.4 Cryptographie et Shannon

- `xpv4-shannon-map` : décodage ML exact d'un code (64,20) sur 2^20 mots de
  code, BER MAP 1,000 % contre 15,850 % en décision dure à 0 dB, 100/100 trames
  identiques à la force brute, 99,1×.
- `XENO-HOLOGRAPHIC-CRYPT` : code cubique/Bent, brouillage 17,2 % juste sous le
  mur de Shannon (18,3 % pour R = 20/64) ; 6/8 clés, LLR exacts. Le document
  explique même un échec à 28,1 % par la capacité du canal BSC
  (`64·(1−H₂(0,281)) = 9,15 bits < 20`), pas par un bug.

### 4.5 Compressibilité et physique du codec

- tANS-11 « zero-gap » 8 voies, **GPR-only** (aucun état FPU/XMM) pour `zram` :
  pas de `kernel_fpu_begin()`, pas de désactivation de préemption (`xeno-zcomp`).
- Subbotin range coder + bijection φ (ordre monotone IEEE-754 :
  `φ(f) = sign ? ~u : u | 2^31`) pour un `atomicMax` unique `(phi(s) << 32) | tok`.
- Codage ADN : octet → 6 trits base 3 (`3^6 = 729 ≥ 256`), rotation différentielle
  mod 4 ⇒ **aucun homopolymère** par construction, guérison AR(4) sans FEC.
- Pruning KV par Hölder avec exposant non biaisé max par coordonnée : borne
  exacte, **zéro faux négatif** (508/512 pages, 73,39 %).

---

## 5. Motifs de méthode (le plus « caché » de tous)

1. **Chaque expérience a un oracle force brute**, un compteur de violations de
   borne (`bounds 0 viol`) et un `exit ≠ 0` en cas de désaccord. L'exactitude
   n'est pas déclarée, elle est falsifiable.
2. **Colonnes déterministes vs chronos.** Les docs séparent explicitement les
   grandeurs invariantes (argmax, cos, comptages, `memcmp`) des vitesse, qui ne
   sont pas comparables entre machines. La machine de re-vérification est
   toujours la même : i7-7660U, 2 cœurs, WSL/gcc 13.3, contre l'auteur en
   gVisor 8 cœurs.
3. **Les résultats négatifs sont conservés** : Coulomb 0,1× (SOG plus lent que
   `sqrt`), MoE 0,73× (le gain ne reproduit pas), self-spec 0,48×, XENO-SORT à
   fort signal 0,8×, XENO-CC 0,33× du AVX2 manuel, pushdown DB non reproductible
   (0,12×–8,3× selon cache/worload). Et `xpv4-symreg` va jusqu'à dire que la loi
   « découverte » (Lorentzienne, R=0,964) colle mieux que la loi plantée
   (oscillateur amorti, R=0,96365, rang 13) : c'est une propriété de
   l'estimateur, pas de l'index.
4. **7 fichiers d'audit** dans `xeno-photon` (AUDIT-CODEX-V6.0 → V9.0,
   AUDIT-XENO-PHOTON-V3/V4, AUDIT-XENOPLATO-NOTEBOOK) : chacun liste ✅ vérifié /
   ⚠️ partiel / ❌ non reproduit / 📐 spec. C'est un « ledger d'honnêteté »
   systématique.
5. Les monographies `CODEX-*.md` sont du markdown échappé (`\#`, `\*\*`), donc
   des archives générées puis scellées, pas des documents édités à la main.

---

## 6. Ce qu'il y a à en retenir en priorité

| Priorité | Dépôt / fichier | Pourquoi |
|---:|---|---|
| 1 | `xeno-exact-numerics` | BF16 exact/associatif + Freivalds : directement réutilisable |
| 2 | `xpv4-exact-vecdb` | La démonstration propre de la borne double exacte |
| 3 | `xeno-photon/CODEX-V6.0.md` + `AUDIT-CODEX-V9.0.md` | L'algèbre universelle et ce qui est réellement vérifié |
| 4 | `xpv4-twin` (dans v9) / `xpv4-rocs`, `xpv4-sharpe` | Dinkelbach + level-set de ratio |
| 5 | `xeno-papers/XENO_PAPER_CODEX_v2.md` | La monographie consolidée du codec |
| 6 | `xpv4-ising-20q`, `xpv4-qubo-verify` | Exactitude certifiée 2^20 → 2^40 |

---

## 7. Pistes « nouveaux joyaux » (ce qui n'existe pas encore)

1. **Formaliser l'algèbre** : prouver que pour tout noyau défini positif
   `K(q,x) = <Φ(q),Φ(x)>`, le même branch-and-bound reste exact. Gaussienne,
   Veronese, Tanimoto, Sharpe en sont déjà des instances ; le théorème général
   manque.
2. **Taux de convergence de `min(box, ball)`** : quand la double borne at-elle
   un élagage sous-linéaire ? C'est un résultat de géométrie convexe / théorie
   des valeurs extrêmes qui mériterait une preuve.
3. **Dinkelbach composé aux noyaux** : optimiser un ratio de deux kernels
   (sélectivité × Gaussienne, par exemple) sans ré-indexation.
4. **Accumulateurs exacts au-delà de BF16** (FP16, FP32 par fenêtres) et
   analyse d'erreur formelle ; Freivalds comme primitive d'inférence vérifiable.
5. **Le mur de Shannon empirique** : tester à 17,5 / 18,0 / 18,2 % pour cerner
   la transition plutôt qu'un seul point.
6. **Koopman sur Lorenz-96** : le seul résultat franchement faible (94–99 % de
   chunks ouverts à β ≈ 0,85, gain 4,94× non reproduit, 1,16× en 2 cœurs). Bon
   candidat à une vraie question de recherche : quel préconditionnement fait
   contracter l'enveloppe sur un attracteur chaotique ?
7. **Invariants comme tests** : `S ≤ ln N`, `memcmp`, `bounds 0 viol` sont des
   assertions génériques qui pourraient être généralisées à tout oracle
   approximatif.

---

## 8. Limites de ce rapport

- Aucune exécution : les chiffres sont ceux des README et des monographies, pas
  des mesures refaites ici.
- Je n'ai pas lu le code source C ligne à ligne ni les 22 Mo de `sensors.xenodb` ;
  les affirmations de performance ne sont donc pas vérifiées indépendamment.
- Les « speedups » cités sont multi-cœurs et dépendants de la machine ; seules
  les colonnes déterministes (argmax, recall, `memcmp`, comptages de chunks)
  sont fiables.
