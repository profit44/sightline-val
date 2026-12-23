export function pct(x: number | null | undefined, digits = 1): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return "—";
  return (x * 100).toFixed(digits) + "%";
}

export function frac(k: number | null | undefined, n: number | null | undefined): string {
  if (k === null || k === undefined || n === null || n === undefined) return "—";
  return `${fmtInt(k)}/${fmtInt(n)}`;
}

export function fmtInt(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return Math.round(n).toLocaleString("en-US");
}

export function rate(k: number, n: number): number | null {
  if (!n) return null;
  return k / n;
}

export function cap(s: string | null | undefined): string {
  if (!s) return "";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function titleMap(m: string): string {
  return cap(m);
}

export function sideLabel(s: string | null | undefined): string {
  if (s === "attacker") return "Attack";
  if (s === "defender") return "Defense";
  return "All sides";
}

export const BUY_LABEL: Record<string, string> = {
  pistol: "Pistol",
  eco: "Eco",
  semi_buy: "Semi-buy",
  half_buy: "Half-buy",
  full_buy: "Full buy",
};

export const CATEGORY_LABEL: Record<string, string> = {
  placeable: "Placeable",
  recon: "Recon",
  smoke: "Smokes",
  stall_molly: "Stall / Molly",
  flash: "Flashes",
  other: "Other",
  all: "All",
};

export function prettyAbility(a: string): string {
  return a.split("-").map(cap).join(" ");
}

export function zoneLabel(z: string): string {
  if (z === "mid_other") return "Mid / Other";
  return z.replace("site_", "Site ");
}

export function downloadText(filename: string, text: string, mime = "text/markdown") {
  const blob = new Blob([text], { type: mime + ";charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
