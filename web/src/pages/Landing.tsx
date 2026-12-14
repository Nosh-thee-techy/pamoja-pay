import { lazy, Suspense, useMemo, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, FlaskConical } from "lucide-react";
import { Band, BucketTile, bucketWord } from "../components/Band";
import { Money } from "../components/Money";
import { Mark } from "../components/ui";
import { formatTusd } from "../lib/money";
import { DEFAULT_SPLIT, percentLabel, splitAmount } from "../lib/split";

const HeroMotion = lazy(() => import("../components/HeroMotion"));
const MIN = 100;
const MAX = 10000;

function lowEnd(): boolean {
  const cores = navigator.hardwareConcurrency ?? 8;
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return reduce || cores <= 2 || saveData === true;
}

// The landing is the only dark screen. It makes one promise, offers one main
// action, and lets a visitor move a payment through the split before signing up.
export function Landing() {
  const [whole, setWhole] = useState(1000);
  const amount = BigInt(whole) * 1_000_000n;
  const split = useMemo(() => splitAmount(amount, DEFAULT_SPLIT), [amount]);
  const fancy = !lowEnd();
  const picture = (
    <Band
      needs={DEFAULT_SPLIT.needs}
      wants={DEFAULT_SPLIT.wants}
      savings={DEFAULT_SPLIT.savings}
      title={`Needs ${split.needs}, wants ${split.wants}, savings ${split.savings}`}
    />
  );
  return (
    <main className="land on-dark">
      <div className="land-wrap">
        <nav className="land-nav" aria-label="Landing">
          <span className="brand">
            <Mark size={32} /> Mshahara
          </span>
          <Link className="btn ghost sm" to="/start">
            Sign in
          </Link>
        </nav>
        <div className="land-grid">
          <section className="land-copy">
            <p className="pill">
              <FlaskConical aria-hidden="true" size={14} /> Test money on Cardano preprod
            </p>
            <h1>No salary? Make your own.</h1>
            <p className="lead">Get paid, make it last, and prove you earned it.</p>
            <div className="land-cta">
              <Link className="btn light" to="/start?intent=earn">
                Get my pay link <ArrowRight aria-hidden="true" size={20} />
              </Link>
              <Link className="btn ghost" to="/start?intent=pay">
                Pay a team
              </Link>
            </div>
          </section>
          <section className="demo" aria-label="Try the split">
            <label className="eyebrow" htmlFor="try-amount">
              Try an amount
            </label>
            <Money base={amount} large />
            <input
              id="try-amount"
              className="range"
              type="range"
              min={MIN}
              max={MAX}
              step={100}
              value={whole}
              aria-valuetext={formatTusd(amount)}
              style={{ "--at": `${((whole - MIN) / (MAX - MIN)) * 100}%` } as CSSProperties}
              onChange={(event) => setWhole(Number(event.target.value))}
            />
            {fancy ? (
              <Suspense fallback={picture}>
                <HeroMotion>{picture}</HeroMotion>
              </Suspense>
            ) : (
              picture
            )}
            <ul className="rows">
              {(["needs", "wants", "savings"] as const).map((kind) => (
                <li className="item" key={kind}>
                  <BucketTile kind={kind} />
                  <div>
                    <p className="item-title">{bucketWord(kind)}</p>
                    <p className="item-sub">{percentLabel(DEFAULT_SPLIT[kind])} of each payment</p>
                  </div>
                  <Money base={split[kind]} align="end" />
                </li>
              ))}
            </ul>
          </section>
        </div>
        <section className="stack">
          <h2>How it works</h2>
          <ol className="how">
            <li>
              <span>Share a pay link.</span>
            </li>
            <li>
              <span>The payment splits into needs, wants, and savings before it can be spent.</span>
            </li>
            <li>
              <span>You see what is ready and what is still waiting.</span>
            </li>
          </ol>
        </section>
        <p className="land-foot">
          Test money on the Cardano preprod network. Not a bank, and not real shillings. KSh figures are a guide at a
          demo rate, not a live rate.
        </p>
      </div>
    </main>
  );
}
