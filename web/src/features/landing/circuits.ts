// Where each circuit sits, keyed by the schedule's FastF1 `location`. Only the globe needs this,
// so it lives here rather than in the API.

import type { ScheduleRound } from "../../api/types";

export const CIRCUIT_COORDS: Record<string, { lat: number; lng: number }> = {
  Melbourne: { lat: -37.8497, lng: 144.968 },
  Shanghai: { lat: 31.3389, lng: 121.2197 },
  Suzuka: { lat: 34.8431, lng: 136.5407 },
  Sakhir: { lat: 26.0325, lng: 50.5106 },
  Jeddah: { lat: 21.6319, lng: 39.1044 },
  "Miami Gardens": { lat: 25.9581, lng: -80.2389 },
  Miami: { lat: 25.9581, lng: -80.2389 },
  Imola: { lat: 44.3439, lng: 11.7167 },
  "Monte Carlo": { lat: 43.7347, lng: 7.4206 },
  Monaco: { lat: 43.7347, lng: 7.4206 },
  Barcelona: { lat: 41.57, lng: 2.2611 },
  Madrid: { lat: 40.4637, lng: -3.616 },
  Montréal: { lat: 45.5, lng: -73.5228 },
  Spielberg: { lat: 47.2197, lng: 14.7647 },
  Silverstone: { lat: 52.0786, lng: -1.0169 },
  "Spa-Francorchamps": { lat: 50.4372, lng: 5.9714 },
  Budapest: { lat: 47.5789, lng: 19.2486 },
  Zandvoort: { lat: 52.3888, lng: 4.5409 },
  Monza: { lat: 45.6156, lng: 9.2811 },
  Baku: { lat: 40.3725, lng: 49.8533 },
  "Kuala Lumpur": { lat: 2.7608, lng: 101.7382 },
  "Marina Bay": { lat: 1.2914, lng: 103.864 },
  Austin: { lat: 30.1328, lng: -97.6411 },
  "Mexico City": { lat: 19.4042, lng: -99.0907 },
  "São Paulo": { lat: -23.7036, lng: -46.6997 },
  "Las Vegas": { lat: 36.1147, lng: -115.173 },
  Lusail: { lat: 25.49, lng: 51.4542 },
  "Yas Marina": { lat: 24.4672, lng: 54.6031 },
  "Yas Island": { lat: 24.4672, lng: 54.6031 },
};

export type GlobeRace = ScheduleRound & { lat: number; lng: number };

/** The schedule's rounds that can be pinned (an unknown venue is left off rather than guessed). */
export function toGlobeRaces(rounds: ScheduleRound[]): GlobeRace[] {
  return rounds.flatMap((r) => {
    const c = CIRCUIT_COORDS[r.location];
    return c ? [{ ...r, ...c }] : [];
  });
}

const EARTH_RADIUS_KM = 6371;

function greatCircleKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/** Flown so far this season, venue to venue in calendar order (as the crow flies), counting the
 *  leg to a race weekend that's under way. */
export function seasonKm(races: GlobeRace[]): number {
  let km = 0;
  for (let i = 1; i < races.length && races[i].status !== "upcoming"; i++) km += greatCircleKm(races[i - 1], races[i]);
  return Math.round(km);
}
