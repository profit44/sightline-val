"use client";

import { useMemo, useState } from "react";
import type { CoreData } from "@/lib/data";
import type { Team } from "@/lib/types";
import { BUY_LABEL, cap, fmtInt, frac, pct } from "@/lib/format";
import { Badge, Bar, Panel, Seg, Stat } from "./ui";

type Circuit = "all" | "VCT" | "Game Changers" | "Masters";
type SortKey = "map_win_rate" | "round_win_rate" | "maps" | "name";

export default function TeamsView({ data, onOpenUtility }: { data: CoreData; onOpenUtility: (teamId: string) => void }) {
  const { teams, meta } = data;
  const [circuit, setCircuit] = useState<Circuit>("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortKey>("maps");
  const [sel, setSel] = useState<string>("79");

  const isMasters = (t: Team) => Object.keys(t.events).some((e) => e.includes("Masters"));
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return teams
      .filter((t) => circuit === "all" || (circuit === "Masters" ? isMasters(t) : t.circuit === circuit))
      .filter((t) => !s || t.name.toLowerCase().includes(s))
      .sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name) : sort === "maps" ? b.maps - a.maps : (b[sort] ?? 0) - (a[sort] ?? 0)));
  }, [teams, circuit, q, sort]);
  const team = teams.find((t) => t.team_id === sel) ?? teams[0];

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[380px_minmax(0,1fr)]">
        <Panel title={"Team directory · " + rows.length + " of " + teams.length}>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Seg<Circuit> value={circuit} onChange={setCircuit} options={[{ value: "all", label: "All" }, { value: "VCT", label: "VCT" }, { value: "Game Changers", label: "Game Changers" }, { value: "Masters", label: "Masters Toronto" }]} />
          </div>
          <div className="mb-2 flex gap-2">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search team…" className="min-w-0 flex-1 px-2.5 py-1.5 text-sm" />
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="px-2 py-1.5 text-xs">
              <option value="map_win_rate">Map win %</option>
              <option value="round_win_rate">Round win %</option>
              <option value="maps">Maps played</option>
              <option value="name">Name</option>
            </select>
          </div>
          <ul className="max-h-[640px] overflow-auto">
            {rows.map((t) => (
              <li key={t.team_id}>
                <button
                  type="button"
                  onClick={() => setSel(t.team_id)}
                  className={"num flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm hover:bg-cyan/5 " + (t.team_id === sel ? "bg-cyan/10 text-cyan" : "")}
                >
                  <span className="truncate">{t.name}{(t.team_id === "79" || t.team_id === "3429") && <span className="ml-1 text-[10px] text-cyan">★</span>}</span>
                  <span className="ml-2 shrink-0 text-xs text-muted">{frac(t.map_wins, t.maps)} · {pct(t.map_win_rate)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>

        <div className="space-y-4">
          <Panel
            title="Team profile"
            right={<button type="button" onClick={() => onOpenUtility(team.team_id)} className="rounded-md border border-cyan/40 px-2 py-1 text-[11px] text-cyan hover:bg-cyan/10">Utility heatmap →</button>}
          >
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold">{team.name}</h2>
              <Badge tone="muted">{team.circuit}</Badge>
              {isMasters(team) && <Badge>Masters Toronto</Badge>}
              <span className="num text-xs text-muted">{Object.entries(team.events).map(([e, n]) => e + " (" + n + ")").join(" · ")}</span>
            </div>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              <Stat label="Series" value={frac(team.series_wins, team.series)} sub={pct(team.series_win_rate)} />
              <Stat label="Maps" value={frac(team.map_wins, team.maps)} sub={pct(team.map_win_rate)} accent="#00AEEF" />
              <Stat label="Rounds" value={frac(team.round_wins, team.rounds)} sub={pct(team.round_win_rate) + (team.round_win_ci95 ? " · 95% CI " + pct(team.round_win_ci95[0]) + "–" + pct(team.round_win_ci95[1]) : "")} />
              <Stat label="Opening duel" value={pct(team.opening_duel.opening_duel_win_rate)} sub={frac(team.opening_duel.opening_kills, team.opening_duel.rounds_with_opening_kill)} />
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <div>
                <div className="panel-title mb-2">Attack / Defense split</div>
                {([["Attack", team.attack, "#f97316"], ["Defense", team.defense, "#00AEEF"]] as const).map(([l, b, c]) => (
                  <div key={l} className="mb-1.5">
                    <div className="flex justify-between text-xs"><span>{l}</span><span className="num text-muted">{frac(b.wins, b.rounds)} · {pct(b.win_rate)}</span></div>
                    <Bar value={b.win_rate ?? 0} color={c} />
                  </div>
                ))}
              </div>
              <div>
                <div className="panel-title mb-2">Economy conversion</div>
                {(["pistol", "eco", "semi_buy", "half_buy", "full_buy"] as const).map((k) => (
                  <div key={k} className="mb-1.5">
                    <div className="flex justify-between text-xs"><span>{BUY_LABEL[k]}</span><span className="num text-muted">{frac(team[k].wins, team[k].rounds)} · {pct(team[k].win_rate)}</span></div>
                    <Bar value={team[k].win_rate ?? 0} color="#6366f1" />
                  </div>
                ))}
                <div className="num mt-1 text-[11px] text-muted">Anti-eco conversion (full buy vs eco/semi): {frac(team.anti_eco_conversion.wins, team.anti_eco_conversion.rounds)} · {pct(team.anti_eco_conversion.win_rate)}</div>
              </div>
            </div>
          </Panel>

          <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="Map pool & signature comps">
              <div className="space-y-2">
                {[...team.map_pool].sort((a, b) => b.maps - a.maps).map((m) => (
                  <div key={m.map} className="rounded-md border border-line bg-panel2 p-2">
                    <div className="num flex justify-between text-sm"><span className="font-medium">{cap(m.map)}</span><span>{frac(m.wins, m.maps)} · {pct(m.win_rate)}</span></div>
                    <div className="num text-[11px] text-muted">ATK {pct(m.attack_win_rate)} (n={m.attack_rounds}) · DEF {pct(m.defense_win_rate)} (n={m.defense_rounds})</div>
                    {m.signature_comps.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {m.signature_comps.slice(0, 2).map((c, i) => (
                          <span key={i} className="num rounded border border-line2 px-1.5 py-0.5 text-[10px] text-muted">{c.agents.map(cap).join(" / ")} · {frac(c.wins, c.maps)}</span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </Panel>
            <div className="space-y-4">
              <Panel title="Roster">
                <table className="num w-full text-xs">
                  <thead className="text-muted"><tr className="text-left"><th className="font-medium">Player</th><th className="font-medium">Agents</th><th className="text-right font-medium">K/R</th><th className="text-right font-medium">Open K/D</th><th className="text-right font-medium">Op rounds</th></tr></thead>
                  <tbody>
                    {team.players.map((p) => (
                      <tr key={p.player_id} className="border-t border-line">
                        <td className="py-1 font-medium">{p.name}</td>
                        <td className="text-muted">{Object.entries(p.agents).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([a]) => cap(a)).join(", ")}</td>
                        <td className="text-right">{p.kills_per_round.toFixed(2)}</td>
                        <td className="text-right">{p.opening_kills}/{p.opening_deaths}</td>
                        <td className="text-right">{p.operator_rounds}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>
              <Panel title="Agent usage">
                <div className="space-y-1">
                  {team.agent_usage.slice(0, 10).map((a) => (
                    <div key={a.agent} className="grid grid-cols-[90px_1fr_70px] items-center gap-2 text-xs">
                      <span>{cap(a.agent)}</span>
                      <Bar value={a.pick_rate_per_map} />
                      <span className="num text-right text-muted">{a.maps} maps</span>
                    </div>
                  ))}
                </div>
              </Panel>
              <Panel title="Opponents">
                <ul className="num space-y-0.5 text-xs">
                  {team.opponents.map((o) => (
                    <li key={o.team_id} className="flex justify-between border-b border-line/60 py-0.5">
                      <button type="button" className="hover:text-cyan" onClick={() => setSel(o.team_id)}>{o.name}</button>
                      <span className="text-muted">{frac(o.map_wins, o.maps)} maps · {frac(o.series_wins, o.series)} series</span>
                    </li>
                  ))}
                </ul>
              </Panel>
            </div>
          </div>
        </div>
      </div>

      <Methodology data={data} />
      <span className="hidden">{fmtInt(meta.counts.teams)}</span>
    </div>
  );
}

function Methodology({ data }: { data: CoreData }) {
  const m = data.meta;
  const c = m.counts;
  return (
    <Panel title="Methodology & data quality">
      <div className="grid gap-4 lg:grid-cols-3">
        <div>
          <h4 className="mb-2 text-sm font-semibold">Data provenance</h4>
          <ul className="num space-y-1 text-xs text-muted">
            <li>Source: official GRID series event feeds + VALORANT ability supplements (stl-hackathon-2026-grid-starter).</li>
            <li>{fmtInt(c.val_series_in_index)} series indexed · {fmtInt(c.val_series_with_played_maps)} with played maps · {fmtInt(c.maps_played)} maps · {fmtInt(c.rounds_played)} rounds.</li>
            <li>{fmtInt(c.ability_casts_with_position)} ability casts with position ({fmtInt(c.ability_supplement_events)} supplement rows).</li>
            <li>{c.teams} teams · {c.players} players · patches {m.patch_range[0]}–{m.patch_range[1]} · {m.date_range_utc[0].slice(0, 10)} → {m.date_range_utc[1].slice(0, 10)}.</li>
            <li>Circuits: {Object.entries(c.series_by_circuit).map(([k, v]) => k + " " + v).join(" · ")}.</li>
            <li>Cloud9 (VCT Americas): {m.cloud9.series} series · Cloud9 GC: {m.cloud9_gc.series} series.</li>
          </ul>
        </div>
        <div>
          <h4 className="mb-2 text-sm font-semibold">Spatial method</h4>
          <ul className="space-y-1 text-xs text-muted">
            <li>{m.definitions.grid}</li>
            <li>{m.definitions.zones}</li>
            <li>{m.definitions.utility_position}</li>
            <li>{m.definitions.buy_type}</li>
            <li>{m.definitions.operator_possession}</li>
          </ul>
        </div>
        <div>
          <h4 className="mb-2 text-sm font-semibold">Anomalies caught & fixed</h4>
          <ol className="list-decimal space-y-1 pl-4 text-xs text-muted">
            <li><span className="text-ink">Multi-map event ordering:</span> events inside a series feed are attributed by explicit game id (actor/target and seriesState), not by feed position, so map 2/3 events never leak into the previous map.</li>
            <li><span className="text-ink">Time-matched round assignment:</span> supplement casts without a GRID round reference (mostly buy-phase signature casts) are assigned by timestamp to the round interval.</li>
            <li><span className="text-ink">Replayed series / remake fragments:</span> {m.data_quality.unofficial_map_fragments_excluded} unofficial map fragments (restarts, remakes, replayed sessions) are excluded by keeping only games listed in <code>meta/games.csv</code>.</li>
          </ol>
          <h4 className="mb-1 mt-3 text-sm font-semibold">Honest limitations</h4>
          <ul className="list-disc space-y-1 pl-4 text-xs text-muted">
            <li>Positions are where the caster stood, not where the utility landed.</li>
            <li>Operator possession counts bought Operators at the end of the buy phase only.</li>
            <li>{m.data_quality.maps_with_over_30_rounds_possible_merged_maps} maps with more than 30 rounds are flagged as possible merged maps.</li>
            <li>{fmtInt(m.data_quality.casts_without_round)} casts could not be tied to a round.</li>
          </ul>
        </div>
      </div>
      <p className="mt-3 border-t border-line pt-2 text-[11px] text-muted">{m.source.license_note}</p>
    </Panel>
  );
}
