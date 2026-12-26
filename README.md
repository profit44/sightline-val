# Sightline — VALORANT & Game Changers Tactical Scouting

**Cloud9 x JetBrains: Sky's The Limit Hackathon 2026 · Category 1 (VALORANT / Game Changers tactical scouting, utility placement & Operator profiler)**

Sightline turns the official GRID VALORANT feeds and ability-position supplements into a coach-facing scouting desk for **Cloud9** (VCT Americas) and **Cloud9 GC** (Game Changers NA):

1. **Utility Heatmap Engine (Blueprint 1)** — 24×24 thermal density maps of ability casts per map, with k-means spike-plant Site A/B/C markers and zone rings. Category pills follow the submission order (Placeable → Recon → Smokes → Stall/Molly → Flashes → All). Filters: team (Cloud9 / Cloud9 GC pinned), map, side, agent, player, ability, patch. Compare mode: Attack vs Defense, or Team vs Opponent side by side.
2. **Operator Tendency & Sniper Profiler (Blueprint 2)** — possession rates with exact *X/Y rounds*, primary-sniper concentration (e.g. OXY 97/102 of Cloud9 Operator rounds; Cloud9 GC marceline 59 / yunie 19), aggressive vs passive defensive setups, buy-type and map breakdowns, holder-shift tracker, and a searchable leaderboard of all 160 teams / 446 Operator-holding players with a minimum-rounds slider.
3. **Anti-Strat & Self-Scouting Dossier** — "How to beat [opponent]" cards for every real Cloud9 / Cloud9 GC matchup, a self-scout panel of Cloud9's own predictable tendencies, deep links into the heatmap and Operator views, and a one-click **Export Pre-Match Brief** (Markdown, or print). Cards carry explicit statistical caveats: a side gap whose 95% Wilson intervals overlap is flagged as "not statistically clear", a lower side that still wins ≥50% of its rounds is flagged as a relative difference only, and small samples are marked descriptive.
4. **Team Explorer & Methodology** — all 160 teams with map pools, attack/defense splits, economy conversion, signature comps, plus full data provenance and data-quality notes.

| | |
|---|---|
| **Live demo** | https://sightline-val.vercel.app |
| **60-second judge walkthrough** | https://sightline-val.vercel.app/?tour=1 |
| **Demo video (YouTube)** | https://youtu.be/4EeI3xVWTYM |
| **AI workflow story (bonus prize)** | [AI_SHOWCASE.md](AI_SHOWCASE.md) |
| **Methodology** | [METHODOLOGY.md](METHODOLOGY.md) |

## 60-second judge walkthrough

Open **https://sightline-val.vercel.app/?tour=1** (or click **Start walkthrough** on the landing page) and press **Next**. Every view is also linkable:

| Step | What to look at | Direct link |
|---|---|---|
| 1 | Cloud9 placeable utility on Haven, 24×24 grid with Site A/B/C rings | https://sightline-val.vercel.app/?tour=1&step=1 |
| 2 | Cloud9 vs NRG: Team vs Opponent utility side by side + ability-mix difference | https://sightline-val.vercel.app/?preset=nrg |
| 3 | NRG Operator tendency: possession X/Y rounds, holders, defensive setup | https://sightline-val.vercel.app/?preset=nrg&view=operator |
| 4 | "How to beat NRG" anti-strat cards with sample sizes and caveats, plus Cloud9 self-scout | https://sightline-val.vercel.app/?preset=nrg&view=dossier |
| 5 | Pre-match brief preview (export as Markdown or print) | https://sightline-val.vercel.app/?tour=1&step=5 |
| 6 | Game Changers: Cloud9 GC vs FlyQuest Red on Lotus | https://sightline-val.vercel.app/?preset=fq |
| 7 | 160-team explorer, provenance and data-quality notes | https://sightline-val.vercel.app/?view=teams |

