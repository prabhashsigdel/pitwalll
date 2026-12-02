"""Pydantic response (and request) models for every endpoint.

Times are seconds, deg values are seconds per lap. Optional fields are null when
the pipeline has no value for them (e.g. no breakdown for an offset battle).
"""

from pydantic import BaseModel, Field


class Team(BaseModel):
    name: str
    colour: str = Field(description="hex, readable (>= 3:1) on the #15151E card surface")


# --- /api/meta and /api/races -------------------------------------------------------
class LastRace(BaseModel):
    round: int
    event_name: str
    date: str


class Meta(BaseModel):
    season: int
    races_loaded: int
    last_race: LastRace | None


class RaceSummary(BaseModel):
    round: int
    event_name: str
    circuit: str
    date: str
    is_reliable: bool | None
    fuel_source: str | None = Field(description="estimated / fixed")
    red_flag_laps: list[int]


# --- /api/races/{round} ---------------------------------------------------------------
class Winner(BaseModel):
    code: str
    team: Team
    strategy: str = Field(description='e.g. "M27-S18-S26 · 1 stop"')
    compound_sequence: str
    stint_lengths: str
    stops: int


class Fuel(BaseModel):
    value: float = Field(description="fuel + track effect used by the model, s/lap")
    source: str = Field(description="estimated (own fit) / fixed (season fallback)")
    ci_low: float | None = Field(description="95% CI of the race's own estimate")
    ci_high: float | None
    own_estimate: float | None = Field(description="the race's own estimate when it fell back")


class TrackTemp(BaseModel):
    first_10: float | None
    last_10: float | None


class RaceHeader(BaseModel):
    round: int
    event_name: str
    circuit: str
    country: str | None
    date: str
    total_laps: int | None
    winner: Winner | None
    fuel: Fuel | None
    r_squared: float | None
    clean_laps: int | None
    drivers_in_model: int
    track_temp: TrackTemp
    red_flag_laps: list[int]
    is_reliable: bool | None
    unreliable_reason: str | None


# --- /api/races/{round}/strategies -------------------------------------------------
class Stint(BaseModel):
    compound: str
    start_lap: int
    end_lap: int
    red_flag_change: bool = Field(description="tyres fitted during a red flag (not a pit stop)")


class DriverStrategy(BaseModel):
    position: int | None = Field(description="official position; null for a DNF")
    code: str
    team: Team
    status: str = Field(description="finished / DNF")
    laps: int
    stops: int = Field(description="real pit stops (red flag tyre changes not counted)")
    stints: list[Stint]


class Strategies(BaseModel):
    round: int
    total_laps: int
    red_flag_laps: list[int]
    drivers: list[DriverStrategy]


# --- /api/races/{round}/deg -------------------------------------------------------
class Line(BaseModel):
    x_start: float
    y_start: float
    x_end: float
    y_end: float


class CompoundDeg(BaseModel):
    compound: str
    ran: bool = Field(description="anyone ran it in this race")
    deg_per_lap: float | None
    se: float | None
    ci_low: float | None
    ci_high: float | None
    n_laps: int | None
    n_drivers: int | None
    low_confidence: bool | None
    line: Line | None = Field(description="fitted line, same as the dashboard chart")
    band_low: Line | None = Field(description="line using the lower CI slope")
    band_high: Line | None = Field(description="line using the upper CI slope")


class DegPoint(BaseModel):
    driver: str
    compound: str
    tyre_age: int
    value: float = Field(description="lap time vs driver baseline, segment and fuel corrected (s)")


class DriverDeg(BaseModel):
    driver: str
    compound: str
    deg_vs_field: float = Field(description="s/lap more wear than the field (< 0 = kinder on the tyre)")
    ci_low: float
    ci_high: float
    n_laps: int


class Cliff(BaseModel):
    driver: str
    stint: int = Field(description="1 = the first stint")
    compound: str
    avg_excess_s: float = Field(description="how far the stint's last laps fell off its trend (s/lap)")
    kind: str = Field(description="cliff / probable_damage")


class Deg(BaseModel):
    round: int
    compounds: list[CompoundDeg]
    points: list[DegPoint]
    drivers: list[DriverDeg] = Field(description="per driver and compound, confident estimates only")
    cliffs: list[Cliff]


# --- /api/races/{round}/battles -----------------------------------------------------
class Breakdown(BaseModel):
    pit_loss: float | None
    tyre_gain: float | None
    car_pace: float | None
    unexplained: float | None
    total: float | None = Field(description="sum of the four, only when all four exist")


