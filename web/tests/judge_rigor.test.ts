import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { wilson, fractionsIn, insightCaveats, headToHeadNote } from "../src/lib/rigor.ts";
import {
  PRESETS, TOUR_STEPS, VIEWS, buildRoute, defaultViewFor, parseRoute, parseTourStep, presetByKey,
} from "../src/lib/judge.ts";
import { buildBrief } from "../src/lib/brief.ts";
import type { Meta, OperatorProfiles, Scouting, Team } from "../src/lib/types.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(HERE, "..", "public", "data");
const rd = <T,>(p: string): T => JSON.parse(fs.readFileSync(p, "utf8")) as T;
const meta = rd<Meta>(path.join(WEB, "meta.json"));
const teams = rd<{ teams: Team[] }>(path.join(WEB, "teams.json")).teams;
const ops = rd<OperatorProfiles>(path.join(WEB, "operator_profiles.json"));
const scouting = rd<Scouting>(path.join(WEB, "scouting_insights.json"));
const byId = new Map(teams.map((t) => [t.team_id, t]));
const pct1 = (x: number) => (100 * x).toFixed(1) + "%";

test("Wilson interval matches the pipeline values and known textbook values", () => {
  // pipeline stores Cloud9 round_win_ci95 for 494/961
  const c9 = byId.get("79")!;
  const w = wilson(c9.round_wins, c9.rounds)!;
  assert.ok(c9.round_win_ci95);
  assert.ok(Math.abs(w.lo - c9.round_win_ci95![0]) < 1e-3, w.lo + " vs " + c9.round_win_ci95![0]);
  assert.ok(Math.abs(w.hi - c9.round_win_ci95![1]) < 1e-3, w.hi + " vs " + c9.round_win_ci95![1]);
  // 5/10 -> approx [0.2366, 0.7634]
  const h = wilson(5, 10)!;
  assert.ok(Math.abs(h.lo - 0.2366) < 1e-3 && Math.abs(h.hi - 0.7634) < 1e-3);
  assert.equal(wilson(0, 0), null);
  assert.equal(wilson(3, 2), null);
  const z = wilson(0, 20)!;
  assert.equal(z.lo, 0);
  assert.ok(z.hi > 0 && z.hi < 0.2);
});

test("every stored team round-win CI contains its point estimate and matches Wilson", () => {
  let checked = 0;
  for (const t of teams) {
    if (!t.round_win_ci95 || !t.rounds) continue;
    const [lo, hi] = t.round_win_ci95;
    assert.ok(lo <= t.round_win_rate! + 1e-9 && t.round_win_rate! <= hi + 1e-9, t.name);
    const w = wilson(t.round_wins, t.rounds)!;
    assert.ok(Math.abs(w.lo - lo) < 1e-3 && Math.abs(w.hi - hi) < 1e-3, t.name);
    checked++;
  }
  assert.ok(checked > 100, "checked " + checked);
});

