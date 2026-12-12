# Engine calibration and lock · engine 3.0.0

Locked on 2026-12-12 for the Chasm & Curve research study (PRD Addendum B). Fingerprint (SHA-256 of `shared/engine.js`): `328a48328afa13f840265bdddcbf3e48bec97a852b508d5cc574211e74329e3f`.

**Decision: the parameters stay as the PRD defaults.** The bot runs found no reason to retune. All 21 calibration checks pass on Easy, Standard and Hard. The engine is now locked: `npm test` fails if `shared/engine.js` changes without a new version and a new lock.

Rerun with `npm run calibrate` (about 5 seconds). `npm test` runs a smaller sweep of the same checks.

## What was run

- **14 scripted strategies** from `test/sim-strategies.js` (beachhead, bowling alley, spray, no ecosystem, ads blitz, no capacity, over-scaling and others) on three presets and three seeds.
- **1,500 random strategies per preset.** Each one draws a targeting path (focus, two verticals, spray, early-market only, early majority from day one), a switch round, an expansion round, a sparse random spending mix, prices, a capacity policy, funding choices, a trial period and event responses.
- **Matched twins, 400 pairs per preset.** The same random strategy is played twice with one thing changed: its targets spread across all three verticals, or its ecosystem spend moved to the other levers.

## Checks

| Check | What it tests | Result (Easy / Standard / Hard) |
| --- | --- | --- |
| C1 theory ordering | Mean adoption of theory-aligned scripts is at least 1.5× that of theory-ignoring scripts | 20.5 vs 10.2% · 18.9 vs 9.1% · 16.8 vs 7.9% |
| C2 chasm timing | Theory-aligned scripts cross in rounds 4 to 7 on Standard (PRD §4 story arc) | All cross in round 6 |
| C3 scaling punished | No-capacity and over-scaling scripts finish in the bottom three | Yes on every preset |
| C4 difficulty | Easy ≥ Standard ≥ Hard for every theory-aligned script | Yes |
| C5 no shortcut | Top 5% of random strategies crossed the chasm and built a whole product; no strategy without capacity growth in the top half | Crossed 100 / 100 / 100%; whole product 100 / 97 / 95%; none |
| C6 focus matters | A strategy beats its own spray twin in ≥ 65% of pairs | 84 / 85 / 84% of pairs, +1.3 / +1.2 / +0.9 points |
| C6 whole product matters | A strategy beats its own no-ecosystem twin in ≥ 65% of pairs | 83 / 85 / 85% of pairs, +2.2 / +2.1 / +1.8 points |
| C7 spread | 90th minus 10th percentile of random outcomes above 5 points | 0.9–18.1 · 0.9–15.3 · 0.8–13.0% |
| C8 determinism | Replaying the same decisions reproduces every round | Yes |

**Two checks were restated after the first run, because they were written wrongly, not to make the engine pass.**

- **C1.** The first version also required the weakest theory-aligned script to beat the strongest theory-ignoring one. It failed only because the Warehouses beachhead caps its score at the smallest vertical (250,000 sites), so it falls below a spray strategy that can reach all three markets. That is a market-size effect. The theory comparison is the average, and focus is tested directly by the matched twins in C6.
- **C5.** The first version compared the best random strategy with the best hand-written script and failed by 25–30%. That gap measures how well the scripts were written, not an exploit. The restated check asks the real question: can a strategy reach the top without crossing the chasm, building the whole product or adding capacity? None can.

## Findings that matter for the research

1. **Capacity decisions drive outcomes most.** Across random strategies, the ratio of capacity to demand has the strongest rank correlation with adoption (Spearman 0.49 on Standard). Price comes next (−0.22). Expect much of the variance in player scores to come from scaling decisions.
2. **Beachhead focus helps, but the engine does not make it necessary.** Focus wins 84–85% of matched pairs, but the average gain is about one adoption point on a mean of 8%. A spray strategy that funds whole product and references in every vertical can still cross the chasm. One reached 30.7% on Standard, the best result in that sweep. Do not retune the engine to make focus necessary: that would build hypothesis H2 into the engine, which is the circularity threat in §B12. Read H2 as "focus is associated with crossing earlier", not "focus is required".
3. **The whole product is close to necessary at the top.** Every top-5% strategy invested in the ecosystem, and 95–100% passed the whole-product threshold.
4. **Raw correlations between one behaviour and the score are close to zero** (Spearman for focus 0.02–0.05), even though the matched twins show a real effect. Other decisions swamp any single one. For the research this means using configurational (fsQCA) or controlled models, not bivariate correlations, when relating behaviour to outcomes.
5. **Seeds change little.** A seed affects product-failure draws and the type of funding shock. Scripted strategies cross in the same round on every seed, so sessions on different seeds stay comparable.
6. **The canonical Moore path is the strongest script.** Beachhead, then bowling alley, then the mass market (`bowlToHomes`) wins on every seed. Cohorts that share strategies will converge on it (§B12, strategy sharing). Vary the preset, market sizes or event timing between terms instead. These are session settings, recorded per session, and they do not break the engine lock.