class Battle(BaseModel):
    attacker: str
    attacker_team: Team
    defender: str
    defender_team: Team
    attacker_pit_lap: int
    defender_pit_lap: int | None
    defender_prev_pit_lap: int | None = Field(default=None, description="defender's last stop before the attacker's, if any")
    judged_lap: int | None = Field(description="lap the result was read off")
    type: str
    type_code: str
    result: str
    result_code: str | None
    tone: str = Field(description="good / bad / neutral, from the attacker's side")
    gap_before: float | None = Field(description="> 0 = attacker behind")
    gap_after: float | None
    gap_before_text: str
    gap_after_text: str
    gained: float | None = Field(description="seconds the attacker gained")
    stuck: bool | None = Field(description="result still held 3 laps later")
    gap_trend: str | None
    sc_window: bool
    teammates: bool
    early_stop: bool
    outlier: bool = Field(description="result driven by something other than strategy (see outlier_reason)")
    outlier_reason: str | None = Field(description='e.g. "gap changed 72.8s (over 30s); BOT retired"')
    breakdown: Breakdown | None
    notes: list[str]


class Battles(BaseModel):
    round: int
    total: int = Field(description="battles in the race before filters")
    battles: list[Battle]


# --- /api/races/{round}/traffic -----------------------------------------------------
class TrafficLap(BaseModel):
    lap: int
    ahead: str | None
    gap_ahead_s: float | None
    compound: str
    tyre_age: int
    actual: float
    clean_air: float
    lost: float


class SkippedLap(BaseModel):
    lap: int
    reason: str


class Traffic(BaseModel):
    round: int
    driver: str
    blocker: str | None
    reliable: bool
    total_lost: float
    uncertainty: float = Field(description="95% (±)")
    per_lap: list[TrafficLap]
    skipped: list[SkippedLap]
    actual_pos: int
    new_pos: int = Field(description="position on time alone (the actual one when the loss is within the uncertainty)")
    car_ahead: str | None
    gap_to_car_ahead: float | None
    traffic_gap_s: float = Field(description="'in traffic' = within this of the car ahead")
    caveat: str


# --- /api/races/{round}/replay ------------------------------------------------------
class ReplayLap(BaseModel):
    lap: int
    position: int | None = Field(description="position at the end of the lap (timing data)")
    elapsed: float | None = Field(description="session time at the end of the lap, s")
    lap_time: float | None
    s1: float | None
    s2: float | None
    s3: float | None
    compound: str
    tyre_age: int | None
    pit_in: bool = Field(description="pitted at the end of this lap")
    pit_out: bool = Field(description="left the pits on this lap")
    deleted: bool = Field(description="lap time deleted by the stewards")


class ReplayDriver(BaseModel):
    code: str
    number: str | None
    team: Team
    finished: bool
    final_position: int | None
    laps_completed: int
    laps: list[ReplayLap]


class ReplayLapMeta(BaseModel):
    lap: int
    status: str = Field(description="green / yellow / vsc / sc / red: the worst flag anyone saw on the lap")
    leader_elapsed: float | None = Field(description="session time when the first car finished the lap, s")
    air_temp: float | None
    track_temp: float | None
    humidity: float | None
    rainfall: bool | None


class ReplayEvent(BaseModel):
    lap: int | None = Field(description="null before the race started")
    time: str | None = Field(description="ISO timestamp (UTC)")
    category: str = Field(description="Flag / SafetyCar / Other ...")
    flag: str | None
    message: str


class Replay(BaseModel):
    round: int
    total_laps: int
    red_flag_laps: list[int]
    drivers: list[ReplayDriver] = Field(description="official finishing order, DNFs last")
    laps: list[ReplayLapMeta]
    events: list[ReplayEvent]


# --- /api/sim/whatif ----------------------------------------------------------------
DRIVER_CODE = r"^[A-Za-z]{3}$"  # VER, HAM, ...
MAX_STINTS = 6  # a plan with more stops than this isn't a race strategy
MAX_STINT_LAPS = 100


class StintIn(BaseModel):
    compound: str = Field(max_length=12, description="SOFT / MEDIUM / HARD (or S / M / H)")
    laps: int = Field(ge=1, le=MAX_STINT_LAPS)


class WhatIfRequest(BaseModel):
    round: int = Field(ge=1, le=99)
    driver: str = Field(pattern=DRIVER_CODE, description="three-letter code, e.g. VER")
    stints: list[StintIn] = Field(min_length=1, max_length=MAX_STINTS)
    red_flag_change: bool = True
    red_flag_compound: str | None = Field(default=None, max_length=12)


class PlanStint(BaseModel):
    compound: str
    laps: int
    start_age: int
    red_flag_change: bool = Field(description="the stop at the end is a free red flag tyre change")


