"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CoreData } from "@/lib/data";
import type { Insight } from "@/lib/types";
import { buildBrief, INSIGHT_ACTION, INSIGHT_LABEL } from "@/lib/brief";
import { cap, downloadText, frac, pct } from "@/lib/format";
import { Badge, Panel, Seg, Stat } from "./ui";
import { headToHeadNote, insightCaveats } from "@/lib/rigor";

export interface DossierPreset { focus?: "cloud9" | "cloud9_gc"; opponent?: string | null; self?: boolean; preview?: boolean; nonce: number }
type FocusKey = "cloud9" | "cloud9_gc";

export default function DossierView({
  data, preset, onOpenUtility, onOpenOperator,
}: {
  data: CoreData;
  preset: DossierPreset | null;
  onOpenUtility: (teamId: string, opponentId: string | null, compare: boolean) => void;
  onOpenOperator: (teamId: string) => void;
}) {
  const [focusKey, setFocusKey] = useState<FocusKey>("cloud9");
  const [oppId, setOppId] = useState<string | null>("97");
  const [showPreview, setShowPreview] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);
  // When the judge walkthrough opens the brief preview, bring it into view.
  useEffect(() => {
    if (preset?.preview && showPreview) {
      const id = window.setTimeout(() => previewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
      return () => window.clearTimeout(id);
    }
  }, [preset, showPreview]);

  const [seenPreset, setSeenPreset] = useState<number | null>(null);
  if (preset && preset.nonce !== seenPreset) {
    setSeenPreset(preset.nonce);
    if (preset.focus) setFocusKey(preset.focus);
    if (preset.opponent !== undefined) setOppId(preset.opponent);
    if (preset.preview !== undefined) setShowPreview(preset.preview);
  }

  const side = data.scouting[focusKey];
  const focusId = side.focus.team_id;
  const focus = data.teams.find((t) => t.team_id === focusId)!;
  const focusOps = data.ops.teams.find((t) => t.team_id === focusId);
  const opp = side.opponent_anti_strats.find((o) => o.opponent_team_id === oppId) ?? null;
  const oppTeam = opp ? data.teams.find((t) => t.team_id === opp.opponent_team_id) : undefined;
  const oppOps = opp ? data.ops.teams.find((t) => t.team_id === opp.opponent_team_id) : undefined;

  const brief = useMemo(
    () => buildBrief({ focus, focusOps, side, opponent: opp, generatedAt: data.meta.generated_at.slice(0, 10), opponentTeam: oppTeam }),
    [focus, focusOps, side, opp, oppTeam, data.meta.generated_at],
  );

  const switchFocus = (k: FocusKey) => {
    setFocusKey(k);
    setOppId(data.scouting[k].opponent_anti_strats[0]?.opponent_team_id ?? null);
  };

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex flex-wrap items-center gap-3">
          <Seg<FocusKey> value={focusKey} onChange={switchFocus} options={[{ value: "cloud9", label: "Cloud9 · VCT Americas" }, { value: "cloud9_gc", label: "Cloud9 GC · Game Changers NA" }]} />
          <div className="num text-xs text-muted">
            {focus.series} series · {frac(focus.map_wins, focus.maps)} maps · {frac(focus.round_wins, focus.rounds)} rounds
          </div>
          <div className="ml-auto flex gap-2 no-print">
            <button type="button" onClick={() => setShowPreview((s) => !s)} className="rounded-lg border border-line2 px-3 py-1.5 text-xs text-muted hover:text-ink">{showPreview ? "Hide" : "Preview"} brief</button>
            <button type="button" onClick={() => window.print()} className="rounded-lg border border-line2 px-3 py-1.5 text-xs text-muted hover:text-ink">Print</button>
            <button
              type="button"
              onClick={() => downloadText("sightline-brief-" + focus.name.replace(/\s+/g, "-").toLowerCase() + (opp ? "-vs-" + opp.opponent.replace(/[^\w]+/g, "-").toLowerCase() : "-self-scout") + ".md", brief)}
              className="rounded-lg bg-cyan px-3 py-1.5 text-xs font-semibold text-[#04121c] hover:brightness-110"
            >
              Export Pre-Match Brief (.md)
            </button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => setOppId(null)} className={"rounded-full border px-3 py-1 text-xs " + (oppId === null ? "border-amber-400 bg-amber-400/15 text-amber-300" : "border-line2 text-muted hover:text-ink")}>
            Self-Scout: {focus.name} Tendencies
          </button>
          {side.opponent_anti_strats.map((o) => (
            <button
              key={o.opponent_team_id}
              type="button"
              onClick={() => setOppId(o.opponent_team_id)}
              className={"num rounded-full border px-3 py-1 text-xs " + (oppId === o.opponent_team_id ? "border-cyan bg-cyan/15 text-cyan" : "border-line2 text-muted hover:text-ink")}
            >
              vs {o.opponent} <span className="opacity-70">{frac(o.head_to_head.map_wins, o.head_to_head.maps)}</span>
            </button>
          ))}
        </div>
      </Panel>

      {opp ? (
        <>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
            <Panel
              title={"How to beat " + opp.opponent}
              right={
                <div className="flex gap-2 no-print">
                  <button type="button" onClick={() => onOpenUtility(opp.opponent_team_id, focusId, false)} className="rounded-md border border-cyan/40 px-2 py-1 text-[11px] text-cyan hover:bg-cyan/10">Utility heatmap →</button>
                  <button type="button" onClick={() => onOpenUtility(focusId, opp.opponent_team_id, true)} className="rounded-md border border-cyan/40 px-2 py-1 text-[11px] text-cyan hover:bg-cyan/10">Compare vs {focus.name} →</button>
                  <button type="button" onClick={() => onOpenOperator(opp.opponent_team_id)} className="rounded-md border border-cyan/40 px-2 py-1 text-[11px] text-cyan hover:bg-cyan/10">Operator profile →</button>
                </div>
              }
            >
              <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted">
                <Badge tone={opp.head_to_head.map_wins * 2 >= opp.head_to_head.maps ? "green" : "red"}>
                  Head-to-head: {focus.name} won {frac(opp.head_to_head.map_wins, opp.head_to_head.maps)} maps, {frac(opp.head_to_head.series_wins, opp.head_to_head.series)} series
                </Badge>
                {oppTeam && <span className="num">{opp.opponent}: {oppTeam.series} series · {oppTeam.maps} maps in dataset</span>}
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {opp.recommendations.map((r, i) => (
                  <InsightCard key={i} insight={r} index={i} sides={oppTeam ? { attack: oppTeam.attack.win_rate, defense: oppTeam.defense.win_rate } : undefined} />
                ))}
              </div>
              {opp.recommendations.length <= 2 && <p className="mt-3 text-[11px] text-amber-300">Small head-to-head sample: treat these notes as descriptive.</p>}
              {opp.recommendations.length > 2 && headToHeadNote(opp.head_to_head.maps) && (
                <p className="mt-3 text-[11px] text-amber-300">{headToHeadNote(opp.head_to_head.maps)}</p>
              )}
            </Panel>
            <div className="space-y-4">
              {oppTeam && (
                <Panel title={opp.opponent + " profile"}>
                  <div className="grid grid-cols-2 gap-2">
                    <Stat label="Map win" value={pct(oppTeam.map_win_rate)} sub={frac(oppTeam.map_wins, oppTeam.maps)} />
                    <Stat
                      label="Round win"
                      value={pct(oppTeam.round_win_rate)}
                      sub={frac(oppTeam.round_wins, oppTeam.rounds) + (oppTeam.round_win_ci95 ? " · 95% CI " + pct(oppTeam.round_win_ci95[0]) + "–" + pct(oppTeam.round_win_ci95[1]) : "")}
                    />
                    <Stat label="Attack" value={pct(oppTeam.attack.win_rate)} sub={frac(oppTeam.attack.wins, oppTeam.attack.rounds)} accent="#f97316" />
                    <Stat label="Defense" value={pct(oppTeam.defense.win_rate)} sub={frac(oppTeam.defense.wins, oppTeam.defense.rounds)} accent="#00AEEF" />
                    <Stat label="Opening duel" value={pct(oppTeam.opening_duel.opening_duel_win_rate)} sub={frac(oppTeam.opening_duel.opening_kills, oppTeam.opening_duel.rounds_with_opening_kill)} />
                    <Stat label="Plant rate" value={pct(oppTeam.attack_plants.plant_rate)} sub={frac(oppTeam.attack_plants.planted, oppTeam.attack_plants.attack_rounds)} />
                  </div>
                  {oppOps && (
                    <div className="mt-3 rounded-md border border-line bg-panel2 p-2 text-xs">
                      <div className="flex justify-between"><span className="text-muted">Operator</span><span className="num">{frac(oppOps.rounds_with_operator, oppOps.rounds)} · {pct(oppOps.possession_rate)}</span></div>
                      <div className="num mt-1 text-muted">Holders: {oppOps.holders.slice(0, 3).map((h) => h.name + " " + h.op_rounds).join(", ") || "—"}</div>
                      <div className="mt-1 text-muted">Defense setup: {oppOps.defense_setup.label ?? "n/a"}</div>
                    </div>
                  )}
                </Panel>
              )}
              {oppTeam && (
                <Panel title={opp.opponent + " map pool"}>
                  <ul className="num space-y-1 text-xs">
                    {[...oppTeam.map_pool].sort((a, b) => b.maps - a.maps).map((m) => (
                      <li key={m.map} className="flex justify-between border-b border-line/60 py-0.5">
                        <span>{cap(m.map)}</span>
                        <span className={m.win_rate !== null && m.win_rate < 0.4 ? "text-rose-400" : "text-muted"}>{frac(m.wins, m.maps)} · {pct(m.win_rate)}</span>
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}
            </div>
          </div>
        </>
      ) : (
        <Panel title={"Self-Scout: " + focus.name + " Tendencies"} right={<button type="button" onClick={() => onOpenUtility(focusId, null, false)} className="no-print rounded-md border border-cyan/40 px-2 py-1 text-[11px] text-cyan hover:bg-cyan/10">{focus.name} utility heatmap →</button>}>
          <p className="mb-3 text-xs text-muted">Patterns an opponent&apos;s analyst can read from the same GRID data. Use them to decide what to vary before the next match.</p>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {side.self_scouting.map((s, i) => <InsightCard key={i} insight={s} index={i} self />)}
          </div>
          {focusOps && (
            <div className="mt-4 grid gap-2 md:grid-cols-3">
              <Stat label="Op holder concentration" value={focusOps.holders[0] ? focusOps.holders[0].name + " " + frac(focusOps.holders[0].op_rounds, focusOps.holders.reduce((s, h) => s + h.op_rounds, 0)) : "—"} sub="predictable sniper = predictable counter-utility" />
              <Stat label="Op by half" value={["H1", "H2"].map((h) => (focusOps.by_half[h] ? frac(focusOps.by_half[h].op_rounds, focusOps.by_half[h].rounds) : "—")).join("  →  ")} sub="first half → second half" />
              <Stat label="Defense setup" value={cap(focusOps.defense_setup.label ?? "n/a")} sub={frac(focusOps.defense_setup.early_contact_rounds_first_20s, focusOps.defense_setup.def_op_rounds_with_contact) + " def. Op rounds contact ≤20s"} />
            </div>
          )}
        </Panel>
      )}

      {opp && (
        <Panel title={"Self-Scout: " + focus.name + " Tendencies"}>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {side.self_scouting.map((s, i) => <InsightCard key={i} insight={s} index={i} self />)}
          </div>
        </Panel>
      )}

      {showPreview && (
        <div ref={previewRef} className="scroll-mt-28">
        <Panel title="Brief preview (Markdown)">
          <pre className="num max-h-[480px] overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-[#0b111d] p-3 text-xs">{brief}</pre>
        </Panel>
        </div>
      )}
      <p className="text-[11px] text-muted">{data.scouting.notes}</p>
    </div>
  );
}

const TONE: Record<string, string> = {
  map_pool: "border-l-cyan", side: "border-l-orange-400", pistol: "border-l-violet-400", operator: "border-l-rose-400",
  opening_duel: "border-l-emerald-400", anti_eco: "border-l-amber-400", eco: "border-l-amber-400", post_plant: "border-l-sky-400",
};

function InsightCard({ insight: r, index, self, sides }: { insight: Insight; index: number; self?: boolean; sides?: { attack: number | null; defense: number | null } }) {
  const caveats = self ? [] : insightCaveats(r, sides);
  return (
    <div className={"rounded-lg border border-line border-l-4 bg-panel2 p-3 " + (TONE[r.type] ?? "border-l-slate-500")}>
      <div className="flex items-center justify-between">
        <span className="text-[10px] uppercase tracking-[0.14em] text-muted">{!self && <span className="mr-1 text-cyan">#{index + 1}</span>}{INSIGHT_LABEL[r.type] ?? r.type}{r.map ? " · " + cap(r.map) : ""}</span>
        <span className="num text-[10px] text-muted">n = {r.n}</span>
      </div>
      <p className="mt-1 text-sm leading-snug">{r.text}</p>
      {!self && INSIGHT_ACTION[r.type] && <p className="mt-1.5 text-[11px] text-muted">▸ {INSIGHT_ACTION[r.type]}</p>}
      {caveats.map((c) => (
        <p key={c} className="mt-1 text-[11px] text-amber-300/90">⚠ {c}</p>
      ))}
    </div>
  );
}
