import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, demoTimers } from "../api/client";
import { Money } from "../components/Money";
import { Frame } from "../components/Shell";
import { waitLabel } from "../lib/flow";
import { parseTusd } from "../lib/money";
import { useProfile } from "../state/profile";

export function Goals() {
  const goals = useQuery({ queryKey: ["goals"], queryFn: () => api.goals() });
  const { profile } = useProfile();
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");

  async function add() {
    setError("");
    const parsed = parseTusd(amount);
    if (!parsed || parsed <= 0n || name.trim().length < 1) {
      setError("Name the goal and enter an amount.");
      return;
    }
    await api.createGoal({ name, target_amount: parsed.toString(), mode: "flexible", is_current: false });
    await client.invalidateQueries({ queryKey: ["goals"] });
    setName("");
    setAmount("");
  }

  return (
    <Frame>
      <h1>Goals</h1>
      {goals.isLoading ? <p>Loading goals…</p> : null}
      {goals.data?.map((goal) => (
        <article key={goal.id} className="card stack-s">
          <h2>{goal.name}</h2>
          <Money base={BigInt(goal.target_amount)} hidden={profile.hidden} />
          <p>{goal.mode === "locked" ? "Locked" : "Flexible"}</p>
          {goal.mode === "locked" ? (
            <p className="muted">A locked goal cannot be edited. The penalty and the date stay as you saved them.</p>
          ) : null}
          {goal.is_current ? <p>This goal receives future savings.</p> : (
            <button
              type="button"
              className="btn secondary"
              onClick={() => void api.setCurrentGoal(goal.id).then(() => client.invalidateQueries({ queryKey: ["goals"] }))}
            >
              Use for future savings
            </button>
          )}
          {goal.mode === "locked" ? <Link className="btn secondary" to={`/goals/${goal.id}/break`}>Break lock</Link> : null}
        </article>
      ))}
      <h2>Add a goal</h2>
      <label className="field">
        Name
        <input value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label className="field">
        Amount in tUSD
        <input value={amount} inputMode="decimal" onChange={(event) => setAmount(event.target.value)} />
      </label>
      {error ? <p className="error">{error}</p> : null}
      <button type="button" className="btn" onClick={() => void add()}>Add goal</button>
    </Frame>
  );
}

export function BreakLock() {
  const { id = "" } = useParams();
  const goals = useQuery({ queryKey: ["goals"], queryFn: () => api.goals() });
  const goal = goals.data?.find((item) => item.id === id);
  const wait = waitLabel(demoTimers);
  const key = `mshahara.break.${id}`;
  const [started, setStarted] = useState<number | null>(null);
  const [broken, setBroken] = useState(false);
  const [now, setNow] = useState(Date.now());
  const duration = demoTimers ? 2 * 60_000 : 48 * 60 * 60_000;

  useEffect(() => {
    const saved = sessionStorage.getItem(key);
    if (saved === "done") {
      setBroken(true);
    } else if (saved && Number.isFinite(Number(saved))) {
      setStarted(Number(saved));
    }
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [key]);

  if (!goal) return <Frame><p>Loading this goal…</p></Frame>;
  const penaltyBps = goal.penalty_bps ?? 500;
  const amount = BigInt(goal.target_amount);
  const penalty = (amount * BigInt(penaltyBps)) / 10000n;
  const rest = amount - penalty;
  const ready = started !== null && now >= started + duration;
  const left = started === null ? duration : Math.max(0, started + duration - now);

  return (
    <Frame>
      {started === null ? (
        <>
          <h1>Break this lock?</h1>
          <p>Balance used for the example is the goal amount.</p>
          <Money base={amount} words />
          <p>Penalty {penaltyBps / 100}% goes to the saved recipient.</p>
          <Money base={penalty} words />
          <p>You would keep</p>
          <Money base={rest} words />
          <p>The wait is {wait}. Nothing is sent on this screen.</p>
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              const stamp = Date.now();
              sessionStorage.setItem(key, String(stamp));
              setStarted(stamp);
            }}
          >
            Start {wait} wait
          </button>
        </>
      ) : (
        <>
          <h1>{ready ? "The wait is over" : "Waiting"}</h1>
          <p>{ready ? "You can stop here." : `${Math.ceil(left / 1000)} seconds left`}</p>
          <Link className="btn" to="/goals">Keep my savings</Link>
          {ready ? (
            <button
              type="button"
              className="btn warn"
              onClick={() => {
                sessionStorage.setItem(key, "done");
                setBroken(true);
              }}
            >
              Break lock
            </button>
          ) : null}
          {broken ? (
            <p className="error">The savings script is not deployed, so this did not send the penalty. Your savings are still where they were.</p>
          ) : null}
        </>
      )}
    </Frame>
  );
}
