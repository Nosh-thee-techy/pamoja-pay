import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { Frame } from "../components/Shell";
import { plainError } from "../lib/flow";
import { formatTusd } from "../lib/money";

export function Insights() {
  const insights = useQuery({ queryKey: ["insights"], queryFn: () => api.insights() });
  if (insights.isLoading) return <Frame><p>Loading your comparison…</p></Frame>;
  if (insights.isError) return <Frame><p className="error">{plainError(insights.error)}</p></Frame>;
  const data = insights.data;
  const max = data?.changes.reduce((biggest, change) => {
    const size = BigInt(change.current) < 0n ? -BigInt(change.current) : BigInt(change.current);
    return size > biggest ? size : biggest;
  }, 1n) ?? 1n;
  const sentences = (data?.summary ?? "").split(/(?<=\.)\s/).filter(Boolean).slice(0, 3);
  return (
    <Frame>
      <h1>Insights</h1>
      <p className="muted">Estimates. The numbers come from the totals you saved, not a judgement.</p>
      {sentences.map((sentence) => <p key={sentence}>{sentence}</p>)}
      {data?.changes.map((change) => {
        const current = BigInt(change.current);
        const width = Number((current < 0n ? -current : current) * 100n / max);
        return (
          <div key={change.category} className="stack-s">
            <p>{change.category}: {formatTusd(current)}</p>
            <div className="bar" aria-hidden="true"><i style={{ width: `${width}%`, background: "var(--ink)" }} /></div>
          </div>
        );
      })}
    </Frame>
  );
}
