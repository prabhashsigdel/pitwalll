// TanStack Query hooks, one per endpoint. Keys start with the endpoint name so a
// round's data can be found / refetched together.

import { keepPreviousData, queryOptions, useQuery, type QueryClient } from "@tanstack/react-query";
import { getJson, postJson } from "./client";
import type {
  BestPlan,
  Battles, CircuitOdds, Circuits, Deg, Terrain, Meta, PredictionDetail, PredictionIndex, RaceHeader, RaceResult, RaceSummary, Replay, ResultSummary, Schedule, SeasonFindings, SeasonStats, SimOptions, Standings, Strategies, Traffic, WhatIf, WhatIfRequest,
} from "./types";

export function useMeta() {
  return useQuery({ queryKey: ["meta"], queryFn: ({ signal }) => getJson<Meta>("/meta", signal) });
}

export function useRaces() {
  return useQuery({ queryKey: ["races"], queryFn: ({ signal }) => getJson<RaceSummary[]>("/races", signal) });
}

// The four requests a race page opens with, as shared options so the race wheel can
// prefetch a race (and switch to it straight from the cache) before it navigates.
const raceQuery = (round: number) =>
  queryOptions({ queryKey: ["race", round], queryFn: ({ signal }) => getJson<RaceHeader>(`/races/${round}`, signal) });
const strategiesQuery = (round: number) =>
  queryOptions({ queryKey: ["strategies", round], queryFn: ({ signal }) => getJson<Strategies>(`/races/${round}/strategies`, signal) });
const replayQuery = (round: number) =>
  queryOptions({ queryKey: ["replay", round], queryFn: ({ signal }) => getJson<Replay>(`/races/${round}/replay`, signal) });
const degQuery = (round: number) =>
  queryOptions({
    queryKey: ["deg", round],
    queryFn: ({ signal }) => getJson<Deg>(`/races/${round}/deg`, signal),
    enabled: round > 0, // the landing page asks before it knows the latest round
  });

/** Loads a race page's opening data into the cache; resolves when it's in (or failed). */
export function prefetchRace(client: QueryClient, round: number): Promise<unknown> {
  return Promise.all([
    client.prefetchQuery(raceQuery(round)),
    client.prefetchQuery(strategiesQuery(round)),
    client.prefetchQuery(replayQuery(round)),
    client.prefetchQuery(degQuery(round)),
  ]);
}

export function useRace(round: number) {
  return useQuery(raceQuery(round));
}

export function useStrategies(round: number) {
  return useQuery(strategiesQuery(round));
}

export function useReplay(round: number) {
  return useQuery(replayQuery(round));
}

export function useDeg(round: number) {
  return useQuery(degQuery(round));
}

export interface BattleFilters {
  hideSc: boolean;
  hideOutliers: boolean;
}

export function useBattles(round: number, f: BattleFilters) {
  const qs = new URLSearchParams({ hide_sc: String(f.hideSc), hide_outliers: String(f.hideOutliers) });
  return useQuery({
    queryKey: ["battles", round, f.hideSc, f.hideOutliers],
    queryFn: ({ signal }) => getJson<Battles>(`/races/${round}/battles?${qs}`, signal),
    // Flipping a filter keeps the old list on screen until the new one arrives (no skeleton flash).
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === round ? keepPreviousData(prev) : undefined),
  });
}

export function useTraffic(round: number, driver: string | null, blocker: string | null) {
  const qs = new URLSearchParams({ driver: driver ?? "" });
  if (blocker) qs.set("blocker", blocker);
  return useQuery({
    queryKey: ["traffic", round, driver, blocker],
    queryFn: ({ signal }) => getJson<Traffic>(`/races/${round}/traffic?${qs}`, signal),
    enabled: driver !== null,
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === round ? keepPreviousData(prev) : undefined),
  });
}