class PitLoss(BaseModel):
    green: float
    sc: float
    sc_source: str
    n_green_stops: int


class RedFlag(BaseModel):
    lap: int
    pre_delta: float
    post_delta: float
    slot_actual: int
    slot_sim: int


class OrderRow(BaseModel):
    position: int
    actual_position: int | None = Field(default=None, description="where this driver really finished")
    driver: str
    team: Team
    gap: str
    whatif: bool


class Rejoin(BaseModel):
    stop_lap: int = Field(description="the what-if in-lap")
    position: int = Field(description="place on the road at the end of the out-lap")
    ahead: str | None = Field(description="the car directly ahead then, if any")
    gap_ahead_s: float | None
    clean_air: bool = Field(description="no car within the traffic gap ahead")


class RivalLap(BaseModel):
    lap: int
    real: float = Field(description="driver's real race time minus the rival's at the end of the lap, s (< 0 = ahead)")
    whatif: float = Field(description="the same with the what-if strategy")


class NeutralLap(BaseModel):
    lap: int
    kind: str = Field(description="sc / vsc")


class BestPlan(BaseModel):
    round: int
    driver: str
    plan: list[StintIn]
    delta: float = Field(description="s vs the real strategy; < 0 = faster")
    tried: int = Field(description="plans the search priced")


class LapDelta(BaseModel):
    lap: int
    delta: float = Field(description="what-if minus real on this lap, s")
    cumulative: float = Field(description="running total up to and including this lap, s")


class SimDriver(BaseModel):
    code: str
    team: Team
    position: int
    laps: int
    simulable: bool = Field(description="false: too few clean laps for a pace baseline")
    real_plan: list[StintIn]
    gap_ahead_s: float | None = Field(default=None, description="gap to the car ahead at the flag (same lap), s")


class SimOptions(BaseModel):
    round: int
    event_name: str
    total_laps: int
    reliable: bool
    unreliable_reason: str | None
    sim_warning: str | None = Field(description="replay of the real race was off by a lot")
    compounds: list[str] = Field(description="dry compounds the race's model can price")
    red_flag_lap: int | None = Field(description="last lap under the (last) red flag")
    neutral_laps: list[NeutralLap] = Field(default=[], description="laps run under a safety car or VSC")
    drivers: list[SimDriver] = Field(description="classified finishers in order")


class WhatIf(BaseModel):
    round: int
    driver: str
    reliable: bool
    sim_warning: str | None
    delta: float = Field(description="what-if minus real time; < 0 = faster")
    actual_time: float
    whatif_time: float
    actual_pos: int
    pred_pos: int
    laps: int
    real_plan: list[PlanStint]
    whatif_plan: list[PlanStint]
    pit_loss: PitLoss
    red: RedFlag | None
    notes: list[str]
    finishing_order: list[OrderRow]
    per_lap: list[LapDelta] = Field(description="where the time was won and lost, lap by lap")
    rejoins: list[Rejoin] = Field(default=[], description="where each what-if stop drops the driver back in")
    rival: str | None = Field(default=None, description="the car the driver really finished behind (or ahead of, for P1)")
    rival_gap: list[RivalLap] = Field(default=[])


# --- /api/races/{round}/practice ------------------------------------------------------
class PracticeTime(BaseModel):
    driver: str
    team: Team
    best: float = Field(description="best clean lap, s")
    gap: float = Field(description="to the session's fastest, s")
    laps: int = Field(description="clean timed laps run")
    compound: str = Field(description="tyre of the best lap")


class PracticeSession(BaseModel):
    name: str = Field(description="FP1 / FP2 / FP3")
    wet: bool
    laps: int
    results: list[PracticeTime]


class PracticePace(BaseModel):
    driver: str
    team: Team
    gap: float = Field(description="to the quickest, s")
    laps: int | None


class LongRunTrace(BaseModel):
    session: str
    compound: str
    avg: float
    times: list[float] = Field(description="lap times of the run, in order")


class LongRun(BaseModel):
    driver: str
    team: Team
    gap: float = Field(description="long-run pace to the quickest, s/lap (fuel, tyres and session corrected)")
    laps: int = Field(description="long-run laps used")
    run: LongRunTrace = Field(description="the driver's longest run")


class LongRunCompound(BaseModel):
    compound: str
    deg_per_lap: float | None = Field(description="s/lap lost per lap of tyre age on long runs")
    laps: int


class Practice(BaseModel):
    round: int
    sessions: list[PracticeSession]
    one_lap: list[PracticePace] = Field(description="best soft laps, corrected for track evolution")
    long_run: list[LongRun]
    compounds: list[LongRunCompound]
