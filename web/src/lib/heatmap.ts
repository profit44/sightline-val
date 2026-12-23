import type { HeatGroup, HeatIndex, RoundsPlayed } from "./types";

export type Category = "placeable" | "recon" | "smoke" | "stall_molly" | "flash" | "all";

export interface HeatFilter {
  team: string | null; // team_id, null = all teams
  side: "attacker" | "defender" | null;
  agent: string | null;
  player: string | null; // player_id
  ability: string | null;
  patch: string | null;
  category: Category;
}

export const EMPTY_FILTER: HeatFilter = {
  team: null, side: null, agent: null, player: null, ability: null, patch: null, category: "placeable",
};

export function abilityCategoryMap(index: HeatIndex): Record<string, string> {
  const m: Record<string, string> = {};
  for (const a of index.abilities) m[a.ability] = a.category;
  return m;
}

export function matchesFilter(g: HeatGroup, f: HeatFilter, catOf: Record<string, string>): boolean {
  if (f.team && g[0] !== f.team) return false;
  if (f.player && g[1] !== f.player) return false;
  if (f.agent && g[2] !== f.agent) return false;
  if (f.side && g[4] !== f.side) return false;
  if (f.patch && g[5] !== f.patch) return false;
  if (f.ability && g[6] !== f.ability) return false;
  if (f.category !== "all") {
    const c = catOf[g[6]] ?? "other";
    if (c !== f.category) return false;
  }
  return true;
}

export interface HeatAggregate {
  grid: Float64Array; // size*size, index cy*size+cx
  size: number;
  cells: Map<number, number>;
  casts: number;
  roundsWithCast: number;
  zones: Record<string, number>;
  groups: number;
  max: number;
  players: Set<string>;
  abilities: Map<string, number>;
  agents: Map<string, number>;
  unknownSideGroups: number;
}

export function aggregateGroups(
  groups: HeatGroup[],
  f: HeatFilter,
  catOf: Record<string, string>,
  size = 24,
): HeatAggregate {
  const grid = new Float64Array(size * size);
  const cells = new Map<number, number>();
  const zones: Record<string, number> = { site_A: 0, site_B: 0, site_C: 0, mid_other: 0 };
  const players = new Set<string>();
  const abilities = new Map<string, number>();
  const agents = new Map<string, number>();
  let casts = 0, roundsWithCast = 0, n = 0, unknownSideGroups = 0;
  for (const g of groups) {
    if (!matchesFilter(g, f, catOf)) continue;
    n++;
    casts += g[7];
    roundsWithCast += g[8];
    if (g[4] === null) unknownSideGroups++;
    players.add(g[1]);
    abilities.set(g[6], (abilities.get(g[6]) ?? 0) + g[7]);
    agents.set(g[2], (agents.get(g[2]) ?? 0) + g[7]);
    for (const [idx, cnt] of g[9]) {
      if (idx >= 0 && idx < grid.length) {
        grid[idx] += cnt;
        cells.set(idx, (cells.get(idx) ?? 0) + cnt);
      }
    }
    for (const [z, cnt] of Object.entries(g[10])) zones[z] = (zones[z] ?? 0) + cnt;
  }
  let max = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] > max) max = grid[i];
  return { grid, size, cells, casts, roundsWithCast, zones, groups: n, max, players, abilities, agents, unknownSideGroups };
}

/** Rounds played (Y in "X/Y rounds") for the current filter, from rounds_played tables. */
export function roundsPlayedFor(
  index: HeatIndex,
  map: string,
  f: Pick<HeatFilter, "team" | "player" | "side">,
): number | null {
  const table: RoundsPlayed = f.player ? index.rounds_played.player : index.rounds_played.team;
  const sides = f.side ? [f.side] : ["attacker", "defender"];
  const sumFor = (id: string) => {
    const m = table[id]?.[map];
    if (!m) return 0;
    return sides.reduce((s, sd) => s + (m[sd] ?? 0), 0);
  };
  if (f.player) return sumFor(f.player);
  if (f.team) return sumFor(f.team);
  // all teams: each round is played by two teams, count once
  let total = 0;
  for (const id of Object.keys(index.rounds_played.team)) total += sumFor(id);
  return Math.round(total / 2);
}

/** Smooth a sparse grid with a small gaussian-like kernel for thermal rendering. */
export function smoothGrid(grid: Float64Array, size: number, radius = 1.6): Float64Array {
  const out = new Float64Array(grid.length);
  const r = Math.ceil(radius * 2);
  const sigma2 = 2 * radius * radius * 0.5;
  for (let cy = 0; cy < size; cy++) {
    for (let cx = 0; cx < size; cx++) {
      const v = grid[cy * size + cx];
      if (!v) continue;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const x = cx + dx, y = cy + dy;
          if (x < 0 || y < 0 || x >= size || y >= size) continue;
          const w = Math.exp(-(dx * dx + dy * dy) / sigma2);
          out[y * size + x] += v * w;
        }
      }
    }
  }
  return out;
}

// Thermal palette: transparent -> deep blue -> cyan -> green -> yellow -> orange -> red
const STOPS: [number, [number, number, number, number]][] = [
  [0.0, [9, 13, 22, 0]],
  [0.06, [16, 42, 110, 90]],
  [0.22, [0, 120, 220, 165]],
  [0.4, [0, 200, 190, 200]],
  [0.58, [120, 220, 60, 220]],
  [0.74, [250, 220, 40, 235]],
  [0.88, [250, 130, 30, 245]],
  [1.0, [235, 40, 60, 255]],
];

export function thermalColor(t: number): [number, number, number, number] {
  const x = Math.max(0, Math.min(1, t));
  for (let i = 1; i < STOPS.length; i++) {
    if (x <= STOPS[i][0]) {
      const [t0, c0] = STOPS[i - 1];
      const [t1, c1] = STOPS[i];
      const k = (x - t0) / (t1 - t0 || 1);
      return [0, 1, 2, 3].map((j) => Math.round(c0[j] + (c1[j] - c0[j]) * k)) as [number, number, number, number];
    }
  }
  return STOPS[STOPS.length - 1][1];
}

/** Convert GRID world coords to normalized [0,1] canvas coords (x right, y down => +y up on screen flipped). */
export function worldToNorm(
  b: { min: { x: number; y: number }; max: { x: number; y: number } },
  x: number,
  y: number,
): { u: number; v: number } {
  const u = (x - b.min.x) / (b.max.x - b.min.x);
  // Attacker spawns sit at high +y on most maps; draw +y toward the bottom so the
  // attack side starts at the bottom, matching the in-game fixed minimap orientation.
  const v = (y - b.min.y) / (b.max.y - b.min.y);
  return { u, v };
}

export function zoneRadiusNorm(b: { min: { x: number; y: number }; max: { x: number; y: number } }): number {
  // 22% of map diagonal, expressed as fraction of width (canvas is square-fitted by aspect)
  const w = b.max.x - b.min.x, h = b.max.y - b.min.y;
  return (0.22 * Math.hypot(w, h)) / w;
}

export function cellCenterWorld(
  b: { min: { x: number; y: number }; max: { x: number; y: number } },
  idx: number,
  size = 24,
): { x: number; y: number } {
  const cx = idx % size, cy = Math.floor(idx / size);
  return {
    x: b.min.x + ((cx + 0.5) / size) * (b.max.x - b.min.x),
    y: b.min.y + ((cy + 0.5) / size) * (b.max.y - b.min.y),
  };
}

export function topEntries(m: Map<string, number>, n = 6): [string, number][] {
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}