// --- season ------------------------------------------------------------------------
export function useSchedule() {
  return useQuery({ queryKey: ["schedule"], queryFn: ({ signal }) => getJson<Schedule>("/schedule", signal) });
}

export function useResults() {
  return useQuery({ queryKey: ["results"], queryFn: ({ signal }) => getJson<ResultSummary[]>("/results", signal) });
}

export function useRaceResult(round: number) {
  return useQuery({
    queryKey: ["result", round],
    queryFn: ({ signal }) => getJson<RaceResult>(`/results/${round}`, signal),
  });
}

export function useSeasonStats() {
  return useQuery({ queryKey: ["season-stats"], queryFn: ({ signal }) => getJson<SeasonStats>("/season/stats", signal) });
}

export function useSeasonFindings() {
  return useQuery({ queryKey: ["season-findings"], queryFn: ({ signal }) => getJson<SeasonFindings>("/season/findings", signal) });
}

/** Track outlines change only when src/circuits.py is re-run, so they never go stale in a visit. */
export function useCircuits() {
  return useQuery({
    queryKey: ["circuits"],
    queryFn: ({ signal }) => getJson<Circuits>("/circuits", signal),
    staleTime: Infinity,
  });
}

/** Safety car history per circuit: changes only when src/sc_history.py runs. */
export function useCircuitOdds() {
  return useQuery({ queryKey: ["circuit-odds"], queryFn: ({ signal }) => getJson<CircuitOdds>("/circuit-odds", signal), staleTime: Infinity });
}

/** A round's map surroundings; a 404 (no OSM match for this venue) just means a plain plate. */
export function useTerrain(round: number) {
  return useQuery({
    queryKey: ["terrain", round],
    queryFn: ({ signal }) => getJson<Terrain>(`/circuits/${round}/terrain`, signal),
    staleTime: Infinity,
    retry: false,
  });
}

export function useStandings() {
  return useQuery({ queryKey: ["standings"], queryFn: ({ signal }) => getJson<Standings>("/standings", signal) });
}

// --- strategy simulator ------------------------------------------------------------
export function useSimOptions(round: number) {
  return useQuery({
    queryKey: ["sim-options", round],
    queryFn: ({ signal }) => getJson<SimOptions>(`/sim/options/${round}`, signal),
    enabled: round > 0,
  });
}

/** The fastest strategy the race model finds for a driver (a second or so the first time,
 *  then cached by the API until the database changes). */
export function useBestPlan(round: number, driver: string | null) {
  return useQuery({
    queryKey: ["sim-best", round, driver],
    queryFn: ({ signal }) => getJson<BestPlan>(`/sim/best/${round}/${driver}`, signal),
    enabled: round > 0 && driver !== null,
    retry: false,
    staleTime: Infinity,
  });
}

/** One what-if per distinct request (cached, so going back to a plan is instant). While
 *  the next run is in flight the previous result stays on screen. */
export function useWhatIf(req: WhatIfRequest | null) {
  return useQuery({
    queryKey: ["whatif", req],
    queryFn: ({ signal }) => postJson<WhatIf>("/sim/whatif", req, signal),
    enabled: req !== null,
    retry: false,
    placeholderData: (prev, prevQuery) => {
      const last = prevQuery?.queryKey[1] as WhatIfRequest | null | undefined;
      return last && req && last.round === req.round && last.driver === req.driver ? keepPreviousData(prev) : undefined;
    },
  });
}

// --- predictions -------------------------------------------------------------------
export function usePredictions() {
  return useQuery({ queryKey: ["predictions"], queryFn: ({ signal }) => getJson<PredictionIndex>("/predictions", signal) });
}

export function usePrediction(round: number) {
  return useQuery({
    queryKey: ["prediction", round],
    queryFn: ({ signal }) => getJson<PredictionDetail>(`/predictions/${round}`, signal),
    enabled: round > 0,
    placeholderData: keepPreviousData, // switching rounds keeps the last one on screen
  });
}
