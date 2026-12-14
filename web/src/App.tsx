import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { ProfileProvider } from "./state/profile";
import { Landing } from "./pages/Landing";

const Start = lazy(() => import("./pages/Start").then((module) => ({ default: module.Start })));
const Onboard = lazy(() => import("./pages/Onboard").then((module) => ({ default: module.Onboard })));
const Home = lazy(() => import("./pages/Home").then((module) => ({ default: module.Home })));
const GetPaid = lazy(() => import("./pages/GetPaid").then((module) => ({ default: module.GetPaid })));
const Pay = lazy(() => import("./pages/Pay").then((module) => ({ default: module.Pay })));
const Claim = lazy(() => import("./pages/Claim").then((module) => ({ default: module.Claim })));
const Goals = lazy(() => import("./pages/Goals").then((module) => ({ default: module.Goals })));
const BreakLock = lazy(() => import("./pages/Goals").then((module) => ({ default: module.BreakLock })));
const Business = lazy(() => import("./pages/Business").then((module) => ({ default: module.Business })));
const History = lazy(() => import("./pages/History").then((module) => ({ default: module.History })));
const Insights = lazy(() => import("./pages/Insights").then((module) => ({ default: module.Insights })));

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ProfileProvider>
        <BrowserRouter>
          <Suspense fallback={<p className="screen muted">Loading…</p>}>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/start" element={<Start />} />
              <Route path="/onboard" element={<Onboard />} />
              <Route path="/home" element={<Home />} />
              <Route path="/get-paid" element={<GetPaid />} />
              <Route path="/pay/:slug" element={<Pay />} />
              <Route path="/claim" element={<Claim />} />
              <Route path="/goals" element={<Goals />} />
              <Route path="/goals/:id/break" element={<BreakLock />} />
              <Route path="/business" element={<Business />} />
              <Route path="/history" element={<History />} />
              <Route path="/insights" element={<Insights />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </ProfileProvider>
    </QueryClientProvider>
  );
}
