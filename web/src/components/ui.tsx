"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export function Panel({ title, right, children, className = "" }: { title?: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={"panel p-4 " + className}>
      {(title || right) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && <h3 className="panel-title">{title}</h3>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, sub, accent }: { label: string; value: React.ReactNode; sub?: React.ReactNode; accent?: string }) {
  return (
    <div className="rounded-lg border border-line bg-panel2 px-3 py-2">
      <div className="text-[10px] uppercase tracking-[0.14em] text-muted">{label}</div>
      <div className="num mt-0.5 text-xl font-semibold" style={accent ? { color: accent } : undefined}>{value}</div>
      {sub && <div className="num text-[11px] text-muted">{sub}</div>}
    </div>
  );
}

export function Pill({ active, onClick, children, title }: { active?: boolean; onClick?: () => void; children: React.ReactNode; title?: string }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={
        "rounded-full border px-3 py-1 text-xs font-medium transition " +
        (active
          ? "border-cyan bg-cyan/15 text-cyan shadow-[0_0_0_1px_rgba(0,174,239,0.35)]"
          : "border-line2 bg-panel2 text-muted hover:border-cyan/50 hover:text-ink")
      }
    >
      {children}
    </button>
  );
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-lg border border-line2 bg-panel2 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={
            "rounded-md px-2.5 py-1 text-xs font-medium transition " +
            (value === o.value ? "bg-cyan text-[#04121c]" : "text-muted hover:text-ink")
          }
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export interface ComboOption { value: string; label: string; group?: string; hint?: string }

export function Combo({
  label, value, options, onChange, placeholder = "All", allowAll = true, allLabel = "All",
}: {
  label: string;
  value: string | null;
  options: ComboOption[];
  onChange: (v: string | null) => void;
  placeholder?: string;
  allowAll?: boolean;
  allLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? options.filter((o) => o.label.toLowerCase().includes(s)) : options;
  }, [q, options]);
  const current = options.find((o) => o.value === value);
  return (
    <div className="relative min-w-0" ref={ref}>
      <div className="mb-1 text-[10px] uppercase tracking-[0.14em] text-muted">{label}</div>
      <button
        type="button"
        onClick={() => { setOpen((o) => !o); setQ(""); }}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-line2 bg-[#0b111d] px-2.5 py-1.5 text-left text-sm hover:border-cyan/50"
      >
        <span className={"truncate " + (current ? "text-ink" : "text-muted")}>{current ? current.label : allowAll ? allLabel : placeholder}</span>
        <span className="text-muted">▾</span>
      </button>
      {open && (
        <div className="absolute z-40 mt-1 w-full min-w-[200px] rounded-lg border border-line2 bg-[#0b111d] shadow-2xl">
          <input
            autoFocus
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search…"
            className="w-full rounded-t-lg border-0 border-b border-line px-2.5 py-1.5 text-sm"
          />
          <ul className="max-h-64 overflow-auto py-1 text-sm">
            {allowAll && !q && (
              <li>
                <button type="button" className="w-full px-2.5 py-1 text-left text-muted hover:bg-cyan/10" onClick={() => { onChange(null); setOpen(false); }}>
                  {allLabel}
                </button>
              </li>
            )}
            {filtered.map((o, i) => {
              const header = o.group && o.group !== filtered[i - 1]?.group ? o.group : null;
              return (
                <li key={o.value}>
                  {header && <div className="px-2.5 pb-0.5 pt-1.5 text-[10px] uppercase tracking-[0.14em] text-cyan/80">{header}</div>}
                  <button
                    type="button"
                    className={"flex w-full items-center justify-between px-2.5 py-1 text-left hover:bg-cyan/10 " + (o.value === value ? "text-cyan" : "")}
                    onClick={() => { onChange(o.value); setOpen(false); }}
                  >
                    <span className="truncate">{o.label}</span>
                    {o.hint && <span className="num ml-2 shrink-0 text-[11px] text-muted">{o.hint}</span>}
                  </button>
                </li>
              );
            })}
            {filtered.length === 0 && <li className="px-2.5 py-2 text-muted">No match</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

export function Bar({ value, max = 1, color = "#00AEEF", label }: { value: number; max?: number; color?: string; label?: React.ReactNode }) {
  const w = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#0b111d]">
        <div className="h-full rounded-full" style={{ width: w + "%", background: color }} />
      </div>
      {label !== undefined && <div className="num w-24 shrink-0 text-right text-xs text-muted">{label}</div>}
    </div>
  );
}

export function Badge({ children, tone = "cyan" }: { children: React.ReactNode; tone?: "cyan" | "amber" | "red" | "green" | "muted" }) {
  const tones: Record<string, string> = {
    cyan: "border-cyan/40 bg-cyan/10 text-cyan",
    amber: "border-amber-400/40 bg-amber-400/10 text-amber-300",
    red: "border-red-400/40 bg-red-400/10 text-red-300",
    green: "border-emerald-400/40 bg-emerald-400/10 text-emerald-300",
    muted: "border-line2 bg-panel2 text-muted",
  };
  return <span className={"inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium " + tones[tone]}>{children}</span>;
}
