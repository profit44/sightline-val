import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  abilityCategoryMap, aggregateGroups, roundsPlayedFor, smoothGrid, thermalColor, worldToNorm, EMPTY_FILTER,
} from "../src/lib/heatmap.ts";
import { pct, frac, fmtInt, rate } from "../src/lib/format.ts";
import { buildBrief } from "../src/lib/brief.ts";
import type { HeatChunk, HeatGroup, HeatIndex, Meta, OperatorProfiles, Scouting, Team } from "../src/lib/types.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(HERE, "..", "public", "data");
const SRC = path.join(HERE, "..", "..", "data", "aggregates");
const rd = <T,>(p: string): T => JSON.parse(fs.readFileSync(p, "utf8")) as T;

const meta = rd<Meta>(path.join(WEB, "meta.json"));
const teams = rd<{ teams: Team[] }>(path.join(WEB, "teams.json")).teams;
const ops = rd<OperatorProfiles>(path.join(WEB, "operator_profiles.json"));
const scouting = rd<Scouting>(path.join(WEB, "scouting_insights.json"));
const index = rd<HeatIndex>(path.join(WEB, "heatmaps", "index.json"));
const rawHeat = rd<{ groups: HeatGroup[] }>(path.join(SRC, "utility_heatmaps.json"));
const chunks = index.maps.map((m) => rd<HeatChunk>(path.join(WEB, "heatmaps", m.map + ".json")));

function walk(o: unknown, p: string, bad: string[]) {
  if (typeof o === "number" && !Number.isFinite(o)) bad.push(p);
  else if (Array.isArray(o)) o.forEach((v, i) => walk(v, p + "[" + i + "]", bad));
  else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) walk(v, p + "." + k, bad);
}

test("web copies match source aggregates byte-for-byte", () => {
  for (const f of ["meta.json", "teams.json", "operator_profiles.json", "scouting_insights.json"]) {
    assert.ok(fs.readFileSync(path.join(WEB, f)).equals(fs.readFileSync(path.join(SRC, f))), f);
  }
});

test("no NaN / Infinity anywhere in served JSON", () => {
  const bad: string[] = [];
  for (const f of fs.readdirSync(WEB).filter((f) => f.endsWith(".json"))) walk(rd(path.join(WEB, f)), f, bad);
  for (const c of chunks) walk(c, c.map, bad);
  assert.deepEqual(bad.slice(0, 5), []);
});

test("heatmap chunks partition the full 12.7 MB file exactly", () => {
  const total = chunks.reduce((s, c) => s + c.groups.length, 0);
  assert.equal(total, rawHeat.groups.length);
  assert.equal(total, index.total_groups);
  assert.equal(index.maps.length, Object.keys(meta.maps).length);
  for (const c of chunks) for (const g of c.groups) assert.equal(g[3], c.map);
  const casts = chunks.reduce((s, c) => s + c.groups.reduce((a, g) => a + g[7], 0), 0);
  assert.equal(casts, rawHeat.groups.reduce((a, g) => a + g[7], 0));
});

test("heatmap cells are valid 24x24 indices and cell sums equal casts", () => {
  const size = index.grid.size;
  assert.equal(size, 24);
  for (const c of chunks) {
    for (const g of c.groups) {
      let s = 0;
      for (const [i, n] of g[9]) {
        assert.ok(Number.isInteger(i) && i >= 0 && i < size * size, "bad cell " + i);
        assert.ok(n > 0);
        s += n;
      }
      assert.equal(s, g[7], "cells sum != casts");
      const z = Object.values(g[10]).reduce((a, b) => a + b, 0);
      assert.equal(z, g[7], "zones sum != casts");
      assert.ok(g[4] === null || g[4] === "attacker" || g[4] === "defender");
    }
  }
});

test("category priority follows the submission order with placeable first", () => {
  assert.deepEqual(index.category_priority, ["placeable", "recon", "smoke", "stall_molly", "flash"]);
  const cat = abilityCategoryMap(index);
  const placeableAgents = new Set(index.abilities.filter((a) => a.category === "placeable").map((a) => a.agent));
  for (const a of ["cypher", "killjoy", "vyse", "chamber"]) assert.ok(placeableAgents.has(a), a);
  assert.equal(cat["trapwire"], "placeable");
});

test("chunk sizes stay web friendly", () => {
  for (const m of index.maps) {
    const bytes = fs.statSync(path.join(WEB, "heatmaps", m.map + ".json")).size;
    assert.equal(bytes, m.bytes);
    assert.ok(bytes < 3_000_000, m.map + " too large");
    assert.ok(m.gzip_bytes < 500_000, m.map + " gzip too large");
  }
  assert.ok(fs.statSync(path.join(SRC, "utility_heatmaps.json")).size > 12_000_000);
});

test("no raw GRID files inside web/", () => {
  const hits: string[] = [];
  const visit = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === ".next") continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) visit(p);
      else if (/\.(zst|jsonl|parquet|sqlite|duckdb)$/.test(e.name)) hits.push(p);
    }
  };
  visit(path.join(HERE, ".."));
  assert.deepEqual(hits, []);
});

