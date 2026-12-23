"use client";

import { useMemo, useState } from "react";
import type { CoreData } from "@/lib/data";
import type { Holder, OpSide, OpTeam } from "@/lib/types";
import { BUY_LABEL, cap, fmtInt, frac, pct } from "@/lib/format";
import { Badge, Bar, Combo, Panel, Pill, Seg, Stat, type ComboOption } from "./ui";

export interface OperatorPreset { team?: string; nonce: number }

export default function OperatorView({ data, preset }: { data: CoreData; preset: OperatorPreset | null }) {
  const { ops, teams } = data;
  const [teamId, setTeamId] = useState("79");
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [minRounds, setMinRounds] = useState(200);
  const [lbQuery, setLbQuery] = useState("");
  const [lbMode, setLbMode] = useState<"players" | "teams">("players");

  const [seenPreset, setSeenPreset] = useState<number | null>(null);
  if (preset && preset.nonce !== seenPreset) {
    setSeenPreset(preset.nonce);
    if (preset.team) { setTeamId(preset.team); setPlayerId(null); }
  }

  const teamById = useMemo(() => new Map(teams.map((t) => [t.team_id, t])), [teams]);
  const teamOptions: ComboOption[] = useMemo(() => {
    const pin = ["79", "3429"];
    const pinned = ops.teams.filter((t) => pin.includes(t.team_id)).sort((a, b) => pin.indexOf(a.team_id) - pin.indexOf(b.team_id))
      .map((t) => ({ value: t.team_id, label: t.name, group: "Cloud9", hint: t.rounds_with_operator + "/" + t.rounds }));
    const rest = ops.teams.filter((t) => !pin.includes(t.team_id))
      .map((t) => ({ value: t.team_id, label: t.name, group: teamById.get(t.team_id)?.circuit ?? "Other", hint: t.rounds_with_operator + "/" + t.rounds }))
      .sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label));
    return [...pinned, ...rest];
  }, [ops, teamById]);

  const team = ops.teams.find((t) => t.team_id === teamId) ?? ops.teams[0];
  const holderIds = new Set(team.holders.map((h) => h.player_id));
  const teamPlayers = ops.players.filter((p) => holderIds.has(p.player_id));
  const player = playerId ? ops.players.find((p) => p.player_id === playerId) : null;
  const holderRounds = team.holders.find((h) => h.player_id === playerId);

  return (
    <div className="space-y-4">
      <Panel>
        <div className="grid gap-3 md:grid-cols-[280px_1fr]">
          <Combo label="Team" value={team.team_id} options={teamOptions} onChange={(v) => { if (v) { setTeamId(v); setPlayerId(null); } }} allowAll={false} />
          <div>
            <div className="mb-1 text-[10px] uppercase tracking-[0.14em] text-muted">Operator holders on {team.name}</div>
            <div className="flex flex-wrap gap-2">
              <Pill active={!playerId} onClick={() => setPlayerId(null)}>Team overview</Pill>
              {team.holders.map((h) => (
                <Pill key={h.player_id} active={playerId === h.player_id} onClick={() => setPlayerId(h.player_id)}>
                  {h.name} <span className="num opacity-70">{h.op_rounds}</span>
                </Pill>
              ))}
            </div>
          </div>
        </div>
        <p className="mt-3 text-[11px] text-muted">
          <Badge tone="muted">Operator possession = Operator in inventory at the end of the buy phase (bought Operators only; picked-up Operators are not counted).</Badge>
        </p>
      </Panel>

      {player ? (
        <PlayerDetail player={player} teamName={team.name} holderRounds={holderRounds?.op_rounds ?? null} />
      ) : (
        <TeamDetail team={team} leagueRate={ops.league.possession_rate} players={teamPlayers} />
      )}

      <Panel
        title="Global pro sniper leaderboard"
        right={
          <Seg value={lbMode} onChange={setLbMode} options={[{ value: "players", label: "Players (" + ops.players.length + ")" }, { value: "teams", label: "Teams (" + ops.teams.length + ")" }]} />
        }
      >
        <div className="mb-3 flex flex-wrap items-center gap-4">
          <input type="search" value={lbQuery} onChange={(e) => setLbQuery(e.target.value)} placeholder="Search player or team…" className="w-64 px-2.5 py-1.5 text-sm" />
          <label className="flex items-center gap-2 text-xs text-muted">
            Min rounds (n)
            <input type="range" min={0} max={1000} step={25} value={minRounds} onChange={(e) => setMinRounds(Number(e.target.value))} className="accent-[#00AEEF]" />
            <span className="num w-10 text-ink">{minRounds}</span>
          </label>
        </div>
        {lbMode === "players" ? (
          <PlayerLeaderboard ops={ops} minRounds={minRounds} q={lbQuery} onPick={(tid, pid) => {
            const t = ops.teams.find((x) => x.team_id === tid);
            if (t && t.holders.some((h) => h.player_id === pid)) { setTeamId(tid); setPlayerId(pid); }
            else { setPlayerId(pid); }
            window.scrollTo({ top: 0, behavior: "smooth" });
          }} />
        ) : (
          <TeamLeaderboard ops={ops} minRounds={minRounds} q={lbQuery} onPick={(tid) => { setTeamId(tid); setPlayerId(null); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
        )}
      </Panel>
    </div>
  );
}

function SetupBadge({ team }: { team: OpTeam }) {
  const d = team.defense_setup;
  if (!d.label) return <Badge tone="muted">Defense setup: insufficient sample ({d.def_op_rounds_with_contact} def. Op rounds)</Badge>;
  return (
    <Badge tone={d.label === "aggressive" ? "red" : "cyan"}>
      {d.label === "aggressive" ? "Aggressive" : "Passive"} defense · {frac(d.early_contact_rounds_first_20s, d.def_op_rounds_with_contact)} def. Op rounds with first contact ≤20s
    </Badge>
  );
}

function TeamDetail({ team, leagueRate, players }: { team: OpTeam; leagueRate: number; players: CoreData["ops"]["players"] }) {
  const top = team.holders[0];
  const holderTotal = team.holders.reduce((s, h) => s + h.op_rounds, 0);
  const od = team.opening_duels;
  const maxMapRate = Math.max(...Object.values(team.by_map).map((m) => m.op_rate ?? 0), 0.01);
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Panel title={team.name + " · Operator tendency"}>
          <div className="mb-3 flex flex-wrap gap-2">
            <SetupBadge team={team} />
            {team.holder_shifts_between_halves && <Badge tone="amber">Holder shifts between halves</Badge>}
            {team.maps_with_different_main_holder.length > 0 && <Badge tone="amber">Different main holder on: {team.maps_with_different_main_holder.map(cap).join(", ")}</Badge>}
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Stat label="Op possession" value={frac(team.rounds_with_operator, team.rounds)} sub={pct(team.possession_rate) + " · league " + pct(leagueRate)} accent="#00AEEF" />
            <Stat label="Round win w/ Op" value={pct(team.round_win_rate_with_operator)} sub={"n = " + fmtInt(team.rounds_with_operator) + " Op rounds"} />
            <Stat label="Opening duel win" value={pct(od.opening_duel_win_rate_in_op_rounds)} sub={"n = " + fmtInt(od.op_rounds_with_opening_duel) + " Op rounds"} />
            <Stat label="Op kill share" value={pct(team.operator_kill_share)} sub={frac(team.operator_kills, team.kills) + " kills"} />
          </div>
          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="panel-title">Primary sniper concentration</span>
              {top && <span className="num text-xs text-muted">{top.name} holds {frac(top.op_rounds, holderTotal)} Op rounds ({pct(holderTotal ? top.op_rounds / holderTotal : null)})</span>}
            </div>
            <div className="flex h-7 w-full overflow-hidden rounded-md border border-line">
              {team.holders.map((h, i) => {
                const w = holderTotal ? (h.op_rounds / holderTotal) * 100 : 0;
                const colors = ["#00AEEF", "#6366f1", "#f97316", "#22c55e", "#eab308", "#64748b"];
                return (
                  <div key={h.player_id} title={h.name + " " + h.op_rounds} className="flex items-center justify-center overflow-hidden text-[11px] font-semibold text-[#04121c]" style={{ width: w + "%", background: colors[i % colors.length] }}>
                    {w > 9 ? h.name : ""}
                  </div>
                );
              })}
            </div>
            <div className="mt-2 grid gap-1 sm:grid-cols-2">
              {team.holders.map((h) => {
                const p = players.find((x) => x.player_id === h.player_id);
                return (
                  <div key={h.player_id} className="num flex justify-between rounded-md border border-line bg-panel2 px-2 py-1 text-xs">
                    <span>{h.name}</span>
                    <span className="text-muted">{h.op_rounds} Op rounds{p ? " · " + p.operator_kills + " Op kills (career in data)" : ""}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </Panel>

        <Panel title="Side split & first contact">
          <SideRows bySide={team.by_side} />
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Stat label="Median first contact · Op rounds" value={od.median_first_contact_s_op_rounds !== null ? od.median_first_contact_s_op_rounds.toFixed(1) + "s" : "—"} />
            <Stat label="Median first contact · non-Op" value={od.median_first_contact_s_non_op_rounds !== null ? od.median_first_contact_s_non_op_rounds.toFixed(1) + "s" : "—"} />
            <Stat label="Holder opening K / D" value={od.operator_holder_opening_kills + " / " + od.operator_holder_opening_deaths} sub="opening duels by the Op holder" />
            <Stat label="Median Op opening-kill distance" value={od.median_operator_opening_kill_distance_m !== null ? od.median_operator_opening_kill_distance_m.toFixed(1) + " m" : "—"} />
          </div>
          <p className="mt-2 text-[11px] text-muted">{team.defense_setup.label_rule}</p>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Buy-type breakdown">
          <div className="space-y-2">
            {["full_buy", "half_buy", "semi_buy", "eco", "pistol"].filter((b) => team.by_team_buy[b]).map((b) => {
              const x = team.by_team_buy[b];
              return (
                <div key={b}>
                  <div className="flex justify-between text-xs"><span>{BUY_LABEL[b] ?? b}</span><span className="num text-muted">{frac(x.op_rounds, x.rounds)} · {pct(x.op_rate)}</span></div>
                  <Bar value={x.op_rate ?? 0} max={Math.max(...Object.values(team.by_team_buy).map((y) => y.op_rate ?? 0), 0.01)} />
                </div>
              );
            })}
          </div>
        </Panel>
        <Panel title="Operator frequency by map">
          <div className="space-y-2">
            {Object.entries(team.by_map).sort((a, b) => (b[1].op_rate ?? 0) - (a[1].op_rate ?? 0)).map(([m, x]) => (
              <div key={m}>
                <div className="flex justify-between text-xs"><span>{cap(m)}</span><span className="num text-muted">{frac(x.op_rounds, x.rounds)} · {pct(x.op_rate)}{x.op_round_win_rate !== null && x.op_round_win_rate !== undefined ? " · win " + pct(x.op_round_win_rate) : ""}</span></div>
                <Bar value={x.op_rate ?? 0} max={maxMapRate} color="#6366f1" />
              </div>
            ))}
          </div>
        </Panel>
        <Panel title="Holder shift tracker">
          <div className="space-y-3 text-xs">
            {["H1", "H2", "OT"].filter((h) => team.by_half[h]).map((h) => (
              <HolderRow key={h} label={h === "H1" ? "First half" : h === "H2" ? "Second half" : "Overtime"} holders={team.holders_by_half[h] ?? []} side={team.by_half[h]} />
            ))}
            <div className="border-t border-line pt-2">
              <div className="panel-title mb-1">Map-to-map</div>
              {Object.entries(team.holders_by_map).sort((a, b) => b[1].reduce((s, h) => s + h.op_rounds, 0) - a[1].reduce((s, h) => s + h.op_rounds, 0)).map(([m, hs]) => (
                <HolderRow key={m} label={cap(m)} holders={hs} highlight={team.maps_with_different_main_holder.includes(m)} />
              ))}
            </div>
          </div>
        </Panel>
      </div>
    </>
  );
}

function HolderRow({ label, holders, side, highlight }: { label: string; holders: Holder[]; side?: OpSide; highlight?: boolean }) {
  const total = holders.reduce((s, h) => s + h.op_rounds, 0);
  return (
    <div className={"rounded-md border px-2 py-1.5 " + (highlight ? "border-amber-400/50 bg-amber-400/5" : "border-line bg-panel2")}>
      <div className="flex justify-between">
        <span className="font-medium">{label}{highlight && <span className="ml-1 text-amber-300">· shift</span>}</span>
        <span className="num text-muted">{side ? frac(side.op_rounds, side.rounds) + " rounds w/ Op" : total + " Op rounds"}</span>
      </div>
      <div className="mt-1 flex h-2 overflow-hidden rounded-full bg-[#0b111d]">
        {holders.map((h, i) => (
          <div key={h.player_id} style={{ width: (total ? h.op_rounds / total : 0) * 100 + "%", background: ["#00AEEF", "#6366f1", "#f97316", "#22c55e"][i % 4] }} />
        ))}
      </div>
      <div className="num mt-1 text-muted">{holders.length ? holders.map((h) => h.name + " " + h.op_rounds).join(" · ") : "no Operator rounds"}</div>
    </div>
  );
}

function SideRows({ bySide }: { bySide: Record<string, OpSide> }) {
  return (
    <div className="space-y-2">
      {["attacker", "defender"].filter((s) => bySide[s]).map((s) => {
        const x = bySide[s];
        return (
          <div key={s}>
            <div className="flex justify-between text-xs">
              <span>{s === "attacker" ? "Attack" : "Defense"}</span>
              <span className="num text-muted">{frac(x.op_rounds, x.rounds)} · {pct(x.op_rate)}{x.op_round_win_rate !== null && x.op_round_win_rate !== undefined ? " · Op-round win " + pct(x.op_round_win_rate) : ""}</span>
            </div>
            <Bar value={x.op_rate ?? 0} max={1} color={s === "attacker" ? "#f97316" : "#00AEEF"} />
          </div>
        );
      })}
    </div>
  );
}

function PlayerDetail({ player: p, teamName, holderRounds }: { player: CoreData["ops"]["players"][number]; teamName: string; holderRounds: number | null }) {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <Panel title={p.name + " · sniper profile"}>
        <div className="mb-3 flex flex-wrap gap-2">
          <Badge tone="muted">Latest team in data: {p.team}</Badge>
          {holderRounds !== null && <Badge>{holderRounds} Op rounds while on {teamName}</Badge>}
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <Stat label="Op possession" value={frac(p.operator_rounds, p.rounds)} sub={pct(p.possession_rate) + " of rounds"} accent="#00AEEF" />
          <Stat label="Round win w/ Op" value={pct(p.round_win_rate_with_operator)} sub={"n = " + p.operator_rounds} />
          <Stat label="Operator kills" value={fmtInt(p.operator_kills)} sub={p.operator_rounds ? (p.operator_kills / p.operator_rounds).toFixed(2) + " per Op round" : ""} />
          <Stat label="Op opening K / D" value={p.opening_kills_with_operator + " / " + p.opening_deaths_holding_operator} />
          <Stat label="Median Op opening-kill time" value={p.median_opening_kill_time_s !== null ? p.median_opening_kill_time_s.toFixed(1) + "s" : "—"} />
          <Stat label="Median Op opening-kill dist." value={p.median_opening_kill_distance_m !== null ? p.median_opening_kill_distance_m.toFixed(1) + " m" : "—"} />
          <Stat label="Full-buy Op rounds" value={fmtInt(p.by_team_buy.full_buy ?? 0)} />
          <Stat label="Half-buy Op rounds" value={fmtInt(p.by_team_buy.half_buy ?? 0)} />
        </div>
        <div className="mt-4"><SideRows bySide={p.by_side} /></div>
      </Panel>
      <Panel title="Operator frequency by map">
        <div className="space-y-2">
          {Object.entries(p.by_map).sort((a, b) => (b[1].op_rate ?? 0) - (a[1].op_rate ?? 0)).map(([m, x]) => (
            <div key={m}>
              <div className="flex justify-between text-xs"><span>{cap(m)}</span><span className="num text-muted">{frac(x.op_rounds, x.rounds)} · {pct(x.op_rate)}</span></div>
              <Bar value={x.op_rate ?? 0} max={Math.max(...Object.values(p.by_map).map((y) => y.op_rate ?? 0), 0.01)} color="#6366f1" />
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

function PlayerLeaderboard({ ops, minRounds, q, onPick }: { ops: CoreData["ops"]; minRounds: number; q: string; onPick: (teamId: string, playerId: string) => void }) {
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return ops.players
      .filter((p) => p.rounds >= minRounds && (!s || p.name.toLowerCase().includes(s) || p.team.toLowerCase().includes(s)))
      .sort((a, b) => b.operator_rounds - a.operator_rounds || (b.possession_rate ?? 0) - (a.possession_rate ?? 0))
      .slice(0, 50);
  }, [ops, minRounds, q]);
  return (
    <div className="overflow-x-auto">
      <table className="num w-full text-xs">
        <thead className="text-muted"><tr className="text-left">
          <th className="py-1 pr-2 font-medium">#</th><th className="font-medium">Player</th><th className="font-medium">Team (latest)</th>
          <th className="text-right font-medium">Op rounds</th><th className="text-right font-medium">Rounds</th><th className="text-right font-medium">Possession</th>
          <th className="text-right font-medium">Win w/ Op</th><th className="text-right font-medium">Op kills</th><th className="text-right font-medium">Def. share</th>
        </tr></thead>
        <tbody>
          {rows.map((p, i) => (
            <tr key={p.player_id} className="cursor-pointer border-t border-line hover:bg-cyan/5" onClick={() => onPick(p.team_id, p.player_id)}>
              <td className="py-1 pr-2 text-muted">{i + 1}</td>
              <td className="font-medium text-ink">{p.name}</td>
              <td className="text-muted">{p.team}</td>
              <td className="text-right">{p.operator_rounds}</td>
              <td className="text-right text-muted">{p.rounds}</td>
              <td className="text-right">{pct(p.possession_rate)}</td>
              <td className="text-right">{pct(p.round_win_rate_with_operator)}</td>
              <td className="text-right">{p.operator_kills}</td>
              <td className="text-right text-muted">{p.operator_rounds ? pct((p.by_side.defender?.op_rounds ?? 0) / p.operator_rounds, 0) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="py-3 text-xs text-muted">No players match.</p>}
    </div>
  );
}

function TeamLeaderboard({ ops, minRounds, q, onPick }: { ops: CoreData["ops"]; minRounds: number; q: string; onPick: (teamId: string) => void }) {
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return ops.teams
      .filter((t) => t.rounds >= minRounds && (!s || t.name.toLowerCase().includes(s)))
      .sort((a, b) => (b.possession_rate ?? 0) - (a.possession_rate ?? 0));
  }, [ops, minRounds, q]);
  return (
    <div className="max-h-[520px] overflow-auto">
      <table className="num w-full text-xs">
        <thead className="sticky top-0 bg-panel text-muted"><tr className="text-left">
          <th className="py-1 pr-2 font-medium">#</th><th className="font-medium">Team</th><th className="text-right font-medium">Op rounds</th>
          <th className="text-right font-medium">Rounds</th><th className="text-right font-medium">Possession</th><th className="font-medium pl-4">Main holder</th>
          <th className="text-right font-medium">Concentration</th><th className="pl-4 font-medium">Def. setup</th>
        </tr></thead>
        <tbody>
          {rows.map((t, i) => {
            const h = t.holders[0];
            const tot = t.holders.reduce((s, x) => s + x.op_rounds, 0);
            return (
              <tr key={t.team_id} className="cursor-pointer border-t border-line hover:bg-cyan/5" onClick={() => onPick(t.team_id)}>
                <td className="py-1 pr-2 text-muted">{i + 1}</td>
                <td className={"font-medium " + (t.team_id === "79" || t.team_id === "3429" ? "text-cyan" : "text-ink")}>{t.name}</td>
                <td className="text-right">{t.rounds_with_operator}</td>
                <td className="text-right text-muted">{t.rounds}</td>
                <td className="text-right">{pct(t.possession_rate)}</td>
                <td className="pl-4">{h ? h.name : "—"}</td>
                <td className="text-right">{h && tot ? frac(h.op_rounds, tot) : "—"}</td>
                <td className="pl-4 text-muted">{t.defense_setup.label ?? "n/a"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
