"""Response models for the predictions endpoints (forecasts made by src/forecast.py)."""

from pydantic import BaseModel, Field

from api.schemas import Team


class StageRef(BaseModel):
    stage: str = Field(description="pre / practice / quali")
    backtest: bool = Field(description="re-made after the race with only what was known then")


class Score(BaseModel):
    favourite: str = Field(description="driver with the highest win chance")
    favourite_won: bool
    winner: str
    winner_chance: float = Field(description="the forecast's win chance for the actual winner")
    podium_hits: int = Field(description="actual podium finishers among the forecast's top three")
    mae: float | None = Field(description="mean places between expected and actual finish (classified drivers)")


class PredictionRound(BaseModel):
    round: int
    event_name: str
    short_name: str
    country_code: str | None
    date: str
    status: str = Field(description="past / current / upcoming")
    stages: list[StageRef]
    favourite: str | None = Field(description="win favourite of the latest stage")
    favourite_chance: float | None
    winner: str | None
    score: Score | None = Field(description="latest stage scored against the result")


class StageRecord(BaseModel):
    stage: str
    races: int
    favourite_won: int
    podium_hits: float = Field(description="average, out of 3")
    winner_chance: float = Field(description="average chance given to the actual winner")
    mae: float | None


class PredictionIndex(BaseModel):
    season: int
    rounds: list[PredictionRound]
    record: list[StageRecord]


class Wildcard(BaseModel):
    code: str
    kind: str = Field(description="favourite / longshot / specialist / struggles / recovery / reliability")
    text: str


class CircuitNote(BaseModel):
    season: int
    text: str
    calm: bool = Field(description="went to form (e.g. won from pole), shown for contrast")


class DriverForecast(BaseModel):
    code: str
    full_name: str
    team: Team
    grid: float = Field(description="known starting slot, or the expected one")
    grid_known: bool
    q_gap: float | None = Field(description="one-lap gap to the fastest, s")
    pace_gap: float | None = Field(description="race-pace gap to the fastest, s/lap")
    affinity: float = Field(description="places better than usual at this circuit in past visits")
    pole: float | None
    win: float
    podium: float
    points: float
    dnf: float
    exp_pos: float
    p10: float | None = Field(description="10th percentile finish when classified")
    p90: float | None
    actual: str | None = Field(description='actual finish: "1", "2", ... "DNF"; null before the race')
    actual_pos: int | None


class StageForecast(BaseModel):
    stage: str
    backtest: bool
    sessions: list[str]
    sims: int
    race_laps: int
    history_visits: int
    p_sc: float
    p_vsc: float
    p_red: float
    p_lap1_sc: float
    rain_race: float
    exp_dnfs: float
    p_upset: float | None = Field(description="chance the winner starts outside the top three (the sim checks the winner's grid slot)")
    penalties: dict[str, str]
    circuit_notes: list[CircuitNote]
    wildcards: list[Wildcard]
    drivers: list[DriverForecast]
    score: Score | None


class PendingStage(BaseModel):
    stage: str
    after: str = Field(description="the session it waits for")
    utc: str


class PredictionDetail(BaseModel):
    round: int
    event_name: str
    short_name: str
    country_code: str | None
    date: str
    circuit: str
    status: str
    stages: list[StageForecast]
    pending: list[PendingStage] = Field(description="stages still to come, with the session each waits for")