test("aggregate helpers: Cloud9 placeable on Haven matches hand count", () => {
  const haven = chunks.find((c) => c.map === "haven")!;
  const cat = abilityCategoryMap(index);
  const f = { ...EMPTY_FILTER, team: "79", category: "placeable" as const };
  const agg = aggregateGroups(haven.groups, f, cat);
  const manual = haven.groups.filter((g) => g[0] === "79" && cat[g[6]] === "placeable").reduce((s, g) => s + g[7], 0);
  assert.equal(agg.casts, manual);
  assert.ok(agg.casts > 0);
  const zoneSum = Object.values(agg.zones).reduce((a, b) => a + b, 0);
  assert.equal(zoneSum, agg.casts);
  let gridSum = 0;
  for (const v of agg.grid) gridSum += v;
  assert.equal(gridSum, agg.casts);
  const rounds = roundsPlayedFor(index, "haven", f);
  assert.equal(rounds, 172);
  const atk = aggregateGroups(haven.groups, { ...f, side: "attacker" }, cat);
  const def = aggregateGroups(haven.groups, { ...f, side: "defender" }, cat);
  const unk = haven.groups.filter((g) => g[0] === "79" && cat[g[6]] === "placeable" && g[4] === null).reduce((s, g) => s + g[7], 0);
  assert.equal(atk.casts + def.casts + unk, agg.casts);
});

test("rounds played denominators are consistent", () => {
  for (const m of index.maps.map((x) => x.map)) {
    const all = roundsPlayedFor(index, m, { team: null, player: null, side: null })!;
    let teamSum = 0;
    for (const id of Object.keys(index.rounds_played.team)) {
      teamSum += roundsPlayedFor(index, m, { team: id, player: null, side: null })!;
    }
    assert.ok(Math.abs(teamSum / 2 - all) <= 1, m);
  }
});

test("smoothing conserves density and palette is bounded", () => {
  const g = new Float64Array(24 * 24);
  g[12 * 24 + 12] = 10;
  const s = smoothGrid(g, 24);
  assert.ok(s[12 * 24 + 12] > s[12 * 24 + 13]);
  for (const t of [-1, 0, 0.3, 0.7, 1, 2]) {
    for (const c of thermalColor(t)) assert.ok(c >= 0 && c <= 255);
  }
  const b = index.grid.bounds.haven;
  const tl = worldToNorm(b, b.min.x, b.min.y);
  assert.deepEqual(tl, { u: 0, v: 0 });
});

test("format helpers never print NaN", () => {
  assert.equal(pct(null), "—");
  assert.equal(pct(NaN), "—");
  assert.equal(pct(0.5263), "52.6%");
  assert.equal(frac(97, 102), "97/102");
  assert.equal(fmtInt(1518285), "1,518,285");
  assert.equal(rate(1, 0), null);
});

test("Cloud9 operator facts: OXY 97/102, Cloud9 GC marceline 59 / yunie 19", () => {
  const c9 = ops.teams.find((t) => t.team_id === "79")!;
  assert.equal(c9.rounds_with_operator, 102);
  assert.equal(c9.holders[0].name, "OXY");
  assert.equal(c9.holders[0].op_rounds, 97);
  const gc = ops.teams.find((t) => t.team_id === "3429")!;
  assert.deepEqual(gc.holders.map((h) => [h.name, h.op_rounds]), [["marceline", 59], ["yunie", 19]]);
  assert.equal(ops.teams.length, 160);
});

test("scouting dossier covers every Cloud9 opponent and brief exports sample sizes", () => {
  assert.equal(scouting.cloud9.opponent_anti_strats.length, meta.cloud9.opponents_by_maps.length);
  assert.equal(scouting.cloud9_gc.opponent_anti_strats.length, meta.cloud9_gc.opponents_by_maps.length);
  const focus = teams.find((t) => t.team_id === "79")!;
  const nrg = scouting.cloud9.opponent_anti_strats.find((o) => o.opponent === "NRG")!;
  const md = buildBrief({ focus, focusOps: ops.teams.find((t) => t.team_id === "79"), side: scouting.cloud9, opponent: nrg, generatedAt: "2026-12-23" });
  assert.ok(md.includes("How to beat NRG"));
  assert.ok(md.includes("n = "));
  assert.ok(!md.includes("NaN") && !md.includes("undefined"));
  const self = buildBrief({ focus, focusOps: undefined, side: scouting.cloud9, opponent: null, generatedAt: "2026-12-23" });
  assert.ok(self.includes("Self-Scout"));
});

test("teams directory has 160 teams including both Cloud9 rosters", () => {
  assert.equal(teams.length, 160);
  assert.ok(teams.some((t) => t.name === "Cloud9"));
  assert.ok(teams.some((t) => t.name === "Cloud9 GC"));
});
