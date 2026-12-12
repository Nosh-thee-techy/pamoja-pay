import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { Band, BucketIcon, bucketWord } from "../components/Band";
import { Money } from "../components/Money";
import { Frame, Skeleton } from "../components/Shell";
import { formatTusd } from "../lib/money";
import { opensIn, plainError } from "../lib/flow";
import { useProfile } from "../state/profile";

export function Home() {
  const { profile } = useProfile();
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => api.dashboard() });
  const plan = useQuery({ queryKey: ["plan"], queryFn: () => api.plan() });
  const history = useQuery({ queryKey: ["history"], queryFn: () => api.history() });
  if (dash.isLoading || plan.isLoading) return <Frame><Skeleton label="Loading your home" /></Frame>;
  if (dash.isError) return <Frame><p className="error">{plainError(dash.error)}</p></Frame>;
  const data = dash.data;
  if (!data) return null;
  const empty = data.available_now === "0" && data.locked === "0" && (history.data?.payments.length ?? 0) === 0;
  return (
    <Frame>
      <h1>Available now</h1>
      <Money base={BigInt(data.available_now)} hidden={profile.hidden} large />
      <Link className="btn" to="/claim">Claim</Link>
      {plan.data ? <Band needs={plan.data.needs_bps} wants={plan.data.wants_bps} savings={plan.data.savings_bps} /> : null}
      {(data.buckets.length > 0 ? data.buckets : []).map((bucket) => (
        <div className="bucket" key={bucket.id}>
          <BucketIcon kind={bucket.kind} />
          <div>
            <strong>{bucketWord(bucket.kind)}</strong>
            <p className="muted">
              {bucket.unlock_at
                ? opensIn(bucket.unlock_at, new Date(), bucket.kind === "needs" ? "Rent money" : bucketWord(bucket.kind))
                : "Ready when you are"}
            </p>
          </div>
          <Money base={BigInt(bucket.amount)} hidden={profile.hidden} />
        </div>
      ))}
      {data.next_unlock ? <p>{opensIn(data.next_unlock, new Date(), "The next money")}</p> : null}
      {data.goal ? (
        <section className="card stack-s">
          <h2>{data.goal.name ?? "Savings goal"}</h2>
          <Money base={BigInt(data.goal.saved)} hidden={profile.hidden} />
          <p className="muted">
            {profile.hidden ? "of a hidden target" : `of ${formatTusd(BigInt(data.goal.target))}`}
          </p>
          <Link to="/goals">Goals</Link>
        </section>
      ) : null}
      <section className="stack-s">
        <h2>Last payments</h2>
        {empty ? <p>No payments yet. Share your link.</p> : null}
        {history.data?.payments.slice(-5).reverse().map((payment) => (
          <p key={payment.tx_hash}>
            {payment.payer} · {profile.hidden ? "hidden" : formatTusd(BigInt(payment.amount))}
          </p>
        ))}
      </section>
    </Frame>
  );
}
