import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChartNoAxesColumn, Download, ReceiptText } from "lucide-react";
import { api } from "../api/client";
import { Money } from "../components/Money";
import { Frame, Skeleton } from "../components/Shell";
import { Avatar, Empty, PageHead, Problem } from "../components/ui";
import { barPercent, dayLabel, monthName, newestFirst } from "../lib/dates";
import { plainError } from "../lib/flow";
import { formatTusd } from "../lib/money";
import { useProfile } from "../state/profile";

export function History() {
  const { profile } = useProfile();
  const history = useQuery({ queryKey: ["history"], queryFn: () => api.history() });
  if (history.isLoading) return <Frame><Skeleton label="Loading payment history" /></Frame>;
  if (history.isError) return <Frame><Problem>{plainError(history.error)}</Problem></Frame>;
  const data = history.data;
  const months = data?.months ?? [];
  const payments = data?.payments ?? [];
  const most = months.reduce((top, month) => (BigInt(month.total) > top ? BigInt(month.total) : top), 0n);
  const people = data?.distinct_payers ?? 0;
  return (
    <Frame>
      <PageHead title="Payment history">Only payments through Mshahara. Not a credit score.</PageHead>
      <div className="stats">
        <div className="stat">
          <p className="num">{people}</p>
          <p className="meta">{people === 1 ? "person has paid you here" : "people have paid you here"}</p>
        </div>
        <div className="stat">
          <p className="num">{months.length}</p>
          <p className="meta">{months.length === 1 ? "month with payments" : "months with payments"}</p>
        </div>
      </div>
      <section className="card">
        <h2>By month</h2>
        {months.length === 0 ? (
          <Empty icon={<ReceiptText size={20} />}>No payments yet.</Empty>
        ) : (
          <ul className="rows">
            {months.map((month) => (
              <li key={month.month} className="month">
                <div className="between">
                  <div>
                    <p className="item-title">{monthName(month.month)}</p>
                    <p className="item-sub">
                      {month.payers} {month.payers === 1 ? "payer" : "payers"}
                    </p>
                  </div>
                  <Money base={BigInt(month.total)} hidden={profile.hidden} align="end" />
                </div>
                {profile.hidden ? null : (
                  <div className="meter-track" aria-hidden="true">
                    <i style={{ width: `${barPercent(BigInt(month.total), most)}%` }} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {payments.length > 0 ? (
        <section className="card">
          <h2>Payments</h2>
          <ul className="rows">
            {newestFirst(payments).map((payment) => (
              <li className="item" key={payment.tx_hash}>
                <Avatar name={payment.payer} />
                <div>
                  <p className="item-title">{payment.payer}</p>
                  <p className="item-sub">{dayLabel(payment.date, true)}</p>
                </div>
                <p className="num">{profile.hidden ? "hidden" : formatTusd(BigInt(payment.amount))}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <div className="actions">
        <button
          type="button"
          className="btn full"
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
          <Download aria-hidden="true" size={18} /> Download CSV
        </button>
        <Link className="btn secondary full" to="/insights">
          <ChartNoAxesColumn aria-hidden="true" size={18} /> See the comparison
        </Link>
      </div>
    </Frame>
  );
}
