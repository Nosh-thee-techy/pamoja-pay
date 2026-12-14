import { useQuery } from "@tanstack/react-query";
import { ArrowDownRight, ArrowUpRight, ChartNoAxesColumn, Minus } from "lucide-react";
import { api } from "../api/client";
import { BucketTile, bucketWord } from "../components/Band";
import { Frame, Skeleton } from "../components/Shell";
import { Empty, PageHead, Pill, Problem, Tile } from "../components/ui";
import { barPercent, monthName } from "../lib/dates";
import { plainError } from "../lib/flow";
import { formatTusd } from "../lib/money";

const size = (value: bigint) => (value < 0n ? -value : value);
const isBucket = (name: string): name is "needs" | "wants" | "savings" =>
  name === "needs" || name === "wants" || name === "savings";

// Each category shows this month beside the one before on one scale. The
// figures and the direction are written out, so nothing depends on the bars.
export function Insights() {
  const insights = useQuery({ queryKey: ["insights"], queryFn: () => api.insights() });
  if (insights.isLoading) return <Frame><Skeleton label="Loading your comparison" /></Frame>;
  if (insights.isError) return <Frame><Problem>{plainError(insights.error)}</Problem></Frame>;
  const data = insights.data;
  const changes = data?.changes ?? [];
  const before = data?.previous ? monthName(data.previous) : null;
  const max = changes.reduce((biggest, change) => {
    const now = size(BigInt(change.current));
    const then = before ? size(BigInt(change.previous)) : 0n;
    const top = now > then ? now : then;
    return top > biggest ? top : biggest;
  }, 0n);
  const sentences = (data?.summary ?? "").split(/(?<=\.)\s/).filter(Boolean).slice(0, 3);
  const month = data ? monthName(data.month) : "This month";
  return (
    <Frame>
      <PageHead title="Insights">Estimates. The numbers come from the totals you saved, not a judgement.</PageHead>
      {sentences.length > 0 ? (
        <section className="card">
          <p className="eyebrow">{before ? `${month} against ${before}` : month}</p>
          {sentences.map((sentence) => (
            <p key={sentence}>{sentence}</p>
          ))}
        </section>
      ) : null}
      {changes.length === 0 ? (
        <section className="card">
          <Empty icon={<ChartNoAxesColumn size={20} />}>No totals saved yet.</Empty>
        </section>
      ) : null}
      {changes.map((change) => {
        const current = BigInt(change.current);
        const previous = BigInt(change.previous);
        const delta = BigInt(change.delta);
        const bucket = isBucket(change.category) ? change.category : null;
        const Arrow = delta > 0n ? ArrowUpRight : delta < 0n ? ArrowDownRight : Minus;
        return (
          <section key={change.category} className="card">
            <div className="item">
              {bucket ? <BucketTile kind={bucket} /> : <Tile>{change.category.charAt(0).toUpperCase()}</Tile>}
              <h2>{bucket ? bucketWord(bucket) : change.category}</h2>
              {before ? (
                <Pill>
                  <Arrow aria-hidden="true" size={14} />
                  {delta === 0n ? "No change" : `${delta > 0n ? "Up" : "Down"} ${formatTusd(size(delta))}`}
                </Pill>
              ) : (
                <span />
              )}
            </div>
            <div className={bucket ? `meter t-${bucket}` : "meter"}>
              <div className="between small">
                <span className="muted">{month}</span>
                <span className="num">{formatTusd(current)}</span>
              </div>
              <div className="meter-track" aria-hidden="true">
                <i style={{ width: `${barPercent(current, max)}%` }} />
              </div>
              {before ? (
                <>
                  <div className="between small">
                    <span className="muted">{before}</span>
                    <span className="num">{formatTusd(previous)}</span>
                  </div>
                  <div className="meter-track" aria-hidden="true">
                    <i className="before" style={{ width: `${barPercent(previous, max)}%` }} />
                  </div>
                </>
              ) : null}
            </div>
          </section>
        );
      })}
    </Frame>
  );
}
