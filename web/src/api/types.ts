// Response shapes of the FastAPI backend (mirrors api/schemas.py).
// Times are seconds, deg values seconds per lap. null = no value in the pipeline.

export type Compound = "SOFT" | "MEDIUM" | "HARD" | "INTERMEDIATE" | "WET" | "UNKNOWN";
export type Tone = "good" | "bad" | "neutral";

export interface Team {
  name: string;
  colour: string; // readable (>= 3:1) on the surface colour
}

export interface Meta {
  season: number;
  races_loaded: number;
  last_race: { round: number; event_name: string; date: string } | null;
}

export interface RaceSummary {
  round: number;
  event_name: string;
  circuit: string;
  date: string; // YYYY-MM-DD
  is_reliable: boolean | null;
  fuel_source: "estimated" | "fixed" | null;
  red_flag_laps: number[];
}

export interface RaceHeader {
  round: number;
  event_name: string;
  circuit: string;
  country: string | null;
  date: string;
  total_laps: number | null;
  winner: {
    code: string;
    team: Team;
    strategy: string;
    compound_sequence: string;
    stint_lengths: string;
    stops: number;
  } | null;
  fuel: {
    value: number;
    source: "estimated" | "fixed";
    ci_low: number | null;
    ci_high: number | null;
    own_estimate: number | null;
  } | null;
  r_squared: number | null;
  clean_laps: number | null;
  drivers_in_model: number;
  track_temp: { first_10: number | null; last_10: number | null };
  red_flag_laps: number[];
  is_reliable: boolean | null;
  unreliable_reason: string | null;
}

export interface Stint {
  compound: Compound;
  start_lap: number;
  end_lap: number;
  red_flag_change: boolean;
}

export interface DriverStrategy {
  position: number | null;
  code: string;
  team: Team;
  status: "finished" | "DNF";
  laps: number;
  stops: number;
  stints: Stint[];
}

export interface Strategies {
  round: number;
  total_laps: number;
  red_flag_laps: number[];
  drivers: DriverStrategy[];
}

export interface Line {
  x_start: number;
  y_start: number;
  x_end: number;
  y_end: number;
}

export interface CompoundDeg {
  compound: "SOFT" | "MEDIUM" | "HARD";
  ran: boolean;
  deg_per_lap: number | null;
  se: number | null;
  ci_low: number | null;
  ci_high: number | null;
  n_laps: number | null;
  n_drivers: number | null;
  low_confidence: boolean | null;
  line: Line | null;
  band_low: Line | null;
  band_high: Line | null;
}

export interface DegPoint {
  driver: string;
  compound: "SOFT" | "MEDIUM" | "HARD";
  tyre_age: number;
  value: number;
}

/** A driver's tyre wear against the field on one compound (confident estimates only). */
export interface DriverDeg {
  driver: string;
  compound: string;
  deg_vs_field: number; // s/lap more wear than the field (< 0 = kinder on the tyre)
  ci_low: number;
  ci_high: number;
  n_laps: number;
}

/** A stint whose last laps fell well off its own trend. */
export interface Cliff {
  driver: string;
  stint: number; // 1 = the first stint
  compound: string;
  avg_excess_s: number;
  kind: "cliff" | "probable_damage";
}

export interface Deg {
  round: number;
  compounds: CompoundDeg[];
  points: DegPoint[];
  drivers: DriverDeg[];
  cliffs: Cliff[];
}

export interface Breakdown {
  pit_loss: number | null;
  tyre_gain: number | null;
  car_pace: number | null;
  unexplained: number | null;
  total: number | null;
}

export interface Battle {
  attacker: string;
  attacker_team: Team;
  defender: string;
  defender_team: Team;
  attacker_pit_lap: number;
  defender_pit_lap: number | null;
  defender_prev_pit_lap: number | null;
  judged_lap: number | null;
  type: string;
  type_code: string;
  result: string;
  result_code: string | null;
  tone: Tone;
  gap_before: number | null;
  gap_after: number | null;
  gap_before_text: string;
  gap_after_text: string;
  gained: number | null;
  stuck: boolean | null;
  gap_trend: string | null;
  sc_window: boolean;
  teammates: boolean;
  early_stop: boolean;
  outlier: boolean;
  outlier_reason: string | null;
  breakdown: Breakdown | null;
  notes: string[];
}

