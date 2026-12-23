"use client";

import { useMemo, useState } from "react";
import type { CoreData } from "@/lib/data";
import { useHeatChunk } from "@/lib/data";
import {
  abilityCategoryMap, aggregateGroups, roundsPlayedFor, topEntries,
  type Category, type HeatFilter,
} from "@/lib/heatmap";
import { CATEGORY_LABEL, cap, fmtInt, frac, pct, prettyAbility, zoneLabel } from "@/lib/format";
import MapCanvas from "./MapCanvas";
import { Badge, Combo, Panel, Pill, Seg, Stat, type ComboOption } from "./ui";

export interface UtilityPreset {
  team?: string | null;
  opponent?: string | null;
  map?: string;
  compare?: CompareMode;
  nonce: number;
}
type CompareMode = "off" | "sides" | "teams";
type SideSel = "all" | "attacker" | "defender";

const CATS: Category[] = ["placeable", "recon", "smoke", "stall_molly", "flash", "all"];

export default function UtilityView({ data, preset }: { data: CoreData; preset: UtilityPreset | null }) {
  const { heatIndex: idx, teams } = data;
  const mapsSorted = useMemo(() => idx.maps.map((m) => m.map), [idx]);
  const [map, setMap] = useState<string>("haven");
  const [team, setTeam] = useState<string | null>("79");
  const [opponent, setOpponent] = useState<string | null>("97");
  const [side, setSide] = useState<SideSel>("all");
  const [agent, setAgent] = useState<string | null>(null);
  const [player, setPlayer] = useState<string | null>(null);
  const [ability, setAbility] = useState<string | null>(null);
  const [patch, setPatch] = useState<string | null>(null);
  const [category, setCategory] = useState<Category>("placeable");
  const [compare, setCompare] = useState<CompareMode>("off");

  const [seenPreset, setSeenPreset] = useState<number | null>(null);
  if (preset && preset.nonce !== seenPreset) {
    setSeenPreset(preset.nonce);
    if (preset.team !== undefined) setTeam(preset.team);
    if (preset.opponent !== undefined) setOpponent(preset.opponent);
    if (preset.map) setMap(preset.map);
    if (preset.compare) setCompare(preset.compare);
    setPlayer(null); setAgent(null); setAbility(null);
  }

  const { chunk, loading, ms } = useHeatChunk(map);
  const catOf = useMemo(() => abilityCategoryMap(idx), [idx]);
  const groups = useMemo(() => chunk?.groups ?? [], [chunk]);

  const teamById = useMemo(() => new Map(teams.map((t) => [t.team_id, t])), [teams]);
  const teamOptions: ComboOption[] = useMemo(() => {
    const pin = ["79", "3429"];
    const pinned = pin.filter((id) => idx.names.teams[id]).map((id) => ({ value: id, label: idx.names.teams[id], group: "Cloud9" }));
    const rest = Object.entries(idx.names.teams)
      .filter(([id]) => !pin.includes(id))
      .map(([id, name]) => ({ value: id, label: name, group: teamById.get(id)?.circuit ?? "Other" }))
      .sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label));
    return [...pinned, ...rest];
  }, [idx, teamById]);

  // options available on this map
  const onMap = useMemo(() => {
    const agents = new Set<string>(), patches = new Set<string>();
    const playersByTeam = new Map<string, Set<string>>();
    const abilities = new Map<string, number>();
    for (const g of groups) {
      agents.add(g[2]); patches.add(g[5]);
      if (!playersByTeam.has(g[0])) playersByTeam.set(g[0], new Set());
      playersByTeam.get(g[0])!.add(g[1]);
      abilities.set(g[6], (abilities.get(g[6]) ?? 0) + g[7]);
    }
    return { agents, patches, playersByTeam, abilities };
  }, [groups]);

  const playerOptions: ComboOption[] = useMemo(() => {
    const ids = new Set<string>();
    if (team) onMap.playersByTeam.get(team)?.forEach((p) => ids.add(p));
    else onMap.playersByTeam.forEach((s) => s.forEach((p) => ids.add(p)));
    if (compare === "teams" && opponent) onMap.playersByTeam.get(opponent)?.forEach((p) => ids.add(p));
    return [...ids].map((id) => ({ value: id, label: idx.names.players[id] ?? id })).sort((a, b) => a.label.localeCompare(b.label));
  }, [onMap, team, opponent, compare, idx]);

  const abilityOptions: ComboOption[] = useMemo(() => {
    return [...onMap.abilities.entries()]
      .filter(([a]) => category === "all" || (catOf[a] ?? "other") === category)
      .sort((a, b) => b[1] - a[1])
      .map(([a, n]) => {
        const meta = idx.abilities.find((x) => x.ability === a);
        return { value: a, label: prettyAbility(a) + (meta ? " · " + cap(meta.agent) : ""), hint: fmtInt(n) };
      });
  }, [onMap, category, catOf, idx]);

  const sideF = side === "all" ? null : side;
  const base: HeatFilter = { team, side: sideF, agent, player, ability, patch, category };

  const panes = useMemo(() => {
    if (compare === "sides") {
      return [
        { key: "atk", title: (team ? idx.names.teams[team] : "All teams") + " · Attack", accent: "#f97316", f: { ...base, side: "attacker" as const } },
        { key: "def", title: (team ? idx.names.teams[team] : "All teams") + " · Defense", accent: "#00AEEF", f: { ...base, side: "defender" as const } },
      ];
    }
    if (compare === "teams") {
      return [
        { key: "a", title: team ? idx.names.teams[team] : "All teams", accent: "#00AEEF", f: { ...base, team } },
        { key: "b", title: opponent ? idx.names.teams[opponent] : "All teams", accent: "#f43f5e", f: { ...base, team: opponent, player: null } },
      ];
    }
    return [{ key: "main", title: undefined, accent: "#00AEEF", f: base }];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compare, team, opponent, side, agent, player, ability, patch, category, groups, idx]);

  const aggs = useMemo(
    () => panes.map((p) => ({ ...p, agg: aggregateGroups(groups, p.f, catOf, idx.grid.size), rounds: roundsPlayedFor(idx, map, p.f) })),
    [panes, groups, catOf, idx, map],
  );
  const sharedMax = useMemo(() => (compare === "off" ? undefined : Math.max(...aggs.map((a) => a.agg.max), 0) || undefined), [aggs, compare]);
  // shared raw-density max keeps both panes on one colour scale
  const bounds = idx.grid.bounds[map];
  const sites = idx.site_zones[map] ?? [];
  const main = aggs[0];

  const reset = () => { setAgent(null); setPlayer(null); setAbility(null); setPatch(null); setSide("all"); };

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex flex-wrap items-center gap-2">
          <span className="panel-title mr-1">Utility category</span>
          {CATS.map((c) => (
            <Pill key={c} active={category === c} onClick={() => { setCategory(c); setAbility(null); }}>
              {CATEGORY_LABEL[c]}
              {c === "placeable" && <span className="ml-1 text-[10px] opacity-70">Cypher · Killjoy · Vyse · Chamber</span>}
            </Pill>
          ))}
          <div className="ml-auto flex items-center gap-2">
            <span className="panel-title">Compare</span>
            <Seg<CompareMode>
              value={compare}
              onChange={setCompare}
              options={[{ value: "off", label: "Off" }, { value: "sides", label: "Attack vs Defense" }, { value: "teams", label: "Team vs Opponent" }]}
            />
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
          <Combo label="Team" value={team} options={teamOptions} onChange={(v) => { setTeam(v); setPlayer(null); }} allLabel="All teams" />
          {compare === "teams" && <Combo label="Opponent" value={opponent} options={teamOptions} onChange={setOpponent} allLabel="All teams" />}
          <Combo label="Map" value={map} options={mapsSorted.map((m) => ({ value: m, label: cap(m), hint: fmtInt(idx.maps.find((x) => x.map === m)?.casts) + " casts" }))} onChange={(v) => v && setMap(v)} allowAll={false} />
          <div>
            <div className="mb-1 text-[10px] uppercase tracking-[0.14em] text-muted">Side</div>
            <Seg<SideSel> value={side} onChange={setSide} options={[{ value: "all", label: "All" }, { value: "attacker", label: "Attack" }, { value: "defender", label: "Defense" }]} />
          </div>
          <Combo label="Agent" value={agent} options={[...onMap.agents].sort().map((a) => ({ value: a, label: cap(a) }))} onChange={setAgent} allLabel="All agents" />
          <Combo label="Player" value={player} options={playerOptions} onChange={setPlayer} allLabel="All players" />
          <Combo label="Ability" value={ability} options={abilityOptions} onChange={setAbility} allLabel="All in category" />
          <Combo label="Patch" value={patch} options={[...onMap.patches].sort().reverse().map((p) => ({ value: p, label: p }))} onChange={setPatch} allLabel="All patches" />
          <div className="flex items-end">
            <button type="button" onClick={reset} className="w-full rounded-lg border border-line2 px-2.5 py-1.5 text-sm text-muted hover:border-cyan/50 hover:text-ink">Reset filters</button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-muted">
          <Badge tone="muted">Positions show caster location at cast time (GRID supplement spec); every rate includes exact sample size n.</Badge>
          <span className="num">{loading ? "Loading " + cap(map) + " chunk…" : ms !== null ? cap(map) + " chunk ready in " + ms.toFixed(0) + " ms · " + fmtInt(groups.length) + " slices" : ""}</span>
        </div>
      </Panel>

      <div className={"grid gap-4 " + (compare === "off" ? "lg:grid-cols-[minmax(0,1fr)_360px]" : "")}>
        <div className={"grid gap-4 " + (compare === "off" ? "" : "md:grid-cols-2")}>
          {aggs.map((a) => (
            <MapCanvas
              key={a.key}
              map={map}
              bounds={bounds}
              sites={sites}
              grid={a.agg.grid}
              size={idx.grid.size}
              title={a.title}
              accent={a.accent}
              roundsPlayed={a.rounds}
              
              casts={a.agg.casts}
              normalizeMax={sharedMax}
            />
          ))}
        </div>
        {compare === "off" && main && (
          <div className="space-y-4">
            <Panel title="Filtered sample">
              <div className="grid grid-cols-2 gap-2">
                <Stat label="Casts" value={fmtInt(main.agg.casts)} sub={fmtInt(main.agg.groups) + " slices"} accent="#00AEEF" />
                <Stat label="Rounds played" value={fmtInt(main.rounds)} sub={(team ? idx.names.teams[team] : "all matches") + " · " + (side === "all" ? "both sides" : side === "attacker" ? "attack" : "defense")} />
                <Stat label="Casts / round" value={main.rounds ? (main.agg.casts / main.rounds).toFixed(2) : "—"} sub={"n = " + fmtInt(main.rounds) + " rounds"} />
                <Stat label="Players" value={main.agg.players.size} sub={CATEGORY_LABEL[category]} />
              </div>
              {main.agg.casts === 0 && <p className="mt-2 text-xs text-amber-300">No casts match this filter on {cap(map)}.</p>}
            </Panel>
            <ZonePanel zones={main.agg.zones} casts={main.agg.casts} sites={sites.length} />
            <Panel title="Top abilities in filter">
              <AbilityList items={topEntries(main.agg.abilities, 7)} total={main.agg.casts} catOf={catOf} />
            </Panel>
          </div>
        )}
      </div>

      {compare !== "off" && (
        <div className="grid gap-4 md:grid-cols-2">
          {aggs.map((a) => (
            <Panel key={a.key} title={a.title}>
              <div className="grid grid-cols-3 gap-2">
                <Stat label="Casts" value={fmtInt(a.agg.casts)} accent={a.accent} />
                <Stat label="Rounds played" value={fmtInt(a.rounds)} sub="denominator for casts / round" />
                <Stat label="Casts / round" value={a.rounds ? (a.agg.casts / a.rounds).toFixed(2) : "—"} sub={"n = " + fmtInt(a.rounds)} />
              </div>
              <div className="mt-3"><ZoneBars zones={a.agg.zones} casts={a.agg.casts} /></div>
            </Panel>
          ))}
        </div>
      )}
      {compare === "teams" && (
        <Panel title="Ability mix difference (share of filtered casts)">
          <DiffTable a={aggs[0]} b={aggs[1]} />
        </Panel>
      )}
      <Legend />
    </div>
  );
}

