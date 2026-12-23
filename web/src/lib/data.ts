"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { HeatChunk, HeatIndex, Meta, OperatorProfiles, Scouting, Team } from "./types";

const cache = new Map<string, Promise<unknown>>();

export function fetchJson<T>(url: string): Promise<T> {
  let p = cache.get(url) as Promise<T> | undefined;
  if (!p) {
    p = fetch(url).then((r) => {
      if (!r.ok) throw new Error("Failed to load " + url + ": HTTP " + r.status);
      return r.json() as Promise<T>;
    });
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}

export interface CoreData {
  meta: Meta;
  teams: Team[];
  ops: OperatorProfiles;
  scouting: Scouting;
  heatIndex: HeatIndex;
}

export function useCoreData() {
  const [data, setData] = useState<CoreData | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([
      fetchJson<Meta>("/data/meta.json"),
      fetchJson<{ teams: Team[] }>("/data/teams.json"),
      fetchJson<OperatorProfiles>("/data/operator_profiles.json"),
      fetchJson<Scouting>("/data/scouting_insights.json"),
      fetchJson<HeatIndex>("/data/heatmaps/index.json"),
    ])
      .then(([meta, teams, ops, scouting, heatIndex]) => {
        if (alive) setData({ meta, teams: teams.teams, ops, scouting, heatIndex });
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, []);
  return { data, error };
}

export function useHeatChunk(map: string | null) {
  const [chunk, setChunk] = useState<HeatChunk | null>(null);
  const [loading, setLoading] = useState(false);
  const [ms, setMs] = useState<number | null>(null);
  const req = useRef(0);
  useEffect(() => {
    if (!map) return;
    const id = ++req.current;
    const t0 = performance.now();
    fetchJson<HeatChunk>("/data/heatmaps/" + map + ".json")
      .then((c) => {
        if (id !== req.current) return;
        setChunk(c);
        setMs(performance.now() - t0);
        setLoading(false);
      })
      .catch(() => id === req.current && setLoading(false));
  }, [map]);
  const prefetch = useCallback((m: string) => {
    fetchJson("/data/heatmaps/" + m + ".json").catch(() => undefined);
  }, []);
  const current = chunk && chunk.map === map ? chunk : null;
  return { chunk: current, loading: loading || (!!map && !current), ms, prefetch };
}