export interface Battles {
  round: number;
  total: number;
  battles: Battle[];
}

export interface TrafficLap {
  lap: number;
  ahead: string | null;
  gap_ahead_s: number | null;
  compound: string;
  tyre_age: number;
  actual: number;
  clean_air: number;
  lost: number;
}

export interface Traffic {
  round: number;
  driver: string;
  blocker: string | null;
  reliable: boolean;
  total_lost: number;
  uncertainty: number;
  per_lap: TrafficLap[];
  skipped: { lap: number; reason: string }[];
  actual_pos: number;
  new_pos: number;
  car_ahead: string | null;
  gap_to_car_ahead: number | null;
  traffic_gap_s: number;
  caveat: string;
}

// --- season: schedule, results, standings ---------------------------------------
export interface Winner {
  code: string;
  full_name: string;
  team: Team;
}

export interface ScheduleRound {
  round: number;
  event_name: string;
  short_name: string; // country, or the city when a country hosts twice
  country: string;
  country_code: string | null;
  location: string;
  /** circuit name when the round runs outside its usual country, e.g. Sepang */
  held_at?: string | null;
  sprint: boolean;
  start_date: string;
  end_date: string;
  status: "past" | "current" | "upcoming";
  utc_offset_min: number | null;
  sessions: { name: string; utc: string }[];
  winner: Winner | null;
}

export interface NextSession {
  round: number;
  event_name: string;
  short_name: string; // country, or the city when a country hosts twice
  country: string;
  country_code: string | null;
  name: string;
  utc: string;
  utc_offset_min: number | null;
}

/** Season totals. places_gained: grid to finish gains summed (not counted overtakes). */
export interface SeasonStats {
  season: number;
  races: number;
  laps: number;
  pit_stops: number;
  places_gained: number;
}

/** Three findings from the season so far. compounds sums to total_laps (= SeasonStats.laps);
 *  UNKNOWN holds laps the timing data has no compound for. */
export interface SeasonFindings {
  season: number;
  races: number;
  total_laps: number;
  compounds: { compound: string; laps: number }[];
  longest_stint: { driver: string; full_name: string; team: Team; round: number; event_name: string; compound: string; laps: number } | null;
  biggest_climb: { driver: string; full_name: string; team: Team; round: number; event_name: string; grid: number; finish: number } | null;
}

export interface Schedule {
  season: number;
  rounds: ScheduleRound[];
  next_session: NextSession | null;
}

export interface ResultSummary {
  round: number;
  event_name: string;
  short_name: string; // country, or the city when a country hosts twice
  country: string;
  country_code: string | null;
  /** circuit name when the round runs outside its usual country, e.g. Sepang */
  held_at?: string | null;
  date: string;
  winner: Winner | null;
  laps: number | null;
  time: string | null;
  /** winner's lead over P2 at the flag, seconds */
  margin_s?: number | null;
  /** winner's tyres, in order */
  winner_stints?: { compound: string; laps: number }[];
}

export interface ClassifiedRow {
  position: number | null;
  position_text: string;
  number: string;
  code: string;
  full_name: string;
  team: Team;
  grid: number | null;
  laps: number | null;
  time: string;
  points: number;
}

export interface RaceResult {
  round: number;
  event_name: string;
  short_name: string; // country, or the city when a country hosts twice
  country: string;
  country_code: string | null;
  date: string;
  race: ClassifiedRow[];
  sprint: ClassifiedRow[] | null;
}

export interface DriverStanding {
  position: number;
  code: string;
  full_name: string;
  team: Team;
  points: number;
  wins: number;
  podiums: number;
}

export interface TeamStanding {
  position: number;
  team: Team;
  points: number;
  wins: number;
}

export interface Standings {
  season: number;
  after_round: number | null;
  after_event: string | null;
  drivers: DriverStanding[];
  constructors: TeamStanding[];
}

// --- /api/races/{round}/replay -------------------------------------------------------
export type TrackStatus = "green" | "yellow" | "vsc" | "sc" | "red";