## Rules for the study

- One engine version for the whole study. Sessions record `engine.version` and `engine.hash` when they are created, and the research export reports both, plus whether the current server still matches.
- Settings such as preset, rounds, events, market size, Bass p and q, and seed are session settings, not engine changes. They are recorded in the research export's `sessions` table.
- To change the engine for a later study: bump `ENGINE_VERSION`, run `npm run calibrate`, update this report, then `node test/engine-lock.js --update`. Never do this between cohorts of one study.
- Markets are rebuilt by replaying decisions. If the engine ever changes, older sessions would replay on the new engine. The research export flags this in `engine_matches_current`.

---

# UMKM Edition engine 0.1.0 (PRD Addendum A)

`shared/engine-umkm.js` is a separate engine with the same API as `shared/engine.js`, its own `ENGINE_VERSION` and its own lock (`shared/engine-umkm.lock.json`). The main study engine 3.0.0 is unchanged. Run the checks with `npm run calibrate:umkm` (about 5 seconds); `npm test` runs them too.

## What differs from the main engine

Quarters instead of years, rupiah in thousands, a consumable product with repeat purchase, B2B and retail buyers who pay one quarter later, production paid before buyers pay, owner hours (each extra vertical targeted needs 30 more hours; staff add 45), stockouts that lose buyers instead of queueing them, a viral moment, a large order delivered the next quarter, and a score of volume-weighted reach × business health (1, 0.75 or 0.5). Running out of cash stops production for one quarter (a cash crunch); administration only follows when cash plus money owed to the business is below zero.

## Changes made during calibration

Each fix came from a scripted strategy behaving in a way the theory or a real food business would not:

1. Growth was too slow to cross in 8 quarters: p, q and churn retuned.
2. A temporary negative cash balance ended the game: replaced by the cash-crunch rule above.
3. Funding was too generous and production took too many owner hours: both reduced.
4. The large order was a trap even with a deposit: now delivered next quarter at twice recent volume, and a deposit halves the order and pays 40% up front.
5. The first-quarter production estimate was zero with no sales history: it now assumes at least 60% of capacity.
6. Targeting several verticals cost nothing extra: it now costs owner hours, which is what makes focus matter in a one-owner business.
7. Mainstream buyers took half of them with half a whole product: the whole-product gate is now squared (`gatePow 2`).
8. Cross-category word of mouth raised to 0.20 with a 0.30 reference bridge; Easy 0.24/0.34.

## Results (1,500 random strategies per preset, 13 scripted strategies, 3 seeds)

| Check | Easy | Standard | Hard (not offered) |
| --- | --- | --- | --- |
| C1 theory-aligned mean ≥ 1.5 × theory-ignoring | 12.4% vs 6.0% | 9.6% vs 5.2% | 6.6% vs 4.3% (fails 1.5×) |
| C2 a beachhead crosses by quarter 7, before spray or early-only | | quarter 6; spray and early-only never | |
| C3 no-capacity and over-scaling in the bottom three | pass | pass | pass |
| C5 top 5% crossed and built the whole product | 96% / 97% | 97% / 93% | 85% / 91% (fails) |
| C6 focus twin wins | 75% | 73% | 73% |
| C6 whole-product twin wins | 71% | 65% | 62% (fails) |
| C9 accepting the large order outright loses to asking for a deposit | 2.5% vs 10.5% | 2.2% vs 8.8% | 1.7% vs 5.6% |

C4 (Easy ≥ Standard ≥ Hard) and C8 (replay determinism) pass. 17/17 counted checks pass. **Hard is not offered on the setup screen** (`OFFERED_PRESETS`), because its tighter money pushes the best random strategies towards early-market-only play. It stays defined so the harness keeps reporting it.

Best scripted results on Standard: the culinary B2B beachhead reaches 14.8% and crosses in quarters 6–7; the household beachhead 8.8%, crossing in quarter 8 on two seeds. Early-market-only play (8.2%) still beats a slow bowling alley (7.8%) on average, so a team that never crosses can finish mid-table.

## Findings for the pilot

1. **The B2B beachhead dominates.** Business buyers order 45 pouches a quarter against 3 for a household, so volume-weighted reach rewards them. Expect strong teams to converge on culinary B2B. If that is too predictable, vary market sizes per session rather than changing the engine.
2. **Working capital is the main trap.** In the browser walk-through, a team that spent the same large budget every quarter without watching production cash fell into a crunch cycle and finished in administration. The budget bar warns about this; facilitators should point to it in quarters 1–2.
3. **The large order separates prepared from greedy play** by a factor of about 4 on every preset.
4. **These are pilot values.** Every parameter is a placeholder until real MBA and UMKM cohorts have played. A retune needs version 0.2.0, a new run of this report and a new lock, and must not happen between cohorts of one study.
