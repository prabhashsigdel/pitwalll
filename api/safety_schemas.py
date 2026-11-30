"""Response models for /api/circuit-odds."""

from pydantic import BaseModel, Field


class Neutral(BaseModel):
    kind: str = Field(description="SC / VSC / RED")
    start_lap: int | None
    end_lap: int | None = Field(description="None when race control never logged the end")


class Visit(BaseModel):
    season: int
    round: int
    event_name: str
    total_laps: int | None
    sc: int
    vsc: int
    red: int
    lap1_sc: bool
    started_behind_sc: bool
    rain: bool | None = Field(description="rain fell during the race (None: no weather data)")
    events: list[Neutral]


class Weather(BaseModel):
    races: int = Field(description="races with weather data")
    rain_races: int = Field(description="races where rain fell at some point")
    air_temp: float | None
    track_temp: float | None


class CompoundWear(BaseModel):
    compound: str
    deg_per_lap: float = Field(description="s/lap lost per lap of tyre age, this season's race here")


class Tyres(BaseModel):
    wet: bool = Field(description="this season's race here was wet, so it gives no wear reading")
    level: str | None = Field(description="high / medium / low wear against this season's other tracks")
    vs_season: float | None = Field(description="wear here over the season's median track (1 = typical)")
    compounds: list[CompoundWear]
    stops: float | None = Field(description="median stops of the finishers")
    winner: str | None = Field(description="the winner's tyres as compound letters, e.g. M-H")


class Starts(BaseModel):
    races: int
    pole_wins: int
    winner_grid: float | None = Field(description="average grid slot of the winner")
    places_moved: float | None = Field(description="average places a finisher gained or lost from the grid")


class Facts(BaseModel):
    laps: int | None
    length_km: float | None
    corners: int | None
    weather: Weather | None
    tyres: Tyres | None = Field(description="only once this season's race here has run")
    starts: Starts | None


class CircuitHistory(BaseModel):
    key: int
    name: str
    round: int | None = Field(description="this season's round here (for the outline), None if not on the calendar")
    next: bool = Field(description="the next race is here")
    races: int
    pct_sc: float = Field(description="share of races with at least one safety car")
    pct_vsc: float
    pct_red: float
    pct_any: float = Field(description="share with any of the three")
    avg_sc: float
    avg_vsc: float
    lap1_sc: int = Field(description="races with a first-lap safety car")
    facts: Facts
    visits: list[Visit]


class Overall(BaseModel):
    races: int
    pct_sc: float
    pct_vsc: float
    pct_red: float
    pct_any: float


class CircuitOdds(BaseModel):
    seasons: list[int]
    overall: Overall | None
    circuits: list[CircuitHistory]
