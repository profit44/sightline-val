"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Bounds, SiteZone } from "@/lib/types";
import { cellCenterWorld, smoothGrid, thermalColor, worldToNorm, zoneRadiusNorm } from "@/lib/heatmap";
import { fmtInt, zoneLabel } from "@/lib/format";

export interface MapCanvasProps {
  map: string;
  bounds: Bounds;
  sites: SiteZone[];
  grid: Float64Array;
  size?: number;
  title?: string;
  accent?: string;
  roundsPlayed: number | null;
  roundsWithCast?: number;
  casts: number;
  normalizeMax?: number; // shared scale for compare mode
  footer?: React.ReactNode;
}

export default function MapCanvas(p: MapCanvasProps) {
  const size = p.size ?? 24;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ idx: number; px: number; py: number; w: number } | null>(null);
  const [showGrid, setShowGrid] = useState(true);

  const smoothed = useMemo(() => smoothGrid(p.grid, size), [p.grid, size]);
  const smax = useMemo(() => {
    let m = 0;
    for (let i = 0; i < smoothed.length; i++) if (smoothed[i] > m) m = smoothed[i];
    return m;
  }, [smoothed]);
  const scaleMax = p.normalizeMax ?? smax;

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const W = 720;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = W * dpr;
    cv.height = W * dpr;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // background
    const bg = ctx.createRadialGradient(W / 2, W / 2, 40, W / 2, W / 2, W * 0.75);
    bg.addColorStop(0, "#0f1729");
    bg.addColorStop(1, "#070b13");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, W);

    // heat layer: render low-res then upscale smoothly
    const lo = document.createElement("canvas");
    lo.width = size;
    lo.height = size;
    const lctx = lo.getContext("2d")!;
    const img = lctx.createImageData(size, size);
    for (let cy = 0; cy < size; cy++) {
      for (let cx = 0; cx < size; cx++) {
        const v = smoothed[cy * size + cx];
        const t = scaleMax > 0 ? Math.pow(v / scaleMax, 0.8) : 0;
        const [r, g, b, a] = thermalColor(v > 0 ? Math.max(t, 0.04) : 0);
        // no flip: cy along +y is drawn toward the bottom (attack side at bottom)
        const sy = cy;
        const o = (sy * size + cx) * 4;
        img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = a;
      }
    }
    lctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(lo, 0, 0, W, W);

    // grid lines
    if (showGrid) {
      ctx.strokeStyle = "rgba(148, 163, 184, 0.10)";
      ctx.lineWidth = 1;
      for (let i = 0; i <= size; i++) {
        const q = (i / size) * W;
        ctx.beginPath(); ctx.moveTo(q, 0); ctx.lineTo(q, W); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, q); ctx.lineTo(W, q); ctx.stroke();
      }
    }
    ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
    ctx.strokeRect(0.5, 0.5, W - 1, W - 1);

    // site markers + radius rings (22% of map diagonal)
    const rad = zoneRadiusNorm(p.bounds) * W;
    for (const s of p.sites) {
      const { u, v } = worldToNorm(p.bounds, s.x, s.y);
      const x = u * W, y = v * W;
      ctx.save();
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = "rgba(255,255,255,0.45)";
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = "rgba(9,13,22,0.85)";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 15px ui-sans-serif, system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(s.zone.replace("site_", ""), x, y + 1);
    }

    // hover cell highlight
    if (hover) {
      const cx = hover.idx % size, cy = Math.floor(hover.idx / size);
      const cw = W / size;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx * cw, cy * cw, cw, cw);
    }
  }, [smoothed, scaleMax, size, p.bounds, p.sites, showGrid, hover]);

  const onMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const u = (e.clientX - rect.left) / rect.width;
    const v = (e.clientY - rect.top) / rect.height;
    const cx = Math.max(0, Math.min(size - 1, Math.floor(u * size)));
    const cy = Math.max(0, Math.min(size - 1, Math.floor(v * size)));
    const wrap = wrapRef.current!.getBoundingClientRect();
    setHover({ idx: cy * size + cx, px: e.clientX - wrap.left, py: e.clientY - wrap.top, w: wrap.width });
  };

  const cellCount = hover ? p.grid[hover.idx] : 0;
  const cellWorld = hover ? cellCenterWorld(p.bounds, hover.idx, size) : null;
  const cellZone = useMemo(() => {
    if (!cellWorld) return null;
    const w = p.bounds.max.x - p.bounds.min.x, h = p.bounds.max.y - p.bounds.min.y;
    const r = 0.22 * Math.hypot(w, h);
    let best: string | null = null, bd = Infinity;
    for (const s of p.sites) {
      const d = Math.hypot(s.x - cellWorld.x, s.y - cellWorld.y);
      if (d < bd) { bd = d; best = s.zone; }
    }
    return best && bd <= r ? zoneLabel(best) : "Mid / Other";
  }, [cellWorld, p.bounds, p.sites]);

  return (
    <div className="flex flex-col gap-2">
      {p.title && (
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: p.accent ?? "#00AEEF" }} />
            {p.title}
          </div>
          <div className="num text-xs text-muted">{fmtInt(p.casts)} casts</div>
        </div>
      )}
      <div ref={wrapRef} className="relative aspect-square w-full overflow-hidden rounded-xl border border-line">
        <canvas
          ref={canvasRef}
          className="h-full w-full cursor-crosshair"
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
        />
        <div className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/55 px-2 py-0.5 text-[10px] uppercase tracking-[0.16em] text-slate-300">
          {p.map} · {size}×{size}
        </div>
        <button
          type="button"
          onClick={() => setShowGrid((s) => !s)}
          className="absolute right-2 top-2 rounded-md border border-line2 bg-black/55 px-2 py-0.5 text-[10px] text-slate-300 hover:text-white"
        >
          grid {showGrid ? "on" : "off"}
        </button>
        {hover && (
          <div
            className="pointer-events-none absolute z-20 w-56 rounded-lg border border-line2 bg-[#0b111d]/95 p-2.5 text-xs shadow-2xl"
            style={{
              left: Math.min(hover.px + 14, hover.w - 230),
              top: Math.max(8, hover.py - 10),
            }}
          >
            <div className="mb-1 flex justify-between text-[10px] uppercase tracking-[0.14em] text-muted">
              <span>Cell {hover.idx % size}, {Math.floor(hover.idx / size)}</span>
              <span>{cellZone}</span>
            </div>
            <div className="num text-lg font-semibold text-ink">{fmtInt(cellCount)} <span className="text-xs font-normal text-muted">casts from this cell</span></div>
            <div className="num text-muted">
              {p.casts > 0 ? ((cellCount / p.casts) * 100).toFixed(1) : "0.0"}% of {fmtInt(p.casts)} filtered casts
            </div>
            <div className="num mt-1 border-t border-line pt-1 text-muted">
              Filter total: {fmtInt(p.casts)} casts over {p.roundsPlayed === null ? "?" : fmtInt(p.roundsPlayed)} rounds played
            </div>
            {cellWorld && (
              <div className="num text-[10px] text-slate-500">
                ≈ ({Math.round(cellWorld.x)}, {Math.round(cellWorld.y)}) GRID units
              </div>
            )}
          </div>
        )}
      </div>
      {p.footer}
    </div>
  );
}
