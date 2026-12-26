"use client";

import { useCallback, useEffect, useState } from "react";
import { useCoreData } from "@/lib/data";
import { fmtInt } from "@/lib/format";
import UtilityView, { type UtilityPreset } from "@/components/UtilityView";
import OperatorView, { type OperatorPreset } from "@/components/OperatorView";
import DossierView, { type DossierPreset } from "@/components/DossierView";
import TeamsView from "@/components/TeamsView";
import { JudgeIntro, JudgeTourBar } from "@/components/JudgeTour";
import {
  TOUR_STEPS, buildRoute, defaultViewFor, parseRoute, parseTourStep, presetByKey, type PresetKey, type View,
} from "@/lib/judge";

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

  const [tourStep, setTourStep] = useState<number | null>(null);
  const [introSeen, setIntroSeen] = useState(false);

  const syncUrl = useCallback((preset: string | null, v: View, tour: number | null) => {
    if (typeof window === "undefined") return;
    const q = buildRoute({ preset, view: v, tour: tour !== null, tourStep: tour ?? 0 });
    window.history.replaceState(null, "", window.location.pathname + q);
  }, []);

  /** Apply a judge preset; "target" overrides the view the preset opens by default. */
  const applyPreset = useCallback((key: PresetKey, target?: View | null, preview = false) => {
    const p = presetByKey(key)!;
    const n = Date.now();
    setActivePreset(key);
    if (p.key === "self") {
      setDPreset({ focus: "cloud9", opponent: null, self: true, preview, nonce: n });
    } else {
      const gc = p.focus === "cloud9_gc";
      setUPreset({ team: p.opponentId, opponent: p.focusId, map: p.map, compare: "teams", nonce: n });
      setDPreset({ focus: gc ? "cloud9_gc" : "cloud9", opponent: p.opponentId, preview, nonce: n });
      setOPreset({ team: p.opponentId ?? p.focusId, nonce: n });
    }
    setView(target ?? defaultViewFor(p));
  }, []);

  const judge = useCallback((key: string) => {
    const p = presetByKey(key);
    if (!p) return;
    setTourStep(null);
    applyPreset(p.key);
    syncUrl(p.key, defaultViewFor(p), null);
  }, [applyPreset, syncUrl]);

  const goTour = useCallback((i: number) => {
    const step = Math.max(0, Math.min(i, TOUR_STEPS.length - 1));
    const st = TOUR_STEPS[step];
    setTourStep(step);
    setIntroSeen(true);
    if (st.preset) applyPreset(st.preset, st.view, !!st.preview);
    else {
      setActivePreset(null);
      if (step === 0) {
        // reset the utility view to the default Cloud9 / Haven landing state
        setUPreset({ team: "79", opponent: "97", map: "haven", compare: "off", nonce: Date.now() });
      }
      setView(st.view);
    }
    syncUrl(st.preset, st.view, step);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }, [applyPreset, syncUrl]);

  const exitTour = useCallback(() => {
    setTourStep(null);
    syncUrl(activePreset, view, null);
  }, [activePreset, view, syncUrl]);

  const openTab = useCallback((v: View) => {
    setView(v);
    setTourStep(null);
    syncUrl(activePreset, v, null);
  }, [activePreset, syncUrl]);

  // Deep links: ?tour=1[&step=N], ?preset=nrg[&view=dossier], ?view=teams
  useEffect(() => {
    const route = parseRoute(window.location.search);
    const id = window.setTimeout(() => {
      if (route.tour) {
        goTour(parseTourStep(window.location.search, TOUR_STEPS.length));
        return;
      }
      if (route.preset) {
        applyPreset(route.preset, route.view);
        syncUrl(route.preset, route.view ?? defaultViewFor(presetByKey(route.preset)!), null);
      } else if (route.view) {
        setView(route.view);
      }
    }, 0);
    return () => window.clearTimeout(id);
    // run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
                onClick={() => openTab(t.id)}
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
                aria-pressed={activePreset === k}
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

      {tourStep !== null ? (
        <JudgeTourBar step={tourStep} onStep={goTour} onExit={exitTour} />
      ) : (
        !introSeen && !activePreset && view === "utility" && <JudgeIntro onStart={() => goTour(0)} />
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