test("anti-strat cards quote counts that exist in the team aggregates", () => {
  let cards = 0;
  for (const key of ["cloud9", "cloud9_gc"] as const) {
    for (const o of scouting[key].opponent_anti_strats) {
      const t = byId.get(o.opponent_team_id)!;
      assert.ok(t, o.opponent);
      assert.equal(t.name, o.opponent);
      assert.ok(o.head_to_head.map_wins <= o.head_to_head.maps);
      assert.ok(o.head_to_head.series_wins <= o.head_to_head.series);
      for (const r of o.recommendations) {
        cards++;
        const fr = fractionsIn(r.text);
        if (r.type === "map_pool") {
          const m = t.map_pool.find((x) => x.map === r.map)!;
          assert.ok(m, r.text);
          assert.equal(m.maps, r.n);
          assert.ok(m.maps >= 3, "weakest-map rule requires 3+ plays: " + r.text);
          assert.deepEqual([fr[0].k, fr[0].n], [m.wins, m.maps], r.text);
          // it really is the weakest map with 3+ plays
          const weakest = Math.min(...t.map_pool.filter((x) => x.maps >= 3).map((x) => x.win_rate!));
          assert.ok(Math.abs(m.win_rate! - weakest) < 1e-9, r.text);
        } else if (r.type === "side") {
          assert.deepEqual([fr[0].k, fr[0].n], r.text.includes("lower round win rate on defense") ? [t.defense.wins, t.defense.rounds] : [t.attack.wins, t.attack.rounds], r.text);
          assert.deepEqual([fr[1].k, fr[1].n], r.text.includes("lower round win rate on defense") ? [t.attack.wins, t.attack.rounds] : [t.defense.wins, t.defense.rounds], r.text);
          const lowerIsDefense = r.text.includes("lower round win rate on defense");
          assert.ok(lowerIsDefense ? t.defense.win_rate! < t.attack.win_rate! : t.attack.win_rate! <= t.defense.win_rate!, r.text);
        } else if (r.type === "pistol") {
          assert.deepEqual([fr[0].k, fr[0].n], [t.pistol.wins, t.pistol.rounds], r.text);
          assert.equal(r.n, t.pistol.rounds);
        } else if (r.type === "opening_duel") {
          assert.deepEqual([fr[0].k, fr[0].n], [t.opening_duel.opening_kills, t.opening_duel.rounds_with_opening_kill], r.text);
        } else if (r.type === "operator") {
          const oo = ops.teams.find((x) => x.team_id === o.opponent_team_id)!;
          assert.deepEqual([fr[0].k, fr[0].n], [oo.rounds_with_operator, oo.rounds], r.text);
          assert.equal(r.n, oo.rounds_with_operator);
        }
        for (const f of fr) assert.ok(f.k <= f.n, "count exceeds denominator: " + r.text);
        for (const m of r.text.matchAll(/(\d+\.\d)%/g)) assert.ok(Number(m[1]) <= 100, r.text);
      }
    }
  }
  assert.ok(cards >= 60, "cards " + cards);
});

test("percentages printed in anti-strat cards agree with their counts", () => {
  for (const key of ["cloud9", "cloud9_gc"] as const) {
    for (const o of scouting[key].opponent_anti_strats) {
      for (const r of o.recommendations) {
        // each "k/n ... (p%)" pair: p must equal k/n rounded to 0.1
        const re = /(\d+)\/(\d+)[^()%]*?\((\d+\.\d)%\)/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(r.text))) {
          const k = Number(m[1]), n = Number(m[2]);
          if (!n) continue;
          // the pipeline rounds rates to 4 decimals before formatting, so allow 0.1 pp of double-rounding drift
          assert.ok(Math.abs(Number(pct1(k / n).slice(0, -1)) - Number(m[3])) <= 0.1 + 1e-9, r.text + " -> " + pct1(k / n));
        }
      }
    }
  }
});

test("insight caveats flag overlapping side intervals and small samples", () => {
  const overlap = insightCaveats({ type: "side", text: "X has the lower round win rate on attack (252/529 rounds, 47.6%) than defense (270/497, 54.3%).", n: 529 });
  assert.ok(overlap.some((c) => c.includes("overlap")));
  const clear = insightCaveats({ type: "side", text: "X lower on defense (8/24 rounds, 33.3%) than attack (18/23, 78.3%).", n: 24 }, { attack: 0.783, defense: 0.333 });
  assert.ok(!clear.some((c) => c.includes("overlap")), JSON.stringify(clear));
  const relative = insightCaveats({ type: "side", text: "G2 lower on attack (435/774 rounds, 56.2%) than defense (442/760, 58.2%).", n: 774 }, { attack: 0.562, defense: 0.582 });
  assert.ok(relative.some((c) => c.includes("Relative difference only")));
  assert.deepEqual(insightCaveats({ type: "map_pool", text: "won 0/4", n: 4 }), ["Small map sample (4 maps): descriptive only."]);
  assert.deepEqual(insightCaveats({ type: "map_pool", text: "won 2/7", n: 7 }), []);
  assert.ok(insightCaveats({ type: "operator", text: "", n: 8 })[0].includes("Small sample"));
  assert.equal(headToHeadNote(2)?.includes("2 maps"), true);
  assert.equal(headToHeadNote(3), null);
});

