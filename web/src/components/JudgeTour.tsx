"use client";

import { TOUR_STEPS } from "@/lib/judge";

export function JudgeIntro({ onStart }: { onStart: () => void }) {
  return (
    <div className="no-print mb-3 flex flex-col gap-3 rounded-xl sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-2 border border-cyan/30 bg-cyan/[0.06] px-4 py-2.5">
      <div className="w-full min-w-0 sm:flex-1">
        <div className="text-sm font-semibold">New here? Take the 60-second judge walkthrough.</div>
        <div className="text-xs text-muted">
          Seven guided stops: utility heatmaps → opponent comparison → Operator profiler → anti-strat dossier → exportable pre-match brief → Game Changers matchup → methodology.
          Or jump straight in with a <span className="text-ink">Judge preset</span> above.
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" onClick={onStart} className="rounded-lg bg-cyan px-3 py-1.5 text-xs font-semibold text-[#04121c] hover:brightness-110">
          Start walkthrough
        </button>
        <a href="https://youtu.be/4EeI3xVWTYM" target="_blank" rel="noopener noreferrer" className="rounded-lg border border-line2 px-3 py-1.5 text-xs text-muted hover:text-ink">
          Watch demo video ↗
        </a>
      </div>
    </div>
  );
}

export function JudgeTourBar({ step, onStep, onExit }: { step: number; onStep: (s: number) => void; onExit: () => void }) {
  const s = TOUR_STEPS[step];
  const last = step === TOUR_STEPS.length - 1;
  return (
    <div className="no-print mb-3 rounded-xl border border-cyan/50 bg-[#0b1626] px-4 py-3" role="region" aria-label="Judge walkthrough">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-cyan px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#04121c]">
          Walkthrough {step + 1}/{TOUR_STEPS.length}
        </span>
        <span className="text-sm font-semibold">{s.title}</span>
        <div className="ml-auto flex items-center gap-1.5">
          <button type="button" onClick={() => onStep(step - 1)} disabled={step === 0} className="rounded-lg border border-line2 px-2.5 py-1 text-xs text-muted hover:text-ink disabled:opacity-40">
            ← Back
          </button>
          {last ? (
            <button type="button" onClick={onExit} className="rounded-lg bg-cyan px-3 py-1 text-xs font-semibold text-[#04121c] hover:brightness-110">
              Finish · explore freely
            </button>
          ) : (
            <button type="button" onClick={() => onStep(step + 1)} className="rounded-lg bg-cyan px-3 py-1 text-xs font-semibold text-[#04121c] hover:brightness-110">
              Next →
            </button>
          )}
          <button type="button" onClick={onExit} aria-label="Exit walkthrough" className="rounded-lg border border-transparent px-2 py-1 text-xs text-muted hover:text-ink">
            ✕
          </button>
        </div>
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-muted">{s.body}</p>
      <div className="mt-2 flex gap-1" aria-hidden="true">
        {TOUR_STEPS.map((t, i) => (
          <button
            key={t.title}
            type="button"
            tabIndex={-1}
            onClick={() => onStep(i)}
            className={"h-1 flex-1 rounded-full " + (i <= step ? "bg-cyan" : "bg-line2")}
          />
        ))}
      </div>
    </div>
  );
}
