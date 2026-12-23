"use client";

import { useCallback, useState } from "react";
import { useCoreData } from "@/lib/data";
import { fmtInt } from "@/lib/format";
import UtilityView, { type UtilityPreset } from "@/components/UtilityView";
import OperatorView, { type OperatorPreset } from "@/components/OperatorView";
import DossierView, { type DossierPreset } from "@/components/DossierView";
import TeamsView from "@/components/TeamsView";

type View = "utility" | "operator" | "dossier" | "teams";

const TABS: { id: View; label: string; sub: string }[] = [
  { id: "utility", label: "Utility Heatmaps", sub: "Blueprint 1" },
  { id: "operator", label: "Operator Profiler", sub: "Blueprint 2" },
  { id: "dossier", label: "Anti-Strat Dossier", sub: "Coaching" },
  { id: "teams", label: "Teams & Methodology", sub: "Explorer" },
];

export default function App() {
  const { data, error } = useCoreData();
  const [view, setView] = useState<View>("utility");
  const [uPreset, setUPreset] = useState<UtilityPreset | null>(null);
  const [oPreset, setOPreset] = useState<OperatorPreset | null>(null);
  const [dPreset, setDPreset] = useState<DossierPreset | null>(null);
  const [activePreset, setActivePreset] = useState<string | null>(null);

  const judge = useCallback((key: string) => {
    const n = Date.now();
    setActivePreset(key);
    if (key === "self") {
      setDPreset({ focus: "cloud9", opponent: null, self: true, nonce: n });
      setView("dossier");
      return;
    }
    const gc = key === "fq";
    const opp = { nrg: "97", g2: "96", sen: "1079", fq: "52324" }[key] ?? null;
    const focus = gc ? "3429" : "79";
    setUPreset({ team: opp, opponent: focus, map: gc ? "lotus" : undefined, compare: "teams", nonce: n });
    setDPreset({ focus: gc ? "cloud9_gc" : "cloud9", opponent: opp, nonce: n });
    setOPreset({ team: opp ?? focus, nonce: n });
    setView("utility");
  }, []);

  return (
    <div className="mx-auto max-w-[1600px] px-4 pb-10">
      <header className="no-print sticky top-0 z-30 -mx-4 border-b border-line bg-[#090d16]/90 px-4 py-3 backdrop-blur">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-lg border border-cyan/50 bg-cyan/10">
              <svg viewBox="0 0 24 24" className="h-5 w-5 text-cyan" fill="none" stroke="currentColor" strokeWidth="1.8">
                <circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="2.5" /><path d="M12 1v4M12 19v4M1 12h4M19 12h4" />
              </svg>
            </div>
            <div>
              <div className="text-lg font-bold tracking-tight">SIGHTLINE<span className="text-cyan">VAL</span></div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-muted">VALORANT & Game Changers tactical scouting</div>
            </div>
          </div>
          <nav className="flex flex-wrap gap-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setView(t.id)}
                className={"rounded-lg border px-3 py-1.5 text-left transition " + (view === t.id ? "border-cyan/60 bg-cyan/10 text-ink" : "border-transparent text-muted hover:text-ink")}
              >
                <div className="text-sm font-medium leading-tight">{t.label}</div>
                <div className="text-[9px] uppercase tracking-[0.16em] opacity-70">{t.sub}</div>
              </button>
            ))}
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[10px] uppercase tracking-[0.16em] text-muted">Judge presets</span>
            {[
              ["nrg", "Cloud9 vs NRG"],
              ["g2", "Cloud9 vs G2"],
              ["sen", "Cloud9 vs Sentinels"],
              ["fq", "Cloud9 GC vs FlyQuest Red"],
              ["self", "C9 Self-Scout"],
            ].map(([k, l]) => (
              <button
                key={k}
                type="button"
                onClick={() => judge(k)}
                className={"rounded-full border px-2.5 py-1 text-[11px] font-medium transition " + (activePreset === k ? "border-cyan bg-cyan text-[#04121c]" : "border-line2 text-muted hover:border-cyan/60 hover:text-ink")}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
      </header>

      {data && (
        <div className="no-print num flex flex-wrap gap-x-5 gap-y-1 py-3 text-[11px] text-muted">
          <span><span className="text-ink">{fmtInt(data.meta.counts.val_series_in_index)}</span> series</span>
          <span><span className="text-ink">{fmtInt(data.meta.counts.maps_played)}</span> maps</span>
          <span><span className="text-ink">{fmtInt(data.meta.counts.rounds_played)}</span> rounds</span>
          <span><span className="text-ink">{fmtInt(data.meta.counts.ability_casts_with_position)}</span> positioned ability casts</span>
          <span><span className="text-ink">{data.meta.counts.teams}</span> teams · <span className="text-ink">{data.meta.counts.players}</span> players</span>
          <span>Official GRID data · patches {data.meta.patch_range[0]}–{data.meta.patch_range[1]}</span>
        </div>
      )}

      <main className="pt-1">
        {error && <div className="panel p-6 text-sm text-rose-300">Could not load aggregates: {error}. Run <code>python pipeline/prepare_web_data.py</code>.</div>}
        {!data && !error && <div className="panel p-10 text-center text-sm text-muted">Loading Sightline aggregates…</div>}
        {data && view === "utility" && <UtilityView data={data} preset={uPreset} />}
        {data && view === "operator" && <OperatorView data={data} preset={oPreset} />}
        {data && view === "dossier" && (
          <DossierView
            data={data}
            preset={dPreset}
            onOpenUtility={(teamId, opponentId, compare) => {
              setUPreset({ team: teamId, opponent: opponentId, compare: compare ? "teams" : "off", nonce: Date.now() });
              setView("utility");
            }}
            onOpenOperator={(teamId) => {
              setOPreset({ team: teamId, nonce: Date.now() });
              setView("operator");
            }}
          />
        )}
        {data && view === "teams" && (
          <TeamsView
            data={data}
            onOpenUtility={(teamId) => {
              setUPreset({ team: teamId, compare: "off", nonce: Date.now() });
              setView("utility");
            }}
          />
        )}
      </main>

      <footer className="no-print mt-8 border-t border-line pt-3 text-[11px] text-muted">
        Sightline · Cloud9 x JetBrains: Sky&apos;s The Limit Hackathon 2026 · Built with GRID data licensed for hackathon use only; aggregates shown are derived statistics. Not affiliated with or endorsed by Riot Games.
      </footer>
    </div>
  );
}