test("exported brief carries caveats and never prints NaN/undefined for any Cloud9 matchup", () => {
  let withCaveat = 0;
  for (const key of ["cloud9", "cloud9_gc"] as const) {
    const side = scouting[key];
    const focus = byId.get(side.focus.team_id)!;
    for (const o of side.opponent_anti_strats) {
      const md = buildBrief({
        focus, focusOps: ops.teams.find((t) => t.team_id === focus.team_id), side, opponent: o,
        generatedAt: meta.generated_at.slice(0, 10), opponentTeam: byId.get(o.opponent_team_id),
      });
      assert.ok(!/NaN|undefined|Infinity/.test(md), o.opponent);
      assert.ok(md.includes("How to beat " + o.opponent));
      if (md.includes("Caveat:")) withCaveat++;
      if (o.head_to_head.maps < 3) assert.ok(md.includes("Head-to-head is only"), o.opponent);
    }
  }
  assert.ok(withCaveat > 0);
});

test("judge presets point at real Cloud9 opponents", () => {
  assert.equal(PRESETS.length, 5);
  for (const p of PRESETS) {
    assert.ok(byId.has(p.focusId), p.key);
    if (p.opponentId) {
      const side = scouting[p.focus];
      assert.ok(side.opponent_anti_strats.some((o) => o.opponent_team_id === p.opponentId), p.label + " is not a real matchup");
      assert.equal(byId.get(p.opponentId)!.name, p.opponentName);
    }
  }
  assert.equal(defaultViewFor(presetByKey("self")!), "dossier");
  assert.equal(defaultViewFor(presetByKey("nrg")!), "utility");
});

test("deep-link routes round-trip and ignore unknown values", () => {
  assert.deepEqual(parseRoute(""), { preset: null, view: null, tour: false });
  assert.deepEqual(parseRoute("?preset=fq&view=dossier"), { preset: "fq", view: "dossier", tour: false });
  assert.deepEqual(parseRoute("?preset=evil&view=admin"), { preset: null, view: null, tour: false });
  assert.deepEqual(parseRoute("tour=1&step=3"), { preset: null, view: null, tour: true });
  assert.equal(buildRoute({ preset: "nrg", view: "utility", tour: false }), "?preset=nrg");
  assert.equal(buildRoute({ preset: "nrg", view: "dossier", tour: false }), "?preset=nrg&view=dossier");
  assert.equal(buildRoute({ preset: null, view: "utility", tour: false }), "");
  assert.equal(buildRoute({ preset: "nrg", view: "dossier", tour: true, tourStep: 3 }), "?tour=1&step=4");
  const rt = parseRoute(buildRoute({ preset: "g2", view: "operator", tour: false }));
  assert.deepEqual(rt, { preset: "g2", view: "operator", tour: false });
  assert.equal(parseTourStep("?tour=1", TOUR_STEPS.length), 0);
  assert.equal(parseTourStep("?tour=1&step=4", TOUR_STEPS.length), 3);
  assert.equal(parseTourStep("?tour=1&step=99", TOUR_STEPS.length), TOUR_STEPS.length - 1);
  assert.equal(parseTourStep("?tour=1&step=abc", TOUR_STEPS.length), 0);
});

test("judge walkthrough covers every module with valid presets and views", () => {
  assert.equal(TOUR_STEPS.length, 7);
  const views = new Set(TOUR_STEPS.map((s) => s.view));
  for (const v of VIEWS) assert.ok(views.has(v), "tour never visits " + v);
  for (const s of TOUR_STEPS) {
    if (s.preset) assert.ok(presetByKey(s.preset), s.title);
    assert.ok(s.body.length > 40 && s.title.length > 3);
  }
  assert.ok(TOUR_STEPS.some((s) => s.preview), "tour shows the exportable brief");
  assert.ok(TOUR_STEPS.some((s) => s.preset === "fq"), "tour covers Game Changers");
});
