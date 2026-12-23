#!/usr/bin/env python3
"""
Sightline - GRID VALORANT / Game Changers extraction pipeline (Category 1).

Reads the official GRID VALORANT series feeds and ability spatial supplements.
The source is a local clone of the Cloud9 GRID starter repository (stl-hackathon-2026-grid-starter).
Its location comes from STL_DATA_DIR (default ../grid-data) and must stay OUTSIDE this project.
Writes compact aggregate JSON files to data/aggregates/.
Raw .zst/.jsonl data is never copied into this project.

Parsing runs in parallel with concurrent.futures.ProcessPoolExecutor.

Outputs
  meta.json               provenance + exact dataset counts
  teams.json              per-team scouting profiles
  utility_heatmaps.json   Blueprint 1: utility placement density grids + zones
  operator_profiles.json  Blueprint 2: Operator tendency & sniper profiler
  scouting_insights.json  anti-strat + self-scouting insights for Cloud9 / Cloud9 GC

Usage: python pipeline/extract_valorant.py [--data-dir PATH] [--workers 6]
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import os
import sys
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

try:
    import zstandard
except ImportError:  # pragma: no cover
    zstandard = None
    sys.exit("zstandard is required: pip install zstandard")

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / "data" / "aggregates"
C9_ID = "79"       # Cloud9 (VCT Americas)
C9GC_ID = "3429"   # Cloud9 GC (Game Changers NA)
GRID_SIZE = 24     # density grid resolution (GRID_SIZE x GRID_SIZE over map bounds)

# ---------------------------------------------------------------- ability taxonomy
# category priority follows the Category 1 blueprint order.
ABILITY_CATEGORY = {}
for abil in ["trapwire", "cyber-cage", "alarmbot", "turret", "nanoswarm",
          "razorvine", "shear", "trademark", "sonic-sensor", "gravnet",
          "barrier-mesh", "slow-orb", "barrier-orb", "rendezvous"]:
    ABILITY_CATEGORY[abil] = "placeable"
for abil in ["recon-bolt", "owl-drone", "haunt", "prowler", "trailblazer", "wingman",
          "seekers", "stealth-drone", "spycam", "seize"]:
    ABILITY_CATEGORY[abil] = "recon"
for abil in ["dark-cover", "poison-cloud", "toxic-screen", "nebula-dissipate", "sky-smoke",
          "cloudburst", "cove", "cascade", "ruse", "fast-lane", "blaze"]:
    ABILITY_CATEGORY[abil] = "smoke"
for abil in ["snake-bite", "incendiary", "paint-shells", "shock-bolt", "frag-ment", "mosh-pit",
          "hot-hands", "aftershock", "storm-surge", "gravity-well", "zero-point", "fault-line",
          "relay-bolt", "stim-beacon", "meddle", "undercut", "null-cmd", "nova-pulse",
          "orbital-strike", "guided-salvo"]:
    ABILITY_CATEGORY[abil] = "stall_molly"
for abil in ["flashpoint", "curveball", "guiding-light", "blindside", "paranoia",
          "dizzy", "arc-rose"]:
    ABILITY_CATEGORY[abil] = "flash"
ABILITY_AGENT = {
    "trapwire": "cypher", "cyber-cage": "cypher", "spycam": "cypher", "neural-theft": "cypher",
    "alarmbot": "killjoy", "turret": "killjoy", "nanoswarm": "killjoy", "lockdown": "killjoy",
    "razorvine": "vyse", "shear": "vyse", "arc-rose": "vyse", "steel-garden": "vyse",
    "trademark": "chamber", "rendezvous": "chamber", "headhunter": "chamber", "tour-de-force": "chamber",
    "recon-bolt": "sova", "owl-drone": "sova", "shock-bolt": "sova", "hunter's-fury": "sova",
    "haunt": "fade", "prowler": "fade", "seize": "fade", "nightfall": "fade",
    "trailblazer": "skye", "guiding-light": "skye", "regrowth": "skye", "seekers": "skye",
    "wingman": "gekko", "dizzy": "gekko", "mosh-pit": "gekko", "thrash": "gekko",
    "dark-cover": "omen", "paranoia": "omen", "shrouded-step": "omen", "from-the-shadows": "omen",
    "poison-cloud": "viper", "toxic-screen": "viper", "snake-bite": "viper", "viper's-pit": "viper",
    "nebula-dissipate": "astra", "gravity-well": "astra", "nova-pulse": "astra", "stars": "astra",
    "astral-form/cosmic-divide": "astra",
    "sky-smoke": "brimstone", "incendiary": "brimstone", "stim-beacon": "brimstone", "orbital-strike": "brimstone",
    "cloudburst": "jett", "tailwind": "jett", "updraft": "jett", "blade-storm": "jett",
    "ruse": "clove", "meddle": "clove", "pick-me-up": "clove", "not-dead-yet": "clove",
    "cove": "harbor", "cascade": "harbor", "high-tide": "harbor", "reckoning": "harbor",
    "slow-orb": "sage", "barrier-orb": "sage", "healing-orb": "sage", "resurrection": "sage",
    "sonic-sensor": "deadlock", "gravnet": "deadlock", "barrier-mesh": "deadlock", "annihilation": "deadlock",
    "flashpoint": "breach", "fault-line": "breach", "aftershock": "breach", "rolling-thunder": "breach",
    "curveball": "phoenix", "hot-hands": "phoenix", "blaze": "phoenix", "run-it-back": "phoenix",
    "flash-drive": "kay/o", "frag-ment": "kay/o", "zero-point": "kay/o", "null-cmd": "kay/o",
    "paint-shells": "raze", "blast-pack": "raze", "boom-bot": "raze", "showstopper": "raze",
    "blindside": "yoru", "fakeout": "yoru", "gatecrash": "yoru", "dimensional-drift": "yoru",
    "special-delivery": "tejo", "stealth-drone": "tejo", "guided-salvo": "tejo", "armageddon": "tejo",
    "relay-bolt": "waylay",
}
CATEGORY_ORDER = ["placeable", "recon", "smoke", "stall_molly", "flash"]
THREE_SITE_MAPS = {"haven", "lotus"}


# ---------------------------------------------------------------- helpers
def read_csv(path):
    with open(path, newline="", encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    return rows


def rnd(x, n=4):
    if x is None:
        return None
    if isinstance(x, float) and (math.isnan(x) or math.isinf(x)):
        return None
    return round(float(x), n)


def rate(k, n, nd=4):
    return rnd(k / n, nd) if n else None


def mean(xs, nd=2):
    xs = [x for x in xs if x is not None]
    return rnd(sum(xs) / len(xs), nd) if xs else None


def median(xs, nd=2):
    xs = sorted(x for x in xs if x is not None)
    if not xs:
        return None
    m = len(xs) // 2
    return rnd(xs[m] if len(xs) % 2 else (xs[m - 1] + xs[m]) / 2, nd)


def wilson(k, n, z=1.96):
    if not n:
        return [None, None]
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return [rnd(max(0.0, c - h)), rnd(min(1.0, c + h))]


def parse_ts(s):
    # '2025-01-16T22:10:22.943Z' -> seconds
    try:
        hh = int(s[11:13]); mm = int(s[14:16]); ss = float(s[17:-1] if s.endswith("Z") else s[17:])
        days = int(s[8:10])
        return days * 86400 + hh * 3600 + mm * 60 + ss
    except Exception:
        return None


def region_of(event):
    return (event or "").split(" - ")[0].strip()


def buy_type(round_no, team_loadout):
    if round_no in (1, 13):
        return "pistol"
    if team_loadout is None:
        return "unknown"
    if team_loadout < 5000:
        return "eco"
    if team_loadout < 10000:
        return "semi_buy"
    if team_loadout < 20000:
        return "half_buy"
    return "full_buy"


def half_of(round_no):
    if round_no <= 12:
        return "H1"
    if round_no <= 24:
        return "H2"
    return "OT"


def phase_of(iv, ts):
    if not iv or not ts:
        return None
    if iv.get("freeze_end") and ts < iv["freeze_end"]:
        return "buy"
    if iv.get("won") and ts > iv["won"]:
        return "post"
    return "live"


def locate_round(intervals, ts):
    """Assign a cast that GRID did not report (usually buy-phase signature casts) to a round by time."""
    if not ts or not intervals:
        return None, None
    for iv in intervals:
        start = iv.get("start")
        end = iv.get("end") or iv.get("won")
        if start and ts >= start and (end is None or ts <= end):
            return iv["round"], phase_of(iv, ts)
    # between rounds: attribute to the next round's buy phase
    for iv in intervals:
        if iv.get("start") and ts < iv["start"]:
            return iv["round"], "buy"
    return intervals[-1]["round"], "post"


# ---------------------------------------------------------------- per-series parsing
def parse_series(args):
    data_dir, row = args
    data_dir = Path(data_dir)
    sid = row["series_id"]
    games = {}
    order = []
    info = {"format": None, "sessions": 0, "valid": None, "series_winner": None}

    def get_game(game_key):
        if game_key not in games:
            games[game_key] = {"id": game_key, "session": info["sessions"], "seq": None, "map": None, "bounds": None,
                          "patch": None, "started_at": None, "teams": {}, "rounds": {}, "winner": None,
                          "cur_round": None, "ability_events": {},
                          "intervals": [], "active_iv": None}
            order.append(game_key)
        return games[game_key]

    def get_round(g, round_no):
        if round_no not in g["rounds"]:
            g["rounds"][round_no] = {"n": round_no, "sides": {}, "start_ts": None, "freeze_end_ts": None,
                               "buy": {}, "winner": None, "win_type": None, "kills": [],
                               "plants": [], "end_ts": None}
        return g["rounds"][round_no]

    with zstandard.open(data_dir / row["file"], "rt", encoding="utf-8") as fh:
        for line in fh:
            env = json.loads(line)
            ts = env.get("occurredAt")
            for e in env.get("events", []):
                t = e["type"]
                if t == "grid-started-feed":
                    info["sessions"] += 1
                    continue
                # replay sessions (series replayed days later) are parsed too; build() keeps only
                # games listed in meta/games.csv, which identifies the official session.
                if t == "tournament-started-series":
                    info["format"] = e.get("target", {}).get("state", {}).get("format")
                    continue
                if t == "team-won-series":
                    info["series_winner"] = e["actor"]["id"]
                ss = e.get("seriesState") or {}
                if t == "tournament-ended-series":
                    info["valid"] = ss.get("valid", info["valid"])
                    info["format"] = ss.get("format") or info["format"]

                gids = [g.get("id") for g in ss.get("games", []) or [] if g.get("id")]
                for g in ss.get("games", []) or []:
                    gid = g.get("id")
                    if not gid:
                        continue
                    gg = get_game(gid)
                    if g.get("sequenceNumber") is not None:
                        gg["seq"] = g["sequenceNumber"]
                    mp = g.get("map") or {}
                    if mp.get("name"):
                        gg["map"] = mp["name"]
                    if mp.get("bounds"):
                        gg["bounds"] = mp["bounds"]
                    tv = (g.get("titleVersion") or {}).get("name")
                    if tv:
                        gg["patch"] = tv
                    for tm in g.get("teams", []) or []:
                        rec = gg["teams"].setdefault(tm["id"], {"id": tm["id"], "name": None, "players": {}})
                        if tm.get("name"):
                            rec["name"] = tm["name"]
                        for p in tm.get("players", []) or []:
                            pr = rec["players"].setdefault(p["id"], {"id": p["id"], "name": None, "agent": None})
                            if p.get("name"):
                                pr["name"] = p["name"]
                            ch = p.get("character")
                            if isinstance(ch, dict) and ch.get("name"):
                                pr["agent"] = ch["name"]
                gid = gids[-1] if gids else None
                if t == "game-started-round" and e.get("actor", {}).get("type") == "game":
                    gid = e["actor"]["id"]
                elif t == "series-started-game":
                    gid = e.get("target", {}).get("id") or gid

                if t == "series-started-game":
                    gid2 = e.get("target", {}).get("id")
                    if gid2:
                        get_game(gid2)["started_at"] = ts
                    continue
                if gid is None or gid not in games:
                    continue
                gg = games[gid]

                # current round from segments
                rn = None
                for g in ss.get("games", []) or []:
                    if g.get("id") == gid:
                        for s in g.get("segments", []) or []:
                            if s.get("type") == "round" and s.get("sequenceNumber") is not None:
                                rn = s["sequenceNumber"]
                if t in ("game-started-round",):
                    try:
                        rn = int(e["target"]["id"].split("-")[-1])
                    except Exception:
                        pass
                    gg["cur_round"] = rn
                    rr = get_round(gg, rn)
                    rr["start_ts"] = ts
                    iv = {"round": rn, "start": ts, "freeze_end": None, "won": None, "end": None}
                    gg["intervals"].append(iv)
                    gg["active_iv"] = iv
                    for tm in e.get("target", {}).get("state", {}).get("teams", []) or []:
                        if tm.get("side"):
                            rr["sides"][tm["id"]] = tm["side"]
                    continue
                if rn is None:
                    rn = gg["cur_round"]

                if t == "round-ended-freezetime":
                    iv = gg.get("active_iv")
                    if iv is not None:
                        rn = iv["round"]
                        iv["freeze_end"] = ts
                if t == "round-ended-freezetime" and rn is not None:
                    rr = get_round(gg, rn)
                    rr["freeze_end_ts"] = ts
                    for g in ss.get("games", []) or []:
                        if g.get("id") != gid:
                            continue
                        for tm in g.get("teams", []) or []:
                            players = {}
                            for p in tm.get("players", []) or []:
                                items = [i.get("id") for i in (p.get("inventory") or {}).get("items", []) or []]
                                pos = p.get("position") or {}
                                players[p["id"]] = {"lv": p.get("loadoutValue"), "money": p.get("money"),
                                                    "items": items, "x": pos.get("x"), "y": pos.get("y"),
                                                    "agent": (p.get("character") or {}).get("name"),
                                                    "armor": p.get("currentArmor")}
                                if tm["id"] in gg["teams"] and p["id"] in gg["teams"][tm["id"]]["players"]:
                                    if p.get("name"):
                                        gg["teams"][tm["id"]]["players"][p["id"]]["name"] = p["name"]
                            rr["buy"][tm["id"]] = {"lv": tm.get("loadoutValue"), "money": tm.get("money"),
                                                   "players": players}
                            if tm.get("side") in ("attacker", "defender"):
                                rr["sides"].setdefault(tm["id"], tm["side"])
                elif t == "team-won-round":
                    try:
                        wr = int(e["target"]["id"].split("-")[-1])
                    except Exception:
                        wr = rn
                    if wr is None:
                        continue
                    rr = get_round(gg, wr)
                    rr["winner"] = e["actor"]["id"]
                    rr["win_type"] = ((e["actor"].get("stateDelta") or {}).get("round") or {}).get("winType")
                    iv = gg.get("active_iv")
                    if iv is not None and iv["round"] == wr:
                        iv["won"] = ts
                elif t == "game-ended-round":
                    try:
                        er = int(e["target"]["id"].split("-")[-1])
                    except Exception:
                        er = None
                    iv = gg.get("active_iv")
                    if iv is not None and (er is None or iv["round"] == er):
                        iv["end"] = ts
                    if er is not None:
                        get_round(gg, er)["end_ts"] = ts
                elif t == "team-won-game":
                    gg["winner"] = e["actor"]["id"]
                elif t == "player-killed-player" and rn is not None:
                    rr = get_round(gg, rn)
                    killer = e["actor"]; v = e["target"]
                    ast = killer.get("state", {}) or {}
                    vst = v.get("state", {}) or {}
                    wk = ((killer.get("stateDelta") or {}).get("game") or {}).get("weaponKills") or {}
                    weapon = next(iter(wk), None)
                    kp = (ast.get("game") or {}).get("position") or {}
                    vp = (vst.get("game") or {}).get("position") or {}
                    rr["kills"].append({"ts": ts, "killer": killer.get("id"), "kteam": ast.get("teamId"),
                                        "victim": v.get("id"), "vteam": vst.get("teamId"), "weapon": weapon,
                                        "kx": kp.get("x"), "ky": kp.get("y"), "vx": vp.get("x"), "vy": vp.get("y")})
                elif t == "player-completed-plantBomb" and rn is not None:
                    rr = get_round(gg, rn)
                    planter = e["actor"]
                    pos = ((planter.get("state") or {}).get("game") or {}).get("position") or {}
                    rr["plants"].append({"team": (planter.get("state") or {}).get("teamId"), "x": pos.get("x"),
                                         "y": pos.get("y"), "ts": ts})
                elif t == "player-used-ability":
                    st = e["actor"].get("state", {}) or {}
                    pos = (st.get("game") or {}).get("position") or {}
                    gg["ability_events"][e["id"]] = {"round": (gg["active_iv"] or {}).get("round", rn), "ts": ts, "player": e["actor"]["id"],
                                                     "team": st.get("teamId"), "side": st.get("side"),
                                                     "ability": e["target"].get("id"),
                                                     "x": pos.get("x"), "y": pos.get("y")}

    # supplements
    casts = []
    supp_count = 0
    matched = set()
    supp_rel = row.get("ability_supplement")
    if isinstance(supp_rel, str) and supp_rel and (data_dir / supp_rel).exists():
        with zstandard.open(data_dir / supp_rel, "rt", encoding="utf-8") as fh:
            for line in fh:
                d = json.loads(line)
                supp_count += 1
                gid = d.get("game_id")
                if d.get("grid_event_id"):
                    matched.add((gid, d["grid_event_id"]))
                if gid not in games:
                    continue
                gg = games[gid]
                ge = gg["ability_events"].get(d.get("grid_event_id")) if d.get("grid_event_id") else None
                pos = None
                src = None
                if d.get("quality") == "ok" and d.get("interpolated"):
                    pos = d["interpolated"]["position"]; src = "supp"
                else:
                    fb, fa = d.get("frame_before"), d.get("frame_after")
                    cands = [f for f in (fb, fa) if f and f.get("position")]
                    if cands:
                        pos = min(cands, key=lambda f: abs(f.get("offset_ms") or 0))["position"]; src = "supp_frame"
                    elif d.get("interpolated"):
                        pos = d["interpolated"]["position"]; src = "supp"
                if pos is None and ge and ge.get("x") is not None:
                    pos = {"x": ge["x"], "y": ge["y"]}; src = "grid"
                if pos is None:
                    continue
                ability = d.get("ability") or (ge or {}).get("ability")
                rnd_ = (ge or {}).get("round")
                phase = None
                if rnd_ is None:
                    rnd_, phase = locate_round(gg["intervals"], d.get("occurred_at"))
                elif ge and ge.get("ts"):
                    iv = next((i for i in gg["intervals"] if i["round"] == rnd_), None)
                    phase = phase_of(iv, ge["ts"]) if iv else None
                casts.append({"gid": gid, "round": rnd_, "phase": phase, "player": d.get("player_id"),
                              "team": (ge or {}).get("team"), "side": (ge or {}).get("side"),
                              "ability": ability, "x": pos["x"], "y": pos["y"], "in_grid": bool(d.get("in_grid")),
                              "src": src})
    # GRID ability events not present in the supplement (fallback positions)
    # matched = supplement rows that reference a GRID event (collected during the single supplement pass)
    for gid, gg in games.items():
        for eid, ge in gg["ability_events"].items():
            if (gid, eid) in matched or ge.get("x") is None:
                continue
            iv = next((i for i in gg["intervals"] if i["round"] == ge["round"]), None)
            casts.append({"gid": gid, "round": ge["round"], "phase": phase_of(iv, ge.get("ts")) if iv else None,
                          "player": ge["player"], "team": ge["team"],
                          "side": ge["side"], "ability": ge["ability"], "x": ge["x"], "y": ge["y"],
                          "in_grid": True, "src": "grid_only"})

    out_games = []
    for gid in order:
        gg = games[gid]
        rounds = []
        for rn in sorted(gg["rounds"]):
            rr = gg["rounds"][rn]
            if rr["winner"] is None and not rr["buy"]:
                continue
            rounds.append(rr)
        gg["rounds_list"] = rounds
        gg.pop("rounds")
        gg.pop("ability_events")
        out_games.append(gg)
    return {"series_id": sid, "row": row, "info": info, "games": out_games, "casts": casts,
            "supp_count": supp_count}


# ---------------------------------------------------------------- main aggregation
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", default=os.environ.get("STL_DATA_DIR", str(ROOT.parent / "grid-data")))
    ap.add_argument("--workers", type=int, default=6)
    args = ap.parse_args()
    data_dir = Path(args.data_dir).resolve()
    if not (data_dir / "val" / "series.csv").exists():
        sys.exit(f"GRID data not found at {data_dir}")
    if ROOT in data_dir.parents or data_dir == ROOT:
        sys.exit("Refusing to read GRID data from inside the project directory (license hygiene).")

    idx = read_csv(data_dir / "val" / "series.csv")
    meta_games = [r for r in read_csv(data_dir / "meta" / "games.csv") if r["title"] == "val"]
    mg = {}
    for r in meta_games:
        mg.setdefault(r["game_id"], r)
    t0 = datetime.now()
    results = []
    with ProcessPoolExecutor(max_workers=args.workers) as ex:
        for res in ex.map(parse_series, [(str(data_dir), r) for r in idx], chunksize=4):
            results.append(res)
    print(f"parsed {len(results)} series in {(datetime.now() - t0).total_seconds():.0f}s with {args.workers} workers")

    build(results, idx, mg)


def build(results, idx, mg):
    quality = Counter()
    team_names = {}
    player_names = {}
    # ---------------- flatten into map (game) records and round records
    official_games = set(mg.keys())
    maprecs = []   # one per played map
    rounds = []    # one per round, holds both teams' perspective info
    casts_all = []
    plants_by_map = defaultdict(list)
    bounds_by_map = {}
    series_info = {}
    supp_total = 0
    cast_src = Counter()

    for res in results:
        sid = res["series_id"]
        row = res["row"]
        supp_total += res["supp_count"]
        sinfo = {"series_id": sid, "event": row["event"], "stage": row["stage"], "region": region_of(row["event"]),
                 "circuit": "Game Changers" if row["event"].startswith("Game Changers") else
                            ("International" if row["event"].startswith("VALORANT") else "VCT"),
                 "date": row["scheduled_start"], "format": res["info"]["format"], "maps": [],
                 "series_winner": res["info"]["series_winner"]}
        series_info[sid] = sinfo
        game_round_index = {}
        for gg in res["games"]:
            m = mg.get(gg["id"])
            if m:
                gg["map"] = m["map"] or gg["map"]
                gg["patch"] = m["patch"] or gg["patch"]
                gg["started_at"] = m["started_at"] or gg["started_at"]
            if gg["map"] and gg["bounds"]:
                bounds_by_map.setdefault(gg["map"], gg["bounds"])
            for tid, tm in gg["teams"].items():
                if tm["name"]:
                    team_names[tid] = tm["name"]
                for pid, p in tm["players"].items():
                    if p["name"]:
                        player_names[pid] = p["name"]
            if m and m.get("winner_team_id"):
                gg["winner"] = m["winner_team_id"]
            rl = gg["rounds_list"]
            valid_rounds = [r for r in rl if r["winner"] is not None]
            if gg["id"] not in mg:
                # restarted/remake map fragments that GRID did not keep as official games
                quality["unofficial_map_fragments_excluded"] += 1
                continue
            if not valid_rounds:
                quality["maps_without_rounds"] += 1
                continue
            if len(valid_rounds) > 30:
                quality["maps_with_over_30_rounds_possible_merged_maps"] += 1
            tids = list(gg["teams"].keys())
            if len(tids) != 2:
                quality["maps_not_two_teams"] += 1
                continue
            scores = Counter(r["winner"] for r in valid_rounds)
            mr = {"series_id": sid, "game_id": gg["id"], "map_number": int(m["game_number"]) if m and m["game_number"] else gg["seq"],
                  "map": gg["map"], "patch": gg["patch"], "date": gg["started_at"] or row["scheduled_start"],
                  "event": row["event"], "circuit": sinfo["circuit"], "teams": tids,
                  "winner": gg["winner"], "scores": {t: scores.get(t, 0) for t in tids},
                  "rounds": len(valid_rounds),
                  "session_valid": (m["session_valid"] == "True") if m else None,
                  "agents": {t: sorted({p["agent"] for p in gg["teams"][t]["players"].values() if p["agent"]}) for t in tids},
                  "players": {t: list(gg["teams"][t]["players"].keys()) for t in tids}}
            maprecs.append(mr)
            sinfo["maps"].append(gg["id"])
            for rr in valid_rounds:
                rn = rr["n"]
                sides = dict(rr["sides"])
                if len(sides) < 2:
                    quality["rounds_missing_side"] += 1
                freeze = parse_ts(rr["freeze_end_ts"]) if rr["freeze_end_ts"] else None
                kills = sorted(rr["kills"], key=lambda kl: kl["ts"])
                # elapsed seconds since barrier drop, from wall clock
                for k in kills:
                    kt = parse_ts(k["ts"])
                    k["elapsed"] = (kt - freeze) if (kt is not None and freeze is not None) else None
                enemy_kills = [kl for kl in kills if kl["kteam"] and kl["vteam"] and kl["kteam"] != kl["vteam"]]
                fk = enemy_kills[0] if enemy_kills else None
                teams_r = {}
                for tid in tids:
                    b = rr["buy"].get(tid, {})
                    pls = b.get("players", {})
                    op_players = [pid for pid, p in pls.items() if "operator" in (p.get("items") or [])]
                    lv = b.get("lv")
                    if lv is None and pls:
                        lv = sum((p.get("lv") or 0) for p in pls.values())
                    teams_r[tid] = {
                        "side": sides.get(tid), "lv": lv, "buy": buy_type(rn, lv),
                        "op_players": op_players,
                        "players": {pid: {"lv": p.get("lv"), "items": p.get("items"), "agent": p.get("agent"),
                                          "x": p.get("x"), "y": p.get("y")} for pid, p in pls.items()},
                        "won": rr["winner"] == tid,
                    }
                    if not pls:
                        quality["team_rounds_missing_buy_snapshot"] += 1
                rec = {"series_id": sid, "game_id": gg["id"], "map": gg["map"], "patch": gg["patch"],
                       "round": rn, "half": half_of(rn), "teams": teams_r, "winner": rr["winner"],
                       "win_type": rr["win_type"], "first_kill": fk, "plants": rr["plants"],
                       "kills": enemy_kills, "circuit": sinfo["circuit"]}
                rounds.append(rec)
                game_round_index[(gg["id"], rn)] = rec
                for pl in rr["plants"]:
                    if pl["x"] is not None:
                        plants_by_map[gg["map"]].append((pl["x"], pl["y"]))
        # casts
        gmap = {gg["id"]: gg for gg in res["games"]}
        for c in res["casts"]:
            gg = gmap.get(c["gid"])
            if gg is None or gg["id"] not in official_games:
                continue
            cast_src[c["src"]] += 1
            rr = game_round_index.get((c["gid"], c["round"]))
            team = c["team"]
            side = None
            if rr and team in rr["teams"]:
                side = rr["teams"][team]["side"]
            if side is None and c["side"] in ("attacker", "defender"):
                side = c["side"]
            agent = None
            if team in gg["teams"] and c["player"] in gg["teams"][team]["players"]:
                agent = gg["teams"][team]["players"][c["player"]]["agent"]
            if team is None:
                for tid, tm in gg["teams"].items():
                    if c["player"] in tm["players"]:
                        team = tid
                        agent = tm["players"][c["player"]]["agent"]
            if rr is None:
                quality["casts_without_round"] += 1
            if team is None:
                for tid, tm in gg["teams"].items():
                    if c["player"] in tm["players"]:
                        team = tid
            if side is None and rr is not None and team in rr["teams"]:
                side = rr["teams"][team]["side"]
            if agent is None and team in gg["teams"] and c["player"] in gg["teams"][team]["players"]:
                agent = gg["teams"][team]["players"][c["player"]]["agent"]
            casts_all.append({"phase": c.get("phase"), "gid": c["gid"], "map": gg["map"], "patch": gg["patch"], "round": c["round"],
                              "player": c["player"], "team": team, "side": side, "agent": agent,
                              "ability": c["ability"], "x": c["x"], "y": c["y"], "series_id": sid,
                              "circuit": sinfo["circuit"]})

    print(f"maps={len(maprecs)} rounds={len(rounds)} casts={len(casts_all)} supp={supp_total}")
    aggregate(maprecs, rounds, casts_all, plants_by_map, bounds_by_map, series_info, team_names,
              player_names, quality, supp_total, cast_src, idx)


# ---------------------------------------------------------------- zones
def kmeans(points, k, iters=40):
    if len(points) < k:
        return [(p[0], p[1]) for p in points]
    # deterministic init: spread along x
    srt = sorted(points)
    cents = [srt[int((i + 0.5) * len(srt) / k)] for i in range(k)]
    for _ in range(iters):
        groups = [[] for _ in range(k)]
        for p in points:
            j = min(range(k), key=lambda i: (p[0] - cents[i][0]) ** 2 + (p[1] - cents[i][1]) ** 2)
            groups[j].append(p)
        new = []
        for i in range(k):
            if groups[i]:
                new.append((sum(p[0] for p in groups[i]) / len(groups[i]), sum(p[1] for p in groups[i]) / len(groups[i])))
            else:
                new.append(cents[i])
        if new == cents:
            break
        cents = new
    return cents


def build_zones(plants_by_map, bounds_by_map):
    zones = {}
    for mp, b in bounds_by_map.items():
        pts = plants_by_map.get(mp, [])
        k = 3 if mp in THREE_SITE_MAPS else 2
        cents = kmeans(pts, k) if pts else []
        # label sites alphabetically by centroid x then y for stability
        cents = sorted(cents, key=lambda c: (c[0], c[1]))
        zones[mp] = [{"zone": f"site_{chr(65 + i)}", "x": rnd(c[0], 1), "y": rnd(c[1], 1)} for i, c in enumerate(cents)]
    return zones


def zone_of(mp, x, y, zones, bounds_by_map):
    zs = zones.get(mp) or []
    if not zs or x is None:
        return None
    b = bounds_by_map[mp]
    diag = math.hypot(b["max"]["x"] - b["min"]["x"], b["max"]["y"] - b["min"]["y"])
    best = min(zs, key=lambda z: (x - z["x"]) ** 2 + (y - z["y"]) ** 2)
    d = math.hypot(x - best["x"], y - best["y"])
    return best["zone"] if d <= 0.22 * diag else "mid_other"


def cell_of(mp, x, y, bounds_by_map):
    b = bounds_by_map.get(mp)
    if not b or x is None:
        return None
    fx = (x - b["min"]["x"]) / (b["max"]["x"] - b["min"]["x"])
    fy = (y - b["min"]["y"]) / (b["max"]["y"] - b["min"]["y"])
    cx = min(GRID_SIZE - 1, max(0, int(fx * GRID_SIZE)))
    cy = min(GRID_SIZE - 1, max(0, int(fy * GRID_SIZE)))
    return cy * GRID_SIZE + cx


# ---------------------------------------------------------------- aggregation
def dump(name, obj):
    OUT.mkdir(parents=True, exist_ok=True)
    p = OUT / name
    with open(p, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, ensure_ascii=False, separators=(",", ":"))
    return p


def team_round_iter(rounds):
    for r in rounds:
        tids = list(r["teams"].keys())
        for tid in tids:
            opp = tids[1] if tid == tids[0] else tids[0]
            yield r, tid, opp


def aggregate(maprecs, rounds, casts, plants_by_map, bounds_by_map, series_info, team_names, player_names,
              quality, supp_total, cast_src, idx):
    zones = build_zones(plants_by_map, bounds_by_map)

    # rounds played per (team, map, side)
    rounds_played = Counter()
    player_rounds = Counter()
    for r, tid, opp in team_round_iter(rounds):
        side = r["teams"][tid]["side"]
        rounds_played[(tid, r["map"], side)] += 1
        for pid in r["teams"][tid]["players"]:
            player_rounds[(pid, r["map"], side)] += 1

    # ============================================================ teams.json
    teams = build_teams(maprecs, rounds, series_info, team_names, player_names)

    # ============================================================ utility_heatmaps.json
    util = build_utility(casts, rounds_played, player_rounds, zones, bounds_by_map,
                         team_names, player_names, quality)

    # ============================================================ operator_profiles.json
    ops = build_operator(rounds, team_names, player_names)

    # ============================================================ meta.json
    meta = build_meta(maprecs, rounds, casts, series_info, team_names, quality, supp_total, cast_src, idx,
                      bounds_by_map, zones)

    # ============================================================ scouting_insights.json
    insights = build_insights(teams, ops)

    dump("meta.json", meta); dump("teams.json", teams); dump("utility_heatmaps.json", util)
    dump("operator_profiles.json", ops); dump("scouting_insights.json", insights)
    c = meta["counts"]
    print(json.dumps(c))
    print("quality:", dict(quality))
    total = 0
    for p in sorted(OUT.glob("*.json")):
        total += p.stat().st_size
        print(f"{p.relative_to(ROOT)}  {p.stat().st_size / 1024:.1f} KB")
    print(f"total {total / 1024 / 1024:.2f} MB")


def build_meta(maprecs, rounds, casts, series_info, team_names, quality, supp_total, cast_src, idx,
               bounds_by_map, zones):
    patches = sorted({m["patch"] for m in maprecs if m["patch"]}, key=lambda s: [int(x) for x in s.split(".")])
    dates = sorted(s["date"] for s in series_info.values())
    played_series = {m["series_id"] for m in maprecs}
    cats = Counter(ABILITY_CATEGORY.get(c["ability"], "other") for c in casts)

    def focus(tid):
        ss = [s for s in series_info.values() if any(tid in map_by["teams"] for map_by in maprecs if map_by["series_id"] == s["series_id"])]
        ms = [m for m in maprecs if tid in m["teams"]]
        opps = Counter()
        for m in ms:
            for t in m["teams"]:
                if t != tid:
                    opps[t] += 1
        return {"team_id": tid, "name": team_names.get(tid), "series": len(ss), "maps": len(ms),
                "map_wins": sum(1 for m in ms if m["winner"] == tid),
                "series_wins": sum(1 for s in ss if s["series_winner"] == tid),
                "events": dict(Counter(s["event"] for s in ss).most_common()),
                "opponents_by_maps": [{"team_id": o, "name": team_names.get(o), "maps": k} for o, k in opps.most_common()]}

    return {
        "project": "Sightline",
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": {
            "repository": "https://github.com/cloud9esports/stl-hackathon-2026-grid-starter",
            "provider": "GRID series event feeds (c) GRID eSports GmbH and Riot Games, Inc.; ability supplements and metadata (c) 2026 Cloud9 Esports, Inc.",
            "license_note": "Proprietary hackathon data license. Raw feeds are never bundled; this folder holds only aggregates "
                            "(counts, rates, density grids). Organizers confirmed on the Devpost forum that derived data points may be shown in demos.",
        },
        "counts": {
            "val_series_in_index": len(idx),
            "val_series_with_played_maps": len(played_series),
            "maps_played": len(maprecs),
            "rounds_played": len(rounds),
            "ability_supplement_events": supp_total,
            "ability_casts_with_position": len(casts),
            "ability_casts_by_category": dict(cats),
            "cast_position_source": dict(cast_src),
            "teams": len({t for m in maprecs for t in m["teams"]}),
            "players": len({p for m in maprecs for t in m["teams"] for p in m["players"][t]}),
            "maps_in_invalid_sessions": sum(1 for m in maprecs if m["session_valid"] is False),
            "series_by_format": dict(Counter(s["format"] for s in series_info.values())),
            "series_by_circuit": dict(Counter(s["circuit"] for s in series_info.values())),
        },
        "patches": patches,
        "patch_range": [patches[0], patches[-1]] if patches else None,
        "date_range_utc": [dates[0], dates[-1]] if dates else None,
        "events": dict(Counter(s["event"] for s in series_info.values()).most_common()),
        "maps": {mp: sum(1 for m in maprecs if m["map"] == mp) for mp in sorted({m["map"] for m in maprecs if m["map"]})},
        "map_bounds": bounds_by_map,
        "site_zones": zones,
        "cloud9": focus(C9_ID),
        "cloud9_gc": focus(C9GC_ID),
        "data_quality": dict(quality),
        "definitions": {
            "buy_type": "pistol = rounds 1 and 13; otherwise by team loadout value at end of buy phase: eco < 5000, semi_buy < 10000, half_buy < 20000, full_buy >= 20000.",
            "operator_possession": "player inventory contains an Operator at the end of the buy phase (round-ended-freezetime snapshot).",
            "opening_duel": "first enemy kill of the round.",
            "first_contact_time": "seconds from barrier drop (end of buy phase) to the first enemy kill, using event wall-clock timestamps.",
            "utility_position": "caster position at cast time (supplement interpolated position; landing locations are not recorded in any feed).",
            "zones": "site zones are k-means centroids of real spike plant positions per map; a cast within 22% of the map diagonal of a centroid is assigned to that site, otherwise mid_other.",
            "grid": f"{GRID_SIZE}x{GRID_SIZE} density grid over GRID map bounds; cell index = cy*{GRID_SIZE}+cx, sparse [index, count] pairs.",
        },
    }


def build_teams(maprecs, rounds, series_info, team_names, player_names):
    by_team_maps = defaultdict(list)
    for m in maprecs:
        for t in m["teams"]:
            by_team_maps[t].append(m)
    by_team_rounds = defaultdict(list)
    for r, tid, opp in team_round_iter(rounds):
        by_team_rounds[tid].append((r, tid, opp))
    out = []
    for tid, ms in by_team_maps.items():
        rs = by_team_rounds[tid]
        sids = sorted({m["series_id"] for m in ms})
        series_wins = sum(1 for s in sids if series_info[s]["series_winner"] == tid)
        map_wins = sum(1 for m in ms if m["winner"] == tid)
        rw = sum(1 for r, t, o in rs if r["winner"] == t)

        def side_stats(side):
            sel = [(rd, tm) for rd, tm, _o in rs if rd["teams"][tm]["side"] == side]
            w = sum(1 for rd, tm in sel if rd["winner"] == tm)
            rr = sel
            return {"rounds": len(rr), "wins": w, "win_rate": rate(w, len(rr))}

        def buy_stats(bt, side=None):
            rr = [(rd, tm, op) for rd, tm, op in rs if rd["teams"][tm]["buy"] == bt and (side is None or rd["teams"][tm]["side"] == side)]
            w = sum(1 for rd, tm, _op in rr if rd["winner"] == tm)
            return {"rounds": len(rr), "wins": w, "win_rate": rate(w, len(rr))}

        # conversion vs opponent buy
        def matchup(own, opp_buys):
            rr = [(rd, tm, op) for rd, tm, op in rs if rd["teams"][tm]["buy"] == own and rd["teams"][op]["buy"] in opp_buys]
            w = sum(1 for rd, tm, _op in rr if rd["winner"] == tm)
            return {"rounds": len(rr), "wins": w, "win_rate": rate(w, len(rr))}

        maps_pool = {}
        for m in ms:
            d = maps_pool.setdefault(m["map"], {"maps": 0, "wins": 0, "atk_rounds": 0, "atk_wins": 0, "def_rounds": 0, "def_wins": 0})
            d["maps"] += 1
            d["wins"] += 1 if m["winner"] == tid else 0
        for r, t, o in rs:
            d = maps_pool.get(r["map"])
            if d is None:
                continue
            if r["teams"][t]["side"] == "attacker":
                d["atk_rounds"] += 1; d["atk_wins"] += r["winner"] == t
            elif r["teams"][t]["side"] == "defender":
                d["def_rounds"] += 1; d["def_wins"] += r["winner"] == t
        comps = defaultdict(lambda: defaultdict(lambda: [0, 0]))
        for m in ms:
            for t in m["teams"]:
                if t != tid:
                    continue
            comp = tuple(sorted(m["agents"].get(tid, [])))
            if len(comp) == 5:
                c = comps[m["map"]][comp]
                c[0] += 1
                c[1] += m["winner"] == tid
        agent_usage = Counter()
        for m in ms:
            for ag in m["agents"].get(tid, []):
                agent_usage[ag] += 1
        # operator
        op_rounds = [(r, t) for r, t, o in rs if r["teams"][t]["op_players"]]
        op_wins = sum(1 for r, t in op_rounds if r["winner"] == t)
        # pistols
        pistol = buy_stats("pistol")
        # opening duels
        fk_for = sum(1 for r, t, o in rs if r["first_kill"] and r["first_kill"]["kteam"] == t)
        fk_rounds = sum(1 for r, t, o in rs if r["first_kill"])
        fk_conv = [(r, t) for r, t, o in rs if r["first_kill"] and r["first_kill"]["kteam"] == t]
        fd_conv = [(r, t) for r, t, o in rs if r["first_kill"] and r["first_kill"]["vteam"] == t]
        plants = [(r, t) for r, t, o in rs if r["teams"][t]["side"] == "attacker"]
        planted = [(r, t) for r, t in plants if any(p["team"] == t for p in r["plants"])]
        postplant_w = sum(1 for r, t in planted if r["winner"] == t)
        # players
        pl = defaultdict(lambda: {"rounds": 0, "agents": Counter(), "op": 0, "kills": 0, "fk": 0, "fd": 0})
        for r, t, o in rs:
            for pid, p in r["teams"][t]["players"].items():
                d = pl[pid]
                d["rounds"] += 1
                if p.get("agent"):
                    d["agents"][p["agent"]] += 1
                if pid in r["teams"][t]["op_players"]:
                    d["op"] += 1
            for k in r["kills"]:
                if k["kteam"] == t and k["killer"] in pl:
                    pl[k["killer"]]["kills"] += 1
            fk = r["first_kill"]
            if fk:
                if fk["killer"] in pl and fk["kteam"] == t:
                    pl[fk["killer"]]["fk"] += 1
                if fk["victim"] in pl and fk["vteam"] == t:
                    pl[fk["victim"]]["fd"] += 1
        opps = defaultdict(lambda: [0, 0, 0, 0])  # maps, map wins, series set counted separately
        for m in ms:
            o = [t for t in m["teams"] if t != tid][0]
            opps[o][0] += 1
            opps[o][1] += m["winner"] == tid
        opp_series = defaultdict(set)
        opp_series_w = defaultdict(set)
        for m in ms:
            o = [t for t in m["teams"] if t != tid][0]
            opp_series[o].add(m["series_id"])
            if series_info[m["series_id"]]["series_winner"] == tid:
                opp_series_w[o].add(m["series_id"])
        circuits = Counter(series_info[s]["circuit"] for s in sids)
        out.append({
            "team_id": tid, "name": team_names.get(tid), "circuit": circuits.most_common(1)[0][0] if circuits else None,
            "events": dict(Counter(series_info[s]["event"] for s in sids).most_common()),
            "series": len(sids), "series_wins": series_wins, "series_win_rate": rate(series_wins, len(sids)),
            "maps": len(ms), "map_wins": map_wins, "map_win_rate": rate(map_wins, len(ms)),
            "rounds": len(rs), "round_wins": rw, "round_win_rate": rate(rw, len(rs)), "round_win_ci95": wilson(rw, len(rs)),
            "attack": side_stats("attacker"), "defense": side_stats("defender"),
            "pistol": pistol, "pistol_attack": buy_stats("pistol", "attacker"), "pistol_defense": buy_stats("pistol", "defender"),
            "eco": buy_stats("eco"), "semi_buy": buy_stats("semi_buy"), "half_buy": buy_stats("half_buy"), "full_buy": buy_stats("full_buy"),
            "eco_vs_full_buy": matchup("eco", {"full_buy"}),
            "full_buy_vs_eco_or_semi": matchup("full_buy", {"eco", "semi_buy"}),
            "anti_eco_conversion": matchup("full_buy", {"eco", "semi_buy", "pistol"}),
            "opening_duel": {"rounds_with_opening_kill": fk_rounds, "opening_kills": fk_for,
                             "opening_duel_win_rate": rate(fk_for, fk_rounds),
                             "round_win_rate_after_opening_kill": rate(sum(1 for r, t in fk_conv if r["winner"] == t), len(fk_conv)),
                             "round_win_rate_after_opening_death": rate(sum(1 for r, t in fd_conv if r["winner"] == t), len(fd_conv))},
            "attack_plants": {"attack_rounds": len(plants), "planted": len(planted), "plant_rate": rate(len(planted), len(plants)),
                              "post_plant_win_rate": rate(postplant_w, len(planted))},
            "operator": {"rounds_with_operator": len(op_rounds), "possession_rate": rate(len(op_rounds), len(rs)),
                         "round_win_rate_with_operator": rate(op_wins, len(op_rounds)),
                         "round_win_rate_without_operator": rate(rw - op_wins, len(rs) - len(op_rounds))},
            "map_pool": sorted([{"map": mp, "maps": d["maps"], "wins": d["wins"], "win_rate": rate(d["wins"], d["maps"]),
                                 "attack_rounds": d["atk_rounds"], "attack_win_rate": rate(d["atk_wins"], d["atk_rounds"]),
                                 "defense_rounds": d["def_rounds"], "defense_win_rate": rate(d["def_wins"], d["def_rounds"]),
                                 "signature_comps": [{"agents": list(c), "maps": v[0], "wins": v[1], "win_rate": rate(v[1], v[0])}
                                                     for c, v in sorted(comps[mp].items(), key=lambda kv: -kv[1][0])[:3]]}
                                for mp, d in maps_pool.items()], key=lambda x: -x["maps"]),
            "agent_usage": [{"agent": ag, "maps": k, "pick_rate_per_map": rate(k, len(ms))} for ag, k in agent_usage.most_common()],
            "players": sorted([{"player_id": pid, "name": player_names.get(pid), "rounds": d["rounds"],
                                "agents": dict(d["agents"].most_common(4)), "kills": d["kills"],
                                "kills_per_round": rate(d["kills"], d["rounds"], 3),
                                "opening_kills": d["fk"], "opening_deaths": d["fd"],
                                "operator_rounds": d["op"], "operator_possession_rate": rate(d["op"], d["rounds"])}
                               for pid, d in pl.items()], key=lambda x: -x["rounds"]),
            "opponents": sorted([{"team_id": o, "name": team_names.get(o), "maps": v[0], "map_wins": v[1],
                                  "series": len(opp_series[o]), "series_wins": len(opp_series_w[o])}
                                 for o, v in opps.items()], key=lambda x: -x["maps"]),
        })
    out.sort(key=lambda x: (-x["maps"], x["name"] or ""))
    return {"teams": out}


def build_utility(casts, rounds_played, player_rounds, zones, bounds_by_map,
                  team_names, player_names, quality):
    groups = {}
    ability_counts = Counter()
    for c in casts:
        cat = ABILITY_CATEGORY.get(c["ability"])
        if cat is None or c["team"] is None or c["map"] is None:
            continue
        cell = cell_of(c["map"], c["x"], c["y"], bounds_by_map)
        if cell is None:
            quality["utility_casts_outside_known_bounds"] += 1
            continue
        ability_counts[(cat, c["ability"])] += 1
        key = (c["team"], c["player"], c["agent"], c["map"], c["side"], c["patch"], c["ability"])
        g = groups.get(key)
        if g is None:
            g = groups[key] = {"cells": Counter(), "zones": Counter(), "rounds": set(), "casts": 0}
        g["cells"][cell] += 1
        g["zones"][zone_of(c["map"], c["x"], c["y"], zones, bounds_by_map)] += 1
        g["casts"] += 1
        if c["round"] is not None:
            g["rounds"].add((c["gid"], c["round"]))
    rows = []
    for key, g in groups.items():
        team, player, agent, mp, side, patch, ability = key
        rows.append([team, player, agent, mp, side, patch, ability, g["casts"], len(g["rounds"]),
                     sorted([ci, n] for ci, n in g["cells"].items()),
                     {z: n for z, n in g["zones"].items() if z}])
    rows.sort(key=lambda r: (str(r[3]), CATEGORY_ORDER.index(ABILITY_CATEGORY[r[6]]), str(r[0]), str(r[1])))
    # rounds denominators
    denom = defaultdict(dict)
    for (tid, mp, side), n in rounds_played.items():
        denom[tid].setdefault(mp, {})[side or "unknown"] = n
    pdenom = defaultdict(dict)
    for (pid, mp, side), n in player_rounds.items():
        pdenom[pid].setdefault(mp, {})[side or "unknown"] = n
    abilities = sorted({r[6] for r in rows}, key=lambda ab_name: (CATEGORY_ORDER.index(ABILITY_CATEGORY[ab_name]), -sum(v for (_c, ab), v in ability_counts.items() if ab == ab_name)))
    return {
        "description": "Blueprint 1 - Utility Placement & Ability Analysis. Each group row is one "
                       "(team, player, agent, map, side, patch, ability) slice; the UI filters and sums slices. "
                       "Positions are caster positions at cast time.",
        "category_priority": CATEGORY_ORDER,
        "abilities": [{"ability": a, "category": ABILITY_CATEGORY[a], "agent": ABILITY_AGENT.get(a),
                       "casts": sum(v for (_c, ab), v in ability_counts.items() if ab == a)} for a in abilities],
        "grid": {"size": GRID_SIZE, "indexing": "cell = cy*size + cx; cx along +x, cy along +y of GRID coordinates",
                 "bounds": bounds_by_map},
        "site_zones": zones,
        "columns": ["team_id", "player_id", "agent", "map", "side", "patch", "ability", "casts",
                    "rounds_with_cast", "cells", "zones"],
        "groups": rows,
        "rounds_played": {"team": denom, "player": pdenom},
        "rounds_played_note": "rounds_played.team[team][map][side] = rounds the team played on that side/map; use as Y in 'X/Y rounds'.",
        "names": {"teams": team_names, "players": player_names},
    }


def build_operator(rounds, team_names, player_names):
    # per team
    team_acc = defaultdict(lambda: {"rounds": 0, "op_rounds": 0, "op_wins": 0, "by_side": defaultdict(lambda: [0, 0, 0]),
                             "by_map": defaultdict(lambda: [0, 0, 0]), "by_buy": defaultdict(lambda: [0, 0]),
                             "by_half": defaultdict(lambda: [0, 0]), "holders": Counter(),
                             "holder_by_half": defaultdict(Counter), "holder_by_map": defaultdict(Counter),
                             "fk_with_op": 0, "fk_rounds_with_op": 0, "op_opening_kills": 0, "op_opening_deaths": 0,
                             "opening_by_holder": 0, "contact_times": [], "contact_times_noop": [],
                             "contact_dist": [], "def_contact_times": [], "def_early_contacts": 0, "def_contacts": 0,
                             "op_kills": 0, "kills": 0, "loadouts": []})
    player_acc = defaultdict(lambda: {"rounds": 0, "op_rounds": 0, "op_wins": 0, "team": Counter(), "by_side": defaultdict(lambda: [0, 0]),
                             "by_map": defaultdict(lambda: [0, 0]), "opening_kills": 0, "opening_deaths": 0,
                             "op_kills": 0, "contact_times": [], "contact_dist": [], "by_buy": Counter(),
                             "half_maps": defaultdict(set), "maps": set()})
    league = {"rounds": 0, "op_rounds": 0}
    buy_when_op = Counter()
    for r, tid, opp in team_round_iter(rounds):
        d = team_acc[tid]
        me = r["teams"][tid]
        side = me["side"]
        d["rounds"] += 1
        league["rounds"] += 1
        holders = me["op_players"]
        has_op = bool(holders)
        fk = r["first_kill"]
        if has_op:
            d["op_rounds"] += 1
            d["op_wins"] += r["winner"] == tid
            league["op_rounds"] += 1
            buy_when_op[me["buy"]] += 1
        for key, dct in ((side, d["by_side"]), (r["map"], d["by_map"]), (r["half"], d["by_half"])):
            dct[key][0] += 1
            dct[key][1] += has_op
            if len(dct[key]) > 2:
                dct[key][2] += has_op and r["winner"] == tid
        d["by_buy"][me["buy"]][0] += 1
        d["by_buy"][me["buy"]][1] += has_op
        for h in holders:
            d["holders"][h] += 1
            d["holder_by_half"][r["half"]][h] += 1
            d["holder_by_map"][r["map"]][h] += 1
        for pid in me["players"]:
            p = player_acc[pid]
            p["rounds"] += 1
            p["team"][tid] += 1
            p["maps"].add(r["game_id"])
            p["by_side"][side][0] += 1
            p["by_map"][r["map"]][0] += 1
            if pid in holders:
                p["op_rounds"] += 1
                p["op_wins"] += r["winner"] == tid
                p["by_side"][side][1] += 1
                p["by_map"][r["map"]][1] += 1
                p["by_buy"][me["buy"]] += 1
                p["half_maps"][r["game_id"]].add((r["half"], pid))
        for k in r["kills"]:
            if k["kteam"] == tid:
                d["kills"] += 1
                if k["weapon"] == "operator":
                    d["op_kills"] += 1
                    if k["killer"] in player_acc:
                        player_acc[k["killer"]]["op_kills"] += 1
        if fk:
            if has_op:
                d["fk_rounds_with_op"] += 1
                if fk["kteam"] == tid:
                    d["fk_with_op"] += 1
                if fk["elapsed"] is not None:
                    d["contact_times"].append(fk["elapsed"])
            else:
                if fk["elapsed"] is not None:
                    d["contact_times_noop"].append(fk["elapsed"])
            dist = None
            if None not in (fk["kx"], fk["ky"], fk["vx"], fk["vy"]):
                dist = math.hypot(fk["kx"] - fk["vx"], fk["ky"] - fk["vy"]) / 100.0  # metres
            if fk["killer"] in holders and fk["kteam"] == tid:
                d["op_opening_kills"] += 1
                player_acc[fk["killer"]]["opening_kills"] += 1
                if fk["elapsed"] is not None:
                    player_acc[fk["killer"]]["contact_times"].append(fk["elapsed"])
                if dist is not None:
                    d["contact_dist"].append(dist)
                    player_acc[fk["killer"]]["contact_dist"].append(dist)
            if fk["victim"] in holders and fk["vteam"] == tid:
                d["op_opening_deaths"] += 1
                player_acc[fk["victim"]]["opening_deaths"] += 1
            if side == "defender" and has_op and fk["elapsed"] is not None:
                d["def_contacts"] += 1
                d["def_early_contacts"] += fk["elapsed"] <= 20
                d["def_contact_times"].append(fk["elapsed"])

    def trip(v):
        return {"rounds": v[0], "op_rounds": v[1], "op_rate": rate(v[1], v[0]),
                "op_round_wins": v[2] if len(v) > 2 else None,
                "op_round_win_rate": rate(v[2], v[1]) if len(v) > 2 else None}

    teams_out = []
    for tid, d in team_acc.items():
        holders = d["holders"]
        total_h = sum(holders.values())
        # shifts: compare main holder in H1 vs H2 within same map, and across maps
        h1 = d["holder_by_half"].get("H1", Counter())
        h2 = d["holder_by_half"].get("H2", Counter())
        main_h1 = h1.most_common(1)[0][0] if h1 else None
        main_h2 = h2.most_common(1)[0][0] if h2 else None
        teams_out.append({
            "team_id": tid, "name": team_names.get(tid),
            "rounds": d["rounds"], "rounds_with_operator": d["op_rounds"], "possession_rate": rate(d["op_rounds"], d["rounds"]),
            "round_win_rate_with_operator": rate(d["op_wins"], d["op_rounds"]),
            "by_side": {k: trip(v) for k, v in d["by_side"].items() if k},
            "by_map": {k: trip(v) for k, v in sorted(d["by_map"].items(), key=lambda kv: -kv[1][0]) if k},
            "by_half": {k: trip(v) for k, v in d["by_half"].items()},
            "by_team_buy": {k: {"rounds": v[0], "op_rounds": v[1], "op_rate": rate(v[1], v[0])} for k, v in d["by_buy"].items()},
            "holders": [{"player_id": h, "name": player_names.get(h), "op_rounds": n, "share": rate(n, total_h)}
                        for h, n in holders.most_common()],
            "main_holder_first_half": {"player_id": main_h1, "name": player_names.get(main_h1), "op_rounds": h1.get(main_h1, 0)},
            "main_holder_second_half": {"player_id": main_h2, "name": player_names.get(main_h2), "op_rounds": h2.get(main_h2, 0)},
            "holder_shifts_between_halves": (main_h1 is not None and main_h2 is not None and main_h1 != main_h2),
            "holders_by_half": {hf: [{"player_id": h, "name": player_names.get(h), "op_rounds": n} for h, n in cnt.most_common()]
                                for hf, cnt in d["holder_by_half"].items()},
            "holders_by_map": {mp: [{"player_id": h, "name": player_names.get(h), "op_rounds": n} for h, n in cnt.most_common()]
                               for mp, cnt in d["holder_by_map"].items()},
            "opening_duels": {
                "op_rounds_with_opening_duel": d["fk_rounds_with_op"],
                "opening_duel_win_rate_in_op_rounds": rate(d["fk_with_op"], d["fk_rounds_with_op"]),
                "operator_holder_opening_kills": d["op_opening_kills"],
                "operator_holder_opening_deaths": d["op_opening_deaths"],
                "median_first_contact_s_op_rounds": median(d["contact_times"], 1),
                "median_first_contact_s_non_op_rounds": median(d["contact_times_noop"], 1),
                "median_operator_opening_kill_distance_m": median(d["contact_dist"], 1),
            },
            "defense_setup": {
                "def_op_rounds_with_contact": d["def_contacts"],
                "early_contact_rounds_first_20s": d["def_early_contacts"],
                "early_contact_share": rate(d["def_early_contacts"], d["def_contacts"]),
                "median_first_contact_s": median(d["def_contact_times"], 1),
                "label": (None if d["def_contacts"] < 5 else
                          ("aggressive" if d["def_early_contacts"] / d["def_contacts"] >= 0.5 else "passive")),
                "label_rule": "aggressive if >=50% of defensive Operator rounds have first contact within 20s of barrier drop (min 5 rounds).",
            },
            "operator_kills": d["op_kills"], "kills": d["kills"], "operator_kill_share": rate(d["op_kills"], d["kills"]),
        })
    teams_out.sort(key=lambda x: -x["rounds"])

    # holder shifts across maps per team: count maps whose main holder differs from the team's overall main holder
    for t in teams_out:
        overall = t["holders"][0]["player_id"] if t["holders"] else None
        diff = [mp for mp, hs in t["holders_by_map"].items() if hs and hs[0]["player_id"] != overall]
        t["maps_with_different_main_holder"] = diff
        t["overall_main_holder"] = {"player_id": overall, "name": player_names.get(overall)}

    players_out = []
    for pid, p in player_acc.items():
        if p["op_rounds"] == 0:
            continue
        players_out.append({
            "player_id": pid, "name": player_names.get(pid),
            "team_id": p["team"].most_common(1)[0][0], "team": team_names.get(p["team"].most_common(1)[0][0]),
            "rounds": p["rounds"], "operator_rounds": p["op_rounds"], "possession_rate": rate(p["op_rounds"], p["rounds"]),
            "round_win_rate_with_operator": rate(p["op_wins"], p["op_rounds"]),
            "by_side": {k: {"rounds": v[0], "op_rounds": v[1], "op_rate": rate(v[1], v[0])} for k, v in p["by_side"].items() if k},
            "by_map": {k: {"rounds": v[0], "op_rounds": v[1], "op_rate": rate(v[1], v[0])} for k, v in p["by_map"].items() if k},
            "by_team_buy": dict(p["by_buy"]),
            "operator_kills": p["op_kills"],
            "opening_kills_with_operator": p["opening_kills"], "opening_deaths_holding_operator": p["opening_deaths"],
            "median_opening_kill_time_s": median(p["contact_times"], 1),
            "median_opening_kill_distance_m": median(p["contact_dist"], 1),
        })
    players_out.sort(key=lambda x: -x["operator_rounds"])
    return {
        "description": "Blueprint 2 - Operator Tendency & Sniper Profiler. Possession = Operator in inventory at end of buy phase.",
        "league": {"team_rounds": league["rounds"], "team_rounds_with_operator": league["op_rounds"],
                   "possession_rate": rate(league["op_rounds"], league["rounds"]),
                   "operator_rounds_by_team_buy": dict(buy_when_op)},
        "teams": teams_out,
        "players": players_out,
    }


def build_insights(teams, ops):
    tidx = {t["team_id"]: t for t in teams["teams"]}
    oidx = {t["team_id"]: t for t in ops["teams"]}

    def pct(x):
        return None if x is None else f"{100 * x:.1f}%"

    def anti(focus_id):
        f = tidx.get(focus_id)
        if not f:
            return None
        out = {"focus": {"team_id": focus_id, "name": f["name"]}, "opponent_anti_strats": [], "self_scouting": []}
        for o in f["opponents"]:
            oid = o["team_id"]
            ot = tidx.get(oid)
            if not ot:
                continue
            recs = []
            # map pool: the best map for focus vs opponent: the highest opponent loss map with n>=3
            weak = [m for m in ot["map_pool"] if m["maps"] >= 3]
            if weak:
                w = min(weak, key=lambda m: (m["win_rate"], -m["maps"]))
                recs.append({"type": "map_pool", "map": w["map"],
                             "text": f"{ot['name']} won {w['wins']}/{w['maps']} maps on {w['map']} (their weakest map with 3+ plays).",
                             "n": w["maps"]})
            if ot["defense"]["rounds"] >= 20 and ot["attack"]["rounds"] >= 20:
                if ot["defense"]["win_rate"] < ot["attack"]["win_rate"]:
                    recs.append({"type": "side", "text": f"{ot['name']} has the lower round win rate on defense ({ot['defense']['wins']}/{ot['defense']['rounds']} rounds, {pct(ot['defense']['win_rate'])}) than attack ({ot['attack']['wins']}/{ot['attack']['rounds']}, {pct(ot['attack']['win_rate'])}).", "n": ot["defense"]["rounds"]})
                else:
                    recs.append({"type": "side", "text": f"{ot['name']} has the lower round win rate on attack ({ot['attack']['wins']}/{ot['attack']['rounds']} rounds, {pct(ot['attack']['win_rate'])}) than defense ({ot['defense']['wins']}/{ot['defense']['rounds']}, {pct(ot['defense']['win_rate'])}).", "n": ot["attack"]["rounds"]})
            if ot["pistol"]["rounds"] >= 6:
                recs.append({"type": "pistol", "text": f"{ot['name']} pistol rounds: {ot['pistol']['wins']}/{ot['pistol']['rounds']} won ({pct(ot['pistol']['win_rate'])}).", "n": ot["pistol"]["rounds"]})
            if ot["full_buy_vs_eco_or_semi"]["rounds"] >= 5 and ot["full_buy_vs_eco_or_semi"]["win_rate"] < 0.8:
                a = ot["full_buy_vs_eco_or_semi"]
                recs.append({"type": "anti_eco", "text": f"{ot['name']} converted only {a['wins']}/{a['rounds']} full-buy rounds vs eco/semi-buy ({pct(a['win_rate'])}); force/eco rounds can steal rounds.", "n": a["rounds"]})
            oo = oidx.get(oid)
            if oo and oo["rounds_with_operator"] >= 3:
                hs = oo["holders"][:2]
                recs.append({"type": "operator", "text": f"{ot['name']} had an Operator in {oo['rounds_with_operator']}/{oo['rounds']} rounds ({pct(oo['possession_rate'])}); main holder " +
                             ", ".join(f"{h['name']} ({h['op_rounds']})" for h in hs) +
                             (f"; defense setup looks {oo['defense_setup']['label']} ({oo['defense_setup']['early_contact_rounds_first_20s']}/{oo['defense_setup']['def_op_rounds_with_contact']} defensive Op rounds with first contact <=20s)" if oo['defense_setup']['label'] else "") + ".",
                             "n": oo["rounds_with_operator"]})
            od = ot["opening_duel"]
            if od["rounds_with_opening_kill"] >= 20:
                recs.append({"type": "opening_duel", "text": f"{ot['name']} wins {od['opening_kills']}/{od['rounds_with_opening_kill']} opening duels ({pct(od['opening_duel_win_rate'])}); after losing the opening duel they win {pct(od['round_win_rate_after_opening_death'])} of rounds.", "n": od["rounds_with_opening_kill"]})
            out["opponent_anti_strats"].append({
                "opponent_team_id": oid, "opponent": ot["name"],
                "head_to_head": {"maps": o["maps"], "map_wins": o["map_wins"], "series": o["series"], "series_wins": o["series_wins"]},
                "recommendations": recs})
        # self scouting
        ss = out["self_scouting"]
        for sd in ("attack", "defense"):
            ss.append({"type": "side", "text": f"{f['name']} {sd}: {f[sd]['wins']}/{f[sd]['rounds']} rounds ({pct(f[sd]['win_rate'])}).", "n": f[sd]["rounds"]})
        weak = [m for m in f["map_pool"] if m["maps"] >= 2]
        if weak:
            w = min(weak, key=lambda m: (m["win_rate"], -m["maps"]))
            ss.append({"type": "map_pool", "map": w["map"], "text": f"Weakest map: {w['map']} {w['wins']}/{w['maps']} maps won ({pct(w['win_rate'])}).", "n": w["maps"]})
        ss.append({"type": "pistol", "text": f"Pistol rounds: {f['pistol']['wins']}/{f['pistol']['rounds']} ({pct(f['pistol']['win_rate'])}); attack {f['pistol_attack']['wins']}/{f['pistol_attack']['rounds']}, defense {f['pistol_defense']['wins']}/{f['pistol_defense']['rounds']}.", "n": f["pistol"]["rounds"]})
        a = f["eco"]
        ss.append({"type": "eco", "text": f"Eco rounds: {a['wins']}/{a['rounds']} won ({pct(a['win_rate'])}).", "n": a["rounds"]})
        fo = oidx.get(focus_id)
        if fo:
            ss.append({"type": "operator", "text": f"Operator in {fo['rounds_with_operator']}/{fo['rounds']} rounds ({pct(fo['possession_rate'])}); holders " + ", ".join(f"{h['name']} {h['op_rounds']}" for h in fo["holders"][:3]) + ".", "n": fo["rounds"]})
        od = f["opening_duel"]
        ss.append({"type": "opening_duel", "text": f"Opening duels won {od['opening_kills']}/{od['rounds_with_opening_kill']} ({pct(od['opening_duel_win_rate'])}).", "n": od["rounds_with_opening_kill"]})
        ap = f["attack_plants"]
        ss.append({"type": "post_plant", "text": f"Plant rate {ap['planted']}/{ap['attack_rounds']} attack rounds ({pct(ap['plant_rate'])}); post-plant win rate {pct(ap['post_plant_win_rate'])}.", "n": ap["attack_rounds"]})
        return out

    return {"cloud9": anti(C9_ID), "cloud9_gc": anti(C9GC_ID),
            "notes": "Every insight cites exact counts from the GRID data. Small samples are descriptive only."}


if __name__ == "__main__":
    main()
