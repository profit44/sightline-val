# AI-Powered Workflow Story — Building Sightline with PyCharm, inspect.sh and AI assistance

_Bonus Prize: Best AI-Powered Workflow Story · Cloud9 x JetBrains: Sky's The Limit Hackathon 2026_

## Setup
- **PyCharm 2026.3** project `sightline-val` with a shared run configuration `.idea/runConfigurations/Extract_VALORANT_Aggregates.xml` ("Extract VALORANT Aggregates": `STL_DATA_DIR=$PROJECT_DIR$/../grid-data`, `--workers 6`), so every pipeline run is reproducible with one click.
- **PyCharm command-line inspections** (`bin/inspect.sh`) as a static-analysis gate on the Python pipeline. A fresh run of `inspect.sh` on `pipeline/` reports 0 findings for unused imports, unused locals/parameters, duplicate dict keys, shadowed names, inconsistent returns and PEP 8 naming.
- An **AI coding assistant** for reading GRID event schemas, proposing parser fixes, writing the Next.js UI, and generating tests. All numbers in the app come from the deterministic pipeline, not from AI generation.
- **GitHub Actions CI** (`.github/workflows/ci.yml`) runs `npm ci`, `npm test`, `npm run lint` and `npm run build` on every push to `main`.

## The three real GRID parsing problems
1. **Multi-map event ordering.** A series feed interleaves several maps. Attributing events by their position in the feed mixed map 2/3 events into the previous map. Fix: resolve the game id explicitly from the event actor/target (`game-started-round`, `series-started-game`) and from `seriesState.games`, and key every round, kill, plant and cast by game id.
2. **Round assignment for supplement-only casts.** Many supplement rows (mostly signature abilities used in the buy phase) are not in the GRID feed (`in_grid: false`) and carry no round. Fix: `locate_round()` matches the cast timestamp against each round's time interval and attributes between-round casts to the next round's buy phase. Only 286 casts remain unassigned, and they are reported in `meta.json`.
3. **Replayed series and remake fragments.** Some feeds contain replayed sessions, restarts or remakes, which inflated map counts. Fix: keep only games listed in `meta/games.csv`; 87 unofficial map fragments are excluded and counted in the data-quality block.

The loop for each bug: run the PyCharm configuration → compare counts against `val/series.csv` and `meta/games.csv` → inspect a single series with the debugger / small inspection scripts → ask the assistant to explain the event structure and propose a fix → rerun and re-verify. `inspect.sh` caught leftover unused code after refactors.

## Parallel extraction
Parsing 857 compressed series (uncompressed feeds are 50–150× larger) is CPU-bound. `concurrent.futures.ProcessPoolExecutor` with 6 workers parses all series in **242 s (~4 minutes)** and yields 2,081 maps, 42,556 rounds and 1,518,285 positioned casts.

## From aggregates to UI
The 12.7 MB `utility_heatmaps.json` would slow the first load, so `pipeline/prepare_web_data.py` splits it into 13 per-map chunks (largest: Haven, 2.5 MB / 421 KB gzip) plus a 295 KB index (36 KB gzip). The browser downloads only the active map. The test suite checks that the chunks partition the source file exactly, that cell and zone sums equal cast counts, and that no NaN appears.

## Verification loop added while polishing (26 Dec 2026)
While reviewing the anti-strat cards, the assistant cross-checked every "k/n (p%)" printed in the cards against k/n. One card (FURIA opening duels, 228/550) prints **41.4%**, while rounding 228/550 directly gives 41.5%. The cause is double rounding: the pipeline stores rates rounded to 4 decimals (`rate()` → 0.4145) and then formats that stored value to one decimal, and Python rounds the exact half 41.45 to the even digit. The counts themselves are correct, so the fix chosen was to document it rather than silently regenerate aggregates, and the new test accepts at most 0.1 percentage-point drift while still failing on any real mismatch.

The same review found that some "side weakness" cards describe a *relative* difference: e.g. G2's lower side (attack, 435/774 = 56.2%) still wins more than half its rounds, and for NRG the attack/defense gap (252/529 vs 270/497) has overlapping 95% Wilson intervals. Rather than rewrite the pipeline text, the UI and the exported brief now add explicit caveats computed from the card's own counts (`web/src/lib/rigor.ts`):
- "95% Wilson intervals of the two sides overlap, so the side gap is not statistically clear."
- "Relative difference only: the lower side still wins at least half of its rounds."
- small-sample notes (map samples under 5, other samples under 10) and a note when a head-to-head is under 3 maps.

New tests in `web/tests/judge_rigor.test.ts` verify that:
- every anti-strat card quotes counts that exist in `teams.json` / `operator_profiles.json`, and the "weakest map" really is the lowest win-rate map with 3+ plays;
- printed percentages agree with their counts (within the 0.1 pp double-rounding tolerance);
- the TypeScript Wilson interval reproduces the pipeline's stored `round_win_ci95` for every team and contains the point estimate;
- every judge preset points at a real Cloud9 / Cloud9 GC opponent, and `?preset=`, `?view=`, `?tour=` deep links round-trip and ignore unknown values.

## What AI helped with — and what we verified ourselves
AI sped up schema exploration, refactoring, UI scaffolding and test writing. Every coaching number was checked against the raw aggregates by the automated tests and by spot checks (e.g. OXY holds 97 of Cloud9's 102 Operator rounds; Cloud9 GC holders marceline 59 / yunie 19).

## Honest limits
- The AI assistant proposes; the pipeline, tests and manual spot checks decide. No statistic shown in the app is generated by a language model.
- The 242 s extraction time is a single local measurement, not a benchmark suite.
- Caveats describe uncertainty; they do not turn small samples (e.g. Cloud9 GC head-to-heads of 2 maps) into strong evidence.
- Utility positions are caster locations at cast time, not ability landing locations.