Other presets: [`?preset=g2`](https://sightline-val.vercel.app/?preset=g2), [`?preset=sen`](https://sightline-val.vercel.app/?preset=sen), [`?preset=self`](https://sightline-val.vercel.app/?preset=self).

## Screenshots

| Utility heatmaps | Operator profiler | Anti-strat dossier |
|---|---|---|
| ![Utility](screenshots/01_utility.png) | ![Operator](screenshots/04_operator.png) | ![Dossier](screenshots/06_dossier_fq.png) |

More: `screenshots/02_compare_teams.png`, `screenshots/05_preset_fq_utility.png`, `screenshots/08_self_scout.png`, `screenshots/09_teams.png`.

## Architecture

```
GRID feeds + ability supplements (.zst / .jsonl, licensed, never committed)
        │
        ▼
pipeline/extract_valorant.py   6-worker ProcessPoolExecutor → data/aggregates/*.json
        │                      (teams, operator profiles, scouting insights, 24×24 heatmap grids, meta)
        ▼
pipeline/prepare_web_data.py   copies aggregates to web/public/data, splits heatmaps into per-map chunks
        │
        ▼
web/  Next.js 16 + TypeScript + Tailwind 4 (static, deployed on Vercel)
      ├─ UtilityView    sums sparse heatmap slices for any filter combination, loads one map chunk at a time
      ├─ OperatorView   Blueprint 2 profiler + global sniper leaderboard
      ├─ DossierView    anti-strat cards, self-scout, Markdown brief export / print
      ├─ TeamsView      160-team explorer + methodology
      └─ lib/judge.ts   judge presets, ?preset=&view=&tour= deep links, walkthrough steps
         lib/rigor.ts   Wilson intervals + statistical caveats shown on cards and in the brief
```

## Repository layout

```
pipeline/extract_valorant.py   GRID feeds + supplements -> data/aggregates/*.json (6-worker parallel)
pipeline/prepare_web_data.py   copies aggregates to web/public/data and splits heatmaps per map
data/aggregates/               compact aggregates (counts, rates, density grids)
web/                           Next.js 16 (App Router, TypeScript, Tailwind CSS 4)
web/public/data/heatmaps/      one chunk per map + index.json (loaded on demand)
web/tests/aggregates.test.ts   data integrity + helper math tests
web/tests/judge_rigor.test.ts  anti-strat count cross-checks, Wilson intervals, caveats, presets, deep links
.idea/runConfigurations/       PyCharm run configuration "Extract VALORANT Aggregates"
```

## Local setup

Requirements: Python ≥ 3.10, Node.js ≥ 20.

### 1. Get the GRID data (never commit it)

```bash
# clone the data repo NEXT TO this project, not inside it
git clone https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git ../grid-data
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
```

### 2. Build the aggregates

```bash
STL_DATA_DIR=../grid-data python pipeline/extract_valorant.py --workers 6
python pipeline/prepare_web_data.py
```

The aggregates and web data chunks are already included, so this step is only needed to regenerate them.

### 3. Run the web app

```bash
cd web
npm install
npm test          # data-integrity, analytics cross-check, judge preset and deep-link tests
npm run lint
npm run dev       # http://localhost:3000
# or production:
npm run build && npm run start
```

### JetBrains PyCharm

1. Open the `sightline-val` folder in PyCharm and set the project interpreter to `.venv`.
2. Run the shared configuration **Extract VALORANT Aggregates** (sets `STL_DATA_DIR=$PROJECT_DIR$/../grid-data` and `--workers 6`).
3. Run `pipeline/prepare_web_data.py`.
4. Open `web/` and use the npm tool window (or a terminal) for `npm install`, `npm test`, `npm run dev`.

### Deploy on Vercel

Import the repository, set **Root Directory = `web`**, framework preset Next.js. `web/public/data` already contains the prepared aggregates, so no Python step is needed at build time.

## Data license notice

The GRID series event files are © GRID eSports GmbH and Riot Games, Inc.; the ability supplements and metadata are © 2026 Cloud9 Esports, Inc. They are proprietary and licensed only for building a hackathon project during the hackathon: **no redistribution, no commercial use**. Raw `.zst` / `.jsonl` files are never committed (see `.gitignore`). This repository contains only derived aggregate statistics (counts, rates, density grids) used to demonstrate the project. The MIT license above covers the Sightline source code only, not the GRID data.

VALORANT is a trademark of Riot Games, Inc. This project is not endorsed by Riot Games.
