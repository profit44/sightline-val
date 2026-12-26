// Statistical-rigor helpers for scouting insights: Wilson intervals and explicit caveats.
// Nothing here changes the underlying counts; it only explains how much weight a sample can carry.

export interface Interval { lo: number; hi: number }

/** Wilson score interval for k successes in n trials (same formula as pipeline/extract_valorant.py). */
export function wilson(k: number, n: number, z = 1.96): Interval | null {
  if (!n || n <= 0 || k < 0 || k > n) return null;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { lo: Math.max(0, c - h), hi: Math.min(1, c + h) };
}

/** Parse "a/b" fractions that appear in insight text, e.g. "252/529 rounds". */
export function fractionsIn(text: string): { k: number; n: number; index: number }[] {
  const out: { k: number; n: number; index: number }[] = [];
  const re = /(\d+)\/(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push({ k: Number(m[1]), n: Number(m[2]), index: m.index });
  return out;
}

export interface SideRates { attack: number | null; defense: number | null }

/**
 * Caveats for an anti-strat card, derived from the card's own counts:
 * - side: the "lower" side is only a relative difference; flag when the 95% Wilson intervals overlap,
 *   and when the lower side still wins at least half its rounds.
 * - any card whose headline sample n is below 10: descriptive only.
 * - map_pool: maps are few by nature; flag n < 5.
 */
export function insightCaveats(insight: { type: string; text: string; n: number }, sides?: SideRates): string[] {
  const out: string[] = [];
  if (insight.type === "side" && sides && sides.attack !== null && sides.defense !== null) {
    const lower = Math.min(sides.attack, sides.defense);
    if (lower >= 0.5) out.push("Relative difference only: the lower side still wins at least half of its rounds.");
  }
  if (insight.type === "side") {
    const fr = fractionsIn(insight.text).filter((f) => f.n >= f.k);
    if (fr.length >= 2) {
      const a = wilson(fr[0].k, fr[0].n);
      const b = wilson(fr[1].k, fr[1].n);
      if (a && b && a.lo <= b.hi && b.lo <= a.hi) {
        out.push("95% Wilson intervals of the two sides overlap, so the side gap is not statistically clear.");
      }
    }
  }
  if (insight.type === "map_pool") {
    if (insight.n < 5) out.push("Small map sample (" + insight.n + " maps): descriptive only.");
  } else if (insight.n < 10) {
    out.push("Small sample (n = " + insight.n + "): descriptive only.");
  }
  return out;
}

/** Head-to-head sample note. */
export function headToHeadNote(maps: number): string | null {
  if (maps < 3) return "Head-to-head is only " + maps + " map" + (maps === 1 ? "" : "s") + "; the cards below describe the opponent's full record in the dataset, not just games against this roster.";
  return null;
}
