import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { Money } from "../components/Money";
import { Frame } from "../components/Shell";
import { plainError } from "../lib/flow";
import { useProfile } from "../state/profile";

export function History() {
  const { profile } = useProfile();
  const history = useQuery({ queryKey: ["history"], queryFn: () => api.history() });
  if (history.isLoading) return <Frame><p>Loading payment history…</p></Frame>;
  if (history.isError) return <Frame><p className="error">{plainError(history.error)}</p></Frame>;
  const data = history.data;
  return (
    <Frame>
      <h1>Payment history</h1>
      <p>Only payments through Mshahara. Not a credit score.</p>
      {data?.months.map((month) => (
        <article key={month.month} className="card stack-s">
          <h2>{month.month}</h2>
          <Money base={BigInt(month.total)} hidden={profile.hidden} />
          <p>{month.payers} payers</p>
        </article>
      ))}
      <p>{data?.distinct_payers ?? 0} people have paid you here.</p>
      <Link className="btn secondary" to="/insights">See the comparison</Link>
      <button
        type="button"
        className="btn"
        onClick={() => void api.exportCsv().then((csv) => {
          const blob = new Blob([csv], { type: "text/csv" });
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url;
          link.download = "mshahara-history.csv";
          link.click();
          URL.revokeObjectURL(url);
        })}
      >
        Download CSV
      </button>
    </Frame>
  );
}
