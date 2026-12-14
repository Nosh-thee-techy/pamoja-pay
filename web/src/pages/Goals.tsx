import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, Lock, LockOpen, Plus, Target } from "lucide-react";
import { api, demoTimers } from "../api/client";
import { Money } from "../components/Money";
import { Frame } from "../components/Shell";
import { Empty, PageHead, Pill, Problem, Tile } from "../components/ui";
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
      <PageHead title="Goals">Your savings share goes to one goal at a time.</PageHead>
      {goals.isLoading ? <p className="muted">Loading goals…</p> : null}
      {goals.data?.length === 0 ? (
        <section className="card">
          <Empty icon={<Target size={20} />}>No goals yet. Add one below.</Empty>
        </section>
      ) : null}
      {goals.data?.map((goal) => (
        <article key={goal.id} className="card">
          <div className="item">
            <Tile tone="savings">
              <Target size={20} />
            </Tile>
            <div className="stack-xs">
              <h2>{goal.name}</h2>
              <div className="row">
                <Pill>
                  {goal.mode === "locked" ? <Lock aria-hidden="true" size={13} /> : <LockOpen aria-hidden="true" size={13} />}
                  {goal.mode === "locked" ? "Locked" : "Flexible"}
                </Pill>
                {goal.is_current ? (
                  <Pill tone="savings">
                    <CircleCheck aria-hidden="true" size={13} /> Current
                  </Pill>
                ) : null}
              </div>
            </div>
            <span />
          </div>
          <div className="stack-xs">
            <p className="eyebrow">Target</p>
            <Money base={BigInt(goal.target_amount)} hidden={profile.hidden} />
          </div>
          {goal.is_current ? <p className="small">This goal receives future savings.</p> : null}
          {goal.mode === "locked" ? (
            <p className="muted small">A locked goal cannot be edited. The penalty and the date stay as you saved them.</p>
          ) : null}
          {!goal.is_current || goal.mode === "locked" ? (
            <div className="actions">
              {goal.is_current ? null : (
                <button
                  type="button"
                  className="btn secondary full"
                  onClick={() => void api.setCurrentGoal(goal.id).then(() => client.invalidateQueries({ queryKey: ["goals"] }))}
                >
                  Use for future savings
                </button>
              )}
              {goal.mode === "locked" ? (
                <Link className="btn ghost full" to={`/goals/${goal.id}/break`}>
                  Break lock
                </Link>
              ) : null}
            </div>
          ) : null}
        </article>
      ))}
      <section className="card">
        <h2>Add a goal</h2>
        <label className="field">
          Name
          <input value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          Amount in tUSD
          <input value={amount} inputMode="decimal" onChange={(event) => setAmount(event.target.value)} />
        </label>
        <Problem>{error}</Problem>
        <button type="button" className="btn full" onClick={() => void add()}>
          <Plus aria-hidden="true" size={18} /> Add goal
        </button>
      </section>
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

  if (!goal) return <Frame><p className="muted">Loading this goal…</p></Frame>;
  const penaltyBps = goal.penalty_bps ?? 500;
  const amount = BigInt(goal.target_amount);
  const penalty = (amount * BigInt(penaltyBps)) / 10000n;
  const rest = amount - penalty;
  const ready = started !== null && now >= started + duration;
  const left = started === null ? duration : Math.max(0, started + duration - now);
  const waited = Math.min(100, Math.round(((duration - left) / duration) * 100));

  return (
    <Frame>
      {started === null ? (
        <>
          <PageHead title="Break this lock?">Balance used for the example is the goal amount.</PageHead>
          <section className="card">
            <dl className="sum">
              <div>
                <dt>{goal.name}</dt>
                <dd>
                  <Money base={amount} words align="end" />
                </dd>
              </div>
              <div className="t-warn">
                <dt>Penalty {penaltyBps / 100}% goes to the saved recipient.</dt>
                <dd>
                  <Money base={penalty} words align="end" />
                </dd>
              </div>
              <div className="total">
                <dt>You would keep</dt>
                <dd>
                  <Money base={rest} words align="end" />
                </dd>
              </div>
            </dl>
          </section>
          <p className="muted">The wait is {wait}. Nothing is sent on this screen.</p>
          <div className="actions">
            <Link className="btn full" to="/goals">
              Keep my savings
            </Link>
            <button
              type="button"
              className="btn secondary full"
              onClick={() => {
                const stamp = Date.now();
                sessionStorage.setItem(key, String(stamp));
                setStarted(stamp);
              }}
            >
              Start {wait} wait
            </button>
          </div>
        </>
      ) : (
        <>
          <PageHead title={ready ? "The wait is over" : "Waiting"} />
          <section className="card">
            {ready ? (
              <p>You can stop here.</p>
            ) : (
              <p>
                <span className="num countdown">{Math.ceil(left / 1000)}</span> seconds left
              </p>
            )}
            <div className="progress" aria-hidden="true">
              <span style={{ width: `${waited}%` }} />
            </div>
          </section>
          <div className="actions">
            <Link className="btn full" to="/goals">
              Keep my savings
            </Link>
            {ready ? (
              <button
                type="button"
                className="btn warn full"
                onClick={() => {
                  sessionStorage.setItem(key, "done");
                  setBroken(true);
                }}
              >
                Break lock
              </button>
            ) : null}
          </div>
          {broken ? (
            <Problem>
              The savings script is not deployed, so this did not send the penalty. Your savings are still where they were.
            </Problem>
          ) : null}
        </>
      )}
    </Frame>
  );
}