function ZoneBars({ zones, casts }: { zones: Record<string, number>; casts: number }) {
  const order = ["site_A", "site_B", "site_C", "mid_other"];
  const colors: Record<string, string> = { site_A: "#00AEEF", site_B: "#f97316", site_C: "#a78bfa", mid_other: "#64748b" };
  return (
    <div className="space-y-1.5">
      {order.filter((z) => z !== "site_C" || (zones[z] ?? 0) > 0).map((z) => {
        const v = zones[z] ?? 0;
        const share = casts ? v / casts : 0;
        return (
          <div key={z} className="grid grid-cols-[90px_1fr_110px] items-center gap-2 text-xs">
            <span className="text-muted">{zoneLabel(z)}</span>
            <div className="h-2.5 overflow-hidden rounded-full bg-[#0b111d]">
              <div className="h-full rounded-full" style={{ width: share * 100 + "%", background: colors[z] }} />
            </div>
            <span className="num text-right text-muted">{frac(v, casts)} · {pct(share)}</span>
          </div>
        );
      })}
    </div>
  );
}

function ZonePanel({ zones, casts, sites }: { zones: Record<string, number>; casts: number; sites: number }) {
  return (
    <Panel title={"Zone breakdown · " + sites + "-site map"}>
      <ZoneBars zones={zones} casts={casts} />
      <p className="mt-2 text-[11px] text-muted">Sites = k-means centroids of real spike plants; a cast within 22% of the map diagonal of a centroid belongs to that site.</p>
    </Panel>
  );
}

