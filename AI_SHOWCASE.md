# AI-Powered Workflow Story — Building Sightline with PyCharm, inspect.sh and AI assistance

_Bonus Prize: Best AI-Powered Workflow Story · Cloud9 x JetBrains: Sky's The Limit Hackathon 2026_

## Setup
- **PyCharm 2026.3** project `sightline-val` with a shared run configuration `.idea/runConfigurations/Extract_VALORANT_Aggregates.xml` ("Extract VALORANT Aggregates": `STL_DATA_DIR=$PROJECT_DIR$/../grid-data`, `--workers 6`), so every pipeline run is reproducible with one click.
- **PyCharm command-line inspections** (`bin/inspect.sh`) as a static-analysis gate on the Python pipeline. A fresh run of `inspect.sh` on `pipeline/` reports 0 findings for unused imports, unused locals/parameters, duplicate dict keys, shadowed names, inconsistent returns and PEP 8 naming.
- An **AI coding assistant** for reading GRID event schemas, proposing parser fixes, writing the Next.js UI, and generating tests. All numbers in the app come from the deterministic pipeline, not from AI generation.

## The three real GRID parsing problems
1. **Multi-map event ordering.** A series feed interleaves several maps. Attributing events by their position in the feed mixed map 2/3 events into the previous map. Fix: resolve the game id explicitly from the event actor/target (`game-started-round`, `series-started-game`) and from `seriesState.games`, and key every round, kill, plant and cast by game id.
2. **Round assignment for supplement-only casts.** Many supplement rows (mostly signature abilities used in the buy phase) are not in the GRID feed (`in_grid: false`) and carry no round. Fix: `locate_round()` matches the cast timestamp against each round's time interval and attributes between-round casts to the next round's buy phase. Only 286 casts remain unassigned, and they are reported in `meta.json`.
3. **Replayed series and remake fragments.** Some feeds contain replayed sessions, restarts or remakes, which inflated map counts. Fix: keep only games listed in `meta/games.csv`; 87 unofficial map fragments are excluded and counted in the data-quality block.

The loop for each bug: run the PyCharm configuration → compare counts against `val/series.csv` and `meta/games.csv` → inspect a single series with the debugger / small inspection scripts → ask the assistant to explain the event structure and propose a fix → rerun and re-verify. `inspect.sh` caught leftover unused code after refactors.

## Parallel extraction
Parsing 857 compressed series (uncompressed feeds are 50–150× larger) is CPU-bound. `concurrent.futures.ProcessPoolExecutor` with 6 workers parses all series in **242 s (~4 minutes)** and yields 2,081 maps, 42,556 rounds and 1,518,285 positioned casts.

## From aggregates to UI
The 12.7 MB `utility_heatmaps.json` would slow the first load, so `pipeline/prepare_web_data.py` splits it into 13 per-map chunks (largest: Haven, 2.5 MB / 421 KB gzip) plus a 295 KB index (36 KB gzip). The browser downloads only the active map. The test suite (`npm test`, 14 tests) checks that the chunks partition the source file exactly, that cell and zone sums equal cast counts, and that no NaN appears.

## What AI helped with — and what we verified ourselves
AI sped up schema exploration, refactoring and UI scaffolding. Every coaching number was checked against the raw aggregates by the automated tests and by spot checks (e.g. OXY holds 97 of Cloud9's 102 Operator rounds; Cloud9 GC holders marceline 59 / yunie 19).
