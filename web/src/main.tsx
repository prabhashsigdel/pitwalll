import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { ApiError } from "./api/client";
import { TooltipProvider } from "./components/ui/tooltip";
import { Layout } from "./components/Layout";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/jetbrains-mono";
import "./index.css";
import "./motion/gsap";

// Route-level code splitting: every page (and the ECharts / landing libraries they pull in)
// loads on first visit. Layout's Suspense shows the fallback.
const LandingPage = lazy(() => import("./features/landing/LandingPage").then((m) => ({ default: m.LandingPage })));
const RacePage = lazy(() => import("./features/race/RacePage").then((m) => ({ default: m.RacePage })));
const ResultDetailPage = lazy(() => import("./pages/ResultDetailPage").then((m) => ({ default: m.ResultDetailPage })));
const ResultsPage = lazy(() => import("./pages/ResultsPage").then((m) => ({ default: m.ResultsPage })));
const SchedulePage = lazy(() => import("./pages/SchedulePage").then((m) => ({ default: m.SchedulePage })));
const StandingsPage = lazy(() => import("./pages/StandingsPage").then((m) => ({ default: m.StandingsPage })));
const CircuitsPage = lazy(() => import("./features/circuits/CircuitsPage").then((m) => ({ default: m.CircuitsPage })));
const NotFound = lazy(() => import("./pages/ComingSoon").then((m) => ({ default: m.NotFound })));
const SimPage = lazy(() => import("./features/sim/SimPage").then((m) => ({ default: m.SimPage })));
const PredictionsPage = lazy(() => import("./features/predictions/PredictionsPage").then((m) => ({ default: m.PredictionsPage })));
const LatestRace = lazy(() => import("./pages/LatestRace").then((m) => ({ default: m.LatestRace })));

const OFFLINE_RETRIES = 10; // ~30 s of backoff (0.5 s doubling, capped at 4 s)

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60_000, // race data only changes when the pipeline runs
      refetchOnWindowFocus: false,
      // A refusal or 404 won't change. An unreachable API is usually uvicorn reloading after
      // an edit (a few seconds), so keep trying for about half a minute before showing the
      // error. Anything else (busy database, network blip): once more.
      retry: (count, err) => {
        if (err instanceof ApiError && ["refused", "not_found"].includes(err.kind)) return false;
        if (err instanceof ApiError && err.kind === "offline") return count < OFFLINE_RETRIES;
        return count < 1;
      },
      retryDelay: (count) => Math.min(500 * 2 ** count, 4000),
    },
  },
});

const router = createBrowserRouter([
  {
    path: "/",
    element: <Layout />,
    children: [
      { index: true, element: <LandingPage /> },
      { path: "schedule", element: <SchedulePage /> },
      { path: "results", element: <ResultsPage /> },
      { path: "results/:round", element: <ResultDetailPage /> },
      { path: "standings", element: <StandingsPage /> },
      { path: "race", element: <LatestRace /> },
      { path: "race/:round", element: <RacePage /> },
      { path: "sim", element: <SimPage /> },
      { path: "predictions", element: <PredictionsPage /> },
      { path: "predictions/:round", element: <PredictionsPage /> },
      { path: "circuits", element: <CircuitsPage /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={200}>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
);
