// /race/:round. Every section fetches its own data in parallel and shows its own
// skeleton / error, so one slow or failing endpoint never blanks the whole page. The race
// list runs down the left (folded into a picker above the page on narrower screens) and stays
// put across races.

import { useParams } from "react-router";
import { LazyMount } from "../../components/LazyMount";
import { EmptyState } from "../../components/states";
import { BattlesPanel } from "./BattlesPanel";
import { DegPanel } from "./DegPanel";
import { RaceHeader } from "./RaceHeader";
import { RaceList } from "./RaceList";
import { ReplayPanel } from "./replay/ReplayPanel";
import { StintTower } from "./StintTower";
import { TrafficPanel } from "./TrafficPanel";

export function RacePage() {
  const { round: raw } = useParams();
  const round = Number(raw);
  if (!Number.isInteger(round) || round < 1) {
    return <EmptyState title="That isn't a race">Race pages look like /race/19.</EmptyState>;
  }

  // key={round}: switching races resets every section's local state (selection, driver pick).
  return (
    <div className="grid gap-8 xl:grid-cols-[18rem_minmax(0,1fr)] xl:gap-10">
      <div className="xl:sticky xl:top-16 xl:h-[calc(100svh-6rem)]">
        <RaceList round={round} />
      </div>
      {/* the sections below the replay mount as they come near the screen, so a race
          switch only renders what's in view */}
      <div key={round} className="race-in mx-auto flex w-full min-w-0 max-w-[100rem] flex-col gap-12">
        <RaceHeader round={round} />
        <ReplayPanel round={round} />
        <LazyMount minHeight="32rem">
          <StintTower round={round} />
        </LazyMount>
        <LazyMount minHeight="36rem">
          <div className="grid gap-10 lg:grid-cols-2 lg:gap-6">
            <DegPanel round={round} />
            <BattlesPanel round={round} />
          </div>
        </LazyMount>
        <LazyMount minHeight="28rem">
          <TrafficPanel round={round} />
        </LazyMount>
      </div>
    </div>
  );
}