export interface ReplayLap {
  lap: number;
  position: number | null;
  elapsed: number | null;
  lap_time: number | null;
  s1: number | null;
  s2: number | null;
  s3: number | null;
  compound: Compound;
  tyre_age: number | null;
  pit_in: boolean;
  pit_out: boolean;
  deleted: boolean;
}

export interface ReplayDriver {
  code: string;
  number: string | null;
  team: Team;
  finished: boolean;
  final_position: number | null;
  laps_completed: number;
  laps: ReplayLap[];
}

export interface ReplayLapMeta {
  lap: number;
  status: TrackStatus;
  leader_elapsed: number | null;
  air_temp: number | null;
  track_temp: number | null;
  humidity: number | null;
  rainfall: boolean | null;
}

export interface ReplayEvent {
  lap: number | null;
  time: string | null;
  category: string;
  flag: string | null;
  message: string;
}

export interface Replay {
  round: number;
  total_laps: number;
  red_flag_laps: number[];
  drivers: ReplayDriver[];
  laps: ReplayLapMeta[];
  events: ReplayEvent[];
}

// --- /api/sim ----------------------------------------------------------------------
export interface StintIn {
  compound: string;
  laps: number;
}

export interface SimDriver {
  code: string;
  team: Team;
  position: number;
  laps: number;
  simulable: boolean;
  real_plan: StintIn[];
  gap_ahead_s: number | null; // to the car ahead at the flag, same lap
}

export interface NeutralLap {
  lap: number;
  kind: "sc" | "vsc";
}

export interface BestPlan {
  round: number;
  driver: string;
  plan: StintIn[];
  delta: number;
  tried: number;
}

export interface Rejoin {
  stop_lap: number;
  position: number;
  ahead: string | null;
  gap_ahead_s: number | null;
  clean_air: boolean;
}

export interface RivalLap {
  lap: number;
  real: number; // driver minus rival race time, s (< 0 = ahead)
  whatif: number;
}

export interface SimOptions {
  round: number;
  event_name: string;
  total_laps: number;
  reliable: boolean;
  unreliable_reason: string | null;
  sim_warning: string | null;
  compounds: string[];
  red_flag_lap: number | null;
  neutral_laps: NeutralLap[];
  drivers: SimDriver[];
}

export interface WhatIfRequest {
  round: number;
  driver: string;
  stints: StintIn[];
  red_flag_change: boolean;
  red_flag_compound: string | null;
}

export interface PlanStint {
  compound: string;
  laps: number;
  start_age: number;
  red_flag_change: boolean;
}

export interface PitLoss {
  green: number;
  sc: number;
  sc_source: string;
  n_green_stops: number;
}

export interface RedFlagShift {
  lap: number;
  pre_delta: number;
  post_delta: number;
  slot_actual: number;
  slot_sim: number;
}

export interface OrderRow {
  position: number;
  actual_position: number | null;
  driver: string;
  team: Team;
  gap: string;
  whatif: boolean;
}

export interface LapDelta {
  lap: number;
  delta: number;
  cumulative: number;
}

export interface WhatIf {
  round: number;
  driver: string;
  reliable: boolean;
  sim_warning: string | null;
  delta: number;
  actual_time: number;
  whatif_time: number;
  actual_pos: number;
  pred_pos: number;
  laps: number;
  real_plan: PlanStint[];
  whatif_plan: PlanStint[];
  pit_loss: PitLoss;
  red: RedFlagShift | null;
  notes: string[];
  finishing_order: OrderRow[];
  per_lap: LapDelta[];
  rejoins: Rejoin[];
  rival: string | null;
  rival_gap: RivalLap[];
}

export interface Circuit {
  round: number;
  location: string;
  source: { season: number; session: string }; // an earlier season for venues still to run
  length_km: number;
  view: { w: number; h: number };
  points: [number, number][]; // SVG space (y down), start/finish first
  sectors: (number | null)[]; // point index where sector 2 and sector 3 begin
  corners: { n: string; x: number; y: number }[];
}

/** OpenStreetMap surroundings of a circuit, as SVG path data in the outline's map space. */
export interface Terrain {
  fit_error_m: number;
  areas: Partial<Record<"water" | "wood" | "green" | "sand" | "paved" | "buildings", string>>;
  roads: { w_m: number; d: string }[];
  rivers: string;
}

export interface Circuits {
  season: number;
  circuits: Circuit[];
}

