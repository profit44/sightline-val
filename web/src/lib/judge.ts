// Judge presets, shareable deep links and the 60-second judge walkthrough.
// Pure functions so the routing logic is unit-testable without a browser.

export type View = "utility" | "operator" | "dossier" | "teams";
export const VIEWS: View[] = ["utility", "operator", "dossier", "teams"];

export type PresetKey = "nrg" | "g2" | "sen" | "fq" | "self";

export interface PresetDef {
  key: PresetKey;
  label: string;
  /** Cloud9 roster being prepared. */
  focus: "cloud9" | "cloud9_gc";
  focusId: string;
  /** Opponent team id, null for the self-scout. */
  opponentId: string | null;
  opponentName: string | null;
  map?: string;
}

export const PRESETS: PresetDef[] = [
  { key: "nrg", label: "Cloud9 vs NRG", focus: "cloud9", focusId: "79", opponentId: "97", opponentName: "NRG" },
  { key: "g2", label: "Cloud9 vs G2", focus: "cloud9", focusId: "79", opponentId: "96", opponentName: "G2 Esports" },
  { key: "sen", label: "Cloud9 vs Sentinels", focus: "cloud9", focusId: "79", opponentId: "1079", opponentName: "Sentinels" },
  { key: "fq", label: "Cloud9 GC vs FlyQuest Red", focus: "cloud9_gc", focusId: "3429", opponentId: "52324", opponentName: "FlyQuest Red", map: "lotus" },
  { key: "self", label: "C9 Self-Scout", focus: "cloud9", focusId: "79", opponentId: null, opponentName: null },
];

export function presetByKey(key: string | null | undefined): PresetDef | null {
  return PRESETS.find((p) => p.key === key) ?? null;
}

/** Default view a preset opens: match-up presets open the side-by-side utility comparison, self-scout opens the dossier. */
export function defaultViewFor(p: PresetDef): View {
  return p.key === "self" ? "dossier" : "utility";
}

export interface RouteState {
  preset: PresetKey | null;
  view: View | null;
  tour: boolean;
}

/** Parse ?preset=&view=&tour= from a query string. Unknown values are ignored. */
export function parseRoute(search: string): RouteState {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const p = presetByKey(q.get("preset"));
  const v = q.get("view");
  const t = q.get("tour");
  return {
    preset: p ? p.key : null,
    view: v && (VIEWS as string[]).includes(v) ? (v as View) : null,
    tour: t === "1" || t === "true",
  };
}

/** Build a shareable query string for the current state ("" when nothing is selected). */
export function buildRoute(s: { preset: string | null; view: View; tour: boolean; tourStep?: number }): string {
  const q = new URLSearchParams();
  if (s.tour) {
    q.set("tour", "1");
    if (s.tourStep && s.tourStep > 0) q.set("step", String(s.tourStep + 1));
  } else {
    if (s.preset && presetByKey(s.preset)) q.set("preset", s.preset);
    if (s.view !== "utility") q.set("view", s.view);
  }
  const str = q.toString();
  return str ? "?" + str : "";
}

export function parseTourStep(search: string, steps: number): number {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const n = Number(q.get("step"));
  if (!Number.isInteger(n) || n < 1) return 0;
  return Math.min(n - 1, steps - 1);
}

export interface TourStep {
  title: string;
  body: string;
  view: View;
  preset: PresetKey | null;
  /** Open the Markdown brief preview on the dossier. */
  preview?: boolean;
}

export const TOUR_STEPS: TourStep[] = [
  {
    title: "Utility placement (Blueprint 1)",
    body: "Cloud9's placeable utility (Cypher, Killjoy, Vyse, Chamber) on Haven, binned into a 24×24 grid. Site A/B/C rings come from k-means on real spike plants. Every rate shows its round denominator.",
    view: "utility",
    preset: null,
  },
  {
    title: "Compare an opponent's utility",
    body: "The Cloud9 vs NRG preset puts NRG and Cloud9 side by side on the same map, with the ability-mix difference below. Switch category pills (Placeable → Recon → Smokes → Stall/Molly → Flashes) to see each layer.",
    view: "utility",
    preset: "nrg",
  },
  {
    title: "Operator profiler (Blueprint 2)",
    body: "NRG's Operator tendency: possession as exact X/Y rounds, who holds the sniper, aggressive vs passive defensive setups, buy-type and map splits, and holder shifts between halves.",
    view: "operator",
    preset: "nrg",
  },
  {
    title: "Anti-strat dossier",
    body: "\"How to beat NRG\" cards for the real head-to-head, each with its sample size n, plus Cloud9's own predictable tendencies in the self-scout panel underneath.",
    view: "dossier",
    preset: "nrg",
  },
  {
    title: "Export the pre-match brief",
    body: "The Markdown brief collects the snapshot, head-to-head, counter-strategy cards and self-scout into one coach-ready document. Export it as .md or print it.",
    view: "dossier",
    preset: "nrg",
    preview: true,
  },
  {
    title: "Game Changers: Cloud9 GC vs FlyQuest Red",
    body: "The same workflow for Cloud9 GC on Lotus: FlyQuest Red vs Cloud9 GC utility side by side. Open the dossier tab to see the Game Changers anti-strat.",
    view: "utility",
    preset: "fq",
  },
  {
    title: "Provenance & methodology",
    body: "All 160 teams, map pools and economy splits, plus data provenance and the data-quality notes (parsing fixes, exclusions and known limitations).",
    view: "teams",
    preset: null,
  },
];
