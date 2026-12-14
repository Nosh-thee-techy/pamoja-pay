import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowDownToLine, Clock, Lock, LockOpen, ReceiptText, Target } from "lucide-react";
import { api } from "../api/client";
import { BucketTile, SplitBar, bucketWord } from "../components/Band";
import { Money } from "../components/Money";
import { Frame, Skeleton } from "../components/Shell";
import { Avatar, Empty, Problem, Tile } from "../components/ui";
import { dayLabel, newestFirst } from "../lib/dates";
import { formatTusd } from "../lib/money";
import { opensIn, plainError } from "../lib/flow";
import { useProfile } from "../state/profile";

// One figure leads: what can be taken now. Everything below explains it.
export function Home() {
  const { profile } = useProfile();
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => api.dashboard() });
  const plan = useQuery({ queryKey: ["plan"], queryFn: () => api.plan() });
  const history = useQuery({ queryKey: ["history"], queryFn: () => api.history() });
  if (dash.isLoading || plan.isLoading) return <Frame><Skeleton label="Loading your home" /></Frame>;
  if (dash.isError) return <Frame><Problem>{plainError(dash.error)}</Problem></Frame>;
  const data = dash.data;
  if (!data) return null;
  const now = new Date();
  const payments = history.data?.payments ?? [];
  const goal = data.goal;
  const goalTarget = goal ? BigInt(goal.target) : 0n;
  const goalPercent = goal && goalTarget > 0n ? Math.min(100, Number((BigInt(goal.saved) * 100n) / goalTarget)) : 0;
  return (
    <Frame>
      <section className="hero-card on-dark">
        <div className="stack-s">
          <h1 className="eyebrow">Available now</h1>
          <Money base={BigInt(data.available_now)} hidden={profile.hidden} size="hero" />
        </div>
        <ul className="hero-facts">
          <li>
            <Lock aria-hidden="true" size={16} />
            {profile.hidden ? "Locked amount hidden" : `${formatTusd(BigInt(data.locked))} still locked`}
          </li>
          {data.next_unlock ? (
            <li>
              <Clock aria-hidden="true" size={16} />
              {opensIn(data.next_unlock, now, "The next money")}
            </li>
          ) : null}
        </ul>
        <div className="actions two">
          <Link className="btn light" to="/claim">
            <ArrowDownToLine aria-hidden="true" size={18} /> Claim
          </Link>
          <Link className="btn ghost" to="/get-paid">
            Get paid
          </Link>
        </div>
      </section>

      {plan.data ? (
        <section className="card">
          <h2>How each payment splits</h2>
          <SplitBar needs={plan.data.needs_bps} wants={plan.data.wants_bps} savings={plan.data.savings_bps} />
          {data.buckets.length > 0 ? (
            <ul className="rows">
              {data.buckets.map((bucket) => {
                const open = !bucket.unlock_at || new Date(bucket.unlock_at).getTime() <= now.getTime();
                const Status = open ? LockOpen : Clock;
                return (
                  <li className="item" key={bucket.id}>
                    <BucketTile kind={bucket.kind} />
                    <div>
                      <p className="item-title">{bucketWord(bucket.kind)}</p>
                      <p className="item-sub">
                        <Status aria-hidden="true" size={14} />
                        {bucket.unlock_at
                          ? opensIn(bucket.unlock_at, now, bucket.kind === "needs" ? "Rent money" : bucketWord(bucket.kind))
                          : "Ready when you are"}
                      </p>
                    </div>
                    <Money base={BigInt(bucket.amount)} hidden={profile.hidden} align="end" />
                  </li>
                );
              })}
            </ul>
          ) : null}
        </section>
      ) : null}

      {goal ? (
        <section className="card t-savings">
          <div className="card-head">
            <h2>{goal.name ?? "Savings goal"}</h2>
            <Link to="/goals">Goals</Link>
          </div>
          <div className="item">
            <Tile tone="savings">
              <Target size={20} />
            </Tile>
            <Money base={BigInt(goal.saved)} hidden={profile.hidden} />
            <p className="num">{goalPercent}%</p>
          </div>
          <div className="progress" role="img" aria-label={`${goalPercent}% of the goal saved`}>
            <span style={{ width: `${goalPercent}%` }} />
          </div>
          <p className="meta">
            {profile.hidden ? "of a hidden target" : `of ${formatTusd(goalTarget)}`}
          </p>
        </section>
      ) : null}

      <section className="card">
        <div className="card-head">
          <h2>Last payments</h2>
          <Link to="/history">History</Link>
        </div>
        {history.isSuccess && payments.length === 0 ? (
          <Empty icon={<ReceiptText size={20} />}>No payments yet. Share your link.</Empty>
        ) : (
          <ul className="rows">
            {newestFirst(payments).slice(0, 5).map((payment) => (
              <li className="item" key={payment.tx_hash}>
                <Avatar name={payment.payer} />
                <div>
                  <p className="item-title">{payment.payer}</p>
                  <p className="item-sub">{dayLabel(payment.date)}</p>
                </div>
                <p className="num">{profile.hidden ? "hidden" : formatTusd(BigInt(payment.amount))}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Frame>
  );
}