// --- predictions (src/forecast.py) -------------------------------------------------
export type ForecastStage = "pre" | "practice" | "quali";

export interface StageRef {
  stage: ForecastStage;
  backtest: boolean;
}

export interface ForecastScore {
  favourite: string;
  favourite_won: boolean;
  winner: string;
  winner_chance: number;
  podium_hits: number;
  mae: number | null;
}

export interface PredictionRound {
  round: number;
  event_name: string;
  short_name: string;
  country_code: string | null;
  date: string;
  status: "past" | "current" | "upcoming";
  stages: StageRef[];
  favourite: string | null;
  favourite_chance: number | null;
  winner: string | null;
  score: ForecastScore | null;
}

export interface StageRecord {
  stage: ForecastStage;
  races: number;
  favourite_won: number;
  podium_hits: number;
  winner_chance: number;
  mae: number | null;
}

export interface PredictionIndex {
  season: number;
  rounds: PredictionRound[];
  record: StageRecord[];
}

export interface Wildcard {
  code: string;
  kind: "favourite" | "longshot" | "specialist" | "struggles" | "recovery" | "reliability";
  text: string;
}

export interface DriverForecast {
  code: string;
  full_name: string;
  team: Team;
  grid: number;
  grid_known: boolean;
  q_gap: number | null;
  pace_gap: number | null;
  affinity: number;
  pole: number | null;
  win: number;
  podium: number;
  points: number;
  dnf: number;
  exp_pos: number;
  p10: number | null;
  p90: number | null;
  actual: string | null;
  actual_pos: number | null;
}

export interface StageForecast {
  stage: ForecastStage;
  backtest: boolean;
  sessions: string[];
  sims: number;
  race_laps: number;
  history_visits: number;
  p_sc: number;
  p_vsc: number;
  p_red: number;
  p_lap1_sc: number;
  rain_race: number;
  exp_dnfs: number;
  p_upset: number | null;
  penalties: Record<string, string>;
  circuit_notes: { season: number; text: string; calm: boolean }[];
  wildcards: Wildcard[];
  drivers: DriverForecast[];
  score: ForecastScore | null;
}

export interface PredictionDetail {
  round: number;
  event_name: string;
  short_name: string;
  country_code: string | null;
  date: string;
  circuit: string;
  status: "past" | "current" | "upcoming";
  stages: StageForecast[];
  pending: { stage: ForecastStage; after: string; utc: string }[];
}

// --- /api/circuit-odds (src/sc_history.py) ------------------------------------------
export interface Neutral {
  kind: "SC" | "VSC" | "RED";
  start_lap: number | null;
  end_lap: number | null; // null when race control never logged the end
}

export interface CircuitVisit {
  season: number;
  round: number;
  event_name: string;
  total_laps: number | null;
  sc: number;
  vsc: number;
  red: number;
  lap1_sc: boolean;
  started_behind_sc: boolean;
  rain: boolean | null; // null: no weather data
  events: Neutral[];
}

export interface CircuitFacts {
  laps: number | null;
  length_km: number | null;
  corners: number | null;
  weather: { races: number; rain_races: number; air_temp: number | null; track_temp: number | null } | null;
  tyres: {
    wet: boolean; // this season's race here was wet: no wear reading
    level: "high" | "medium" | "low" | null;
    vs_season: number | null; // 1 = the season's median track
    compounds: { compound: string; deg_per_lap: number }[];
    stops: number | null;
    winner: string | null; // compound letters, e.g. "M-H"
  } | null; // only once this season's race here has run
  starts: { races: number; pole_wins: number; winner_grid: number | null; places_moved: number | null } | null;
}

export interface CircuitHistory {
  key: number;
  name: string;
  round: number | null; // this season's round here (for the outline)
  next: boolean;
  races: number;
  pct_sc: number;
  pct_vsc: number;
  pct_red: number;
  pct_any: number;
  avg_sc: number;
  avg_vsc: number;
  lap1_sc: number;
  facts: CircuitFacts;
  visits: CircuitVisit[];
}

export interface CircuitOdds {
  seasons: number[];
  overall: { races: number; pct_sc: number; pct_vsc: number; pct_red: number; pct_any: number } | null;
  circuits: CircuitHistory[];
}