function AbilityList({ items, total, catOf }: { items: [string, number][]; total: number; catOf: Record<string, string> }) {
  if (!items.length) return <p className="text-xs text-muted">No data.</p>;
  return (
    <ul className="space-y-1.5">
      {items.map(([a, n]) => (
        <li key={a} className="grid grid-cols-[1fr_110px] items-center gap-2 text-xs">
          <div>
            <div className="flex justify-between"><span>{prettyAbility(a)}</span><span className="text-[10px] text-muted">{CATEGORY_LABEL[catOf[a] ?? "other"] ?? catOf[a]}</span></div>
            <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-[#0b111d]"><div className="h-full rounded-full bg-cyan" style={{ width: (total ? n / total : 0) * 100 + "%" }} /></div>
          </div>
          <span className="num text-right text-muted">{frac(n, total)} · {pct(total ? n / total : 0)}</span>
        </li>
      ))}
    </ul>
  );
}

function DiffTable({ a, b }: { a: { title?: string; agg: { abilities: Map<string, number>; casts: number } }; b: { title?: string; agg: { abilities: Map<string, number>; casts: number } } }) {
  const keys = [...new Set([...a.agg.abilities.keys(), ...b.agg.abilities.keys()])];
  const rows = keys.map((k) => {
    const sa = a.agg.casts ? (a.agg.abilities.get(k) ?? 0) / a.agg.casts : 0;
    const sb = b.agg.casts ? (b.agg.abilities.get(k) ?? 0) / b.agg.casts : 0;
    return { k, sa, sb, d: sa - sb, na: a.agg.abilities.get(k) ?? 0, nb: b.agg.abilities.get(k) ?? 0 };
  }).sort((x, y) => Math.abs(y.d) - Math.abs(x.d)).slice(0, 10);
  return (
    <table className="num w-full text-xs">
      <thead className="text-muted"><tr><th className="py-1 text-left font-medium">Ability</th><th className="text-right font-medium">{a.title}</th><th className="text-right font-medium">{b.title}</th><th className="text-right font-medium">Δ share</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.k} className="border-t border-line">
            <td className="py-1">{prettyAbility(r.k)}</td>
            <td className="text-right">{frac(r.na, a.agg.casts)} · {pct(r.sa)}</td>
            <td className="text-right">{frac(r.nb, b.agg.casts)} · {pct(r.sb)}</td>
            <td className={"text-right font-semibold " + (r.d > 0 ? "text-cyan" : "text-rose-400")}>{(r.d > 0 ? "+" : "") + (r.d * 100).toFixed(1)} pp</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
      <span>Density</span>
      <span className="h-2 w-48 rounded-full" style={{ background: "linear-gradient(90deg, rgba(16,42,110,.4), #0078dc, #00c8be, #78dc3c, #fadc28, #fa821e, #eb283c)" }} />
      <span>low → high (scaled to the pane maximum)</span>
      <span>· Dashed rings = site zone radius · Letters = spike-plant centroids</span>
    </div>
  );
}
