"""Response models for the season endpoints: schedule, results, standings."""

from pydantic import BaseModel, Field

from api.schemas import Team


class Session(BaseModel):
    name: str
    utc: str = Field(description="ISO start time in UTC")


class Winner(BaseModel):
    code: str
    full_name: str
    team: Team


class ScheduleRound(BaseModel):
    round: int
    event_name: str
    short_name: str = Field(description="country, or the city when a country hosts twice")
    country: str
    country_code: str | None = Field(description="ISO alpha-2, for flags")
    location: str
    held_at: str | None = Field(default=None, description="circuit name when the round runs outside its usual country, e.g. Sepang")
    sprint: bool
    start_date: str
    end_date: str
    status: str = Field(description="past / current / upcoming")
    utc_offset_min: int | None
    sessions: list[Session]
    winner: Winner | None


class NextSession(BaseModel):
    round: int
    event_name: str
    short_name: str = Field(description="country, or the city when a country hosts twice")
    country: str
    country_code: str | None
    name: str
    utc: str
    utc_offset_min: int | None


class Schedule(BaseModel):
    season: int
    rounds: list[ScheduleRound]
    next_session: NextSession | None


class StintSummary(BaseModel):
    compound: str = Field(description="SOFT / MEDIUM / HARD / INTERMEDIATE / WET / UNKNOWN")
    laps: int


class ResultSummary(BaseModel):
    round: int
    event_name: str
    short_name: str = Field(description="country, or the city when a country hosts twice")
    country: str
    country_code: str | None
    held_at: str | None = Field(default=None, description="circuit name when the round runs outside its usual country, e.g. Sepang")
    date: str
    winner: Winner | None
    laps: int | None
    time: str | None = Field(description="winner's race time, h:mm:ss.sss")
    margin_s: float | None = Field(default=None, description="winner's lead over P2 at the flag, seconds")
    winner_stints: list[StintSummary] = Field(default_factory=list, description="winner's tyres, in order")


class ClassifiedRow(BaseModel):
    position: int | None
    position_text: str = Field(description='"1", "2", ... or "DNF", "DNS", "DSQ", "NC"')
    number: str
    code: str
    full_name: str
    team: Team
    grid: int | None
    laps: int | None
    time: str = Field(description='winner time, "+2.974s", "+1 lap" or the status')
    points: float


class RaceResult(BaseModel):
    round: int
    event_name: str
    short_name: str = Field(description="country, or the city when a country hosts twice")
    country: str
    country_code: str | None
    date: str
    race: list[ClassifiedRow]
    sprint: list[ClassifiedRow] | None


class DriverStanding(BaseModel):
    position: int
    code: str
    full_name: str
    team: Team
    points: float
    wins: int
    podiums: int


class TeamStanding(BaseModel):
    position: int
    team: Team
    points: float
    wins: int


class Standings(BaseModel):
    season: int
    after_round: int | None
    after_event: str | None
    drivers: list[DriverStanding]
    constructors: list[TeamStanding]


class SeasonStats(BaseModel):
    """Season totals for the landing page. places_gained = grid to finish gains summed
    over classified race finishers (net positions made up, not counted overtakes)."""
    season: int
    races: int
    laps: int
    pit_stops: int
    places_gained: int


class CompoundLaps(BaseModel):
    compound: str = Field(description="SOFT / MEDIUM / HARD / INTERMEDIATE / WET, or UNKNOWN for laps without tyre data")
    laps: int


class LongestStint(BaseModel):
    driver: str
    full_name: str
    team: Team
    round: int
    event_name: str
    compound: str
    laps: int


class BiggestClimb(BaseModel):
    driver: str
    full_name: str
    team: Team
    round: int
    event_name: str
    grid: int
    finish: int


class SeasonFindings(BaseModel):
    """Three findings from the season so far, for the landing page.
    compounds sums to the same race-lap total as SeasonStats.laps (official classification
    laps); laps the timing data has no compound for are counted as UNKNOWN."""
    season: int
    races: int
    total_laps: int
    compounds: list[CompoundLaps]
    longest_stint: LongestStint | None
    biggest_climb: BiggestClimb | None


class Corner(BaseModel):
    n: str = Field(description="corner number, with its letter for split corners (e.g. 9a)")
    x: float
    y: float


class CircuitView(BaseModel):
    w: float
    h: float


class CircuitSource(BaseModel):
    season: int
    session: str


class Circuit(BaseModel):
    round: int
    location: str
    source: CircuitSource = Field(description="where the outline came from (an earlier season for venues still to run)")
    length_km: float
    view: CircuitView
    points: list[tuple[float, float]] = Field(description="outline in SVG space (y down), start/finish first")
    sectors: list[int | None] = Field(description="point index where sector 2 and sector 3 begin")
    corners: list[Corner]


class TerrainRoads(BaseModel):
    w_m: float = Field(description="real road width in metres (the map exaggerates it)")
    d: str = Field(description="SVG path data, map coordinates")


class Terrain(BaseModel):
    """OpenStreetMap surroundings of one circuit, lined up with its outline (src/terrain.py)."""
    fit_error_m: float = Field(description="90% of the outline lies within this many metres of OSM's track")
    areas: dict[str, str] = Field(description="layer (water, wood, green, sand, paved, buildings) -> SVG path data")
    roads: list[TerrainRoads]
    rivers: str


class Circuits(BaseModel):
    season: int
    circuits: list[Circuit]
