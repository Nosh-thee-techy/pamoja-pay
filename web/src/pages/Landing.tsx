import { lazy, Suspense, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Band, BucketIcon, bucketWord } from "../components/Band";
import { Money } from "../components/Money";
import { DEFAULT_SPLIT, splitAmount } from "../lib/split";

const HeroMotion = lazy(() => import("../components/HeroMotion"));

function lowEnd(): boolean {
  const cores = navigator.hardwareConcurrency ?? 8;
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return reduce || cores <= 2 || saveData === true;
}

// The landing is the only dark, dimensional screen. The 3D tilt is a tiny
// module so a slow phone still gets the static picture.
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
    <main className="hero">
      <div className="wrap">
        <nav className="hero-nav" aria-label="Landing">
          <strong>Mshahara</strong>
          <Link to="/start">Sign in</Link>
        </nav>
        <h1>No salary? Make your own.</h1>
        <p>Get paid, make it last, and prove you earned it.</p>
        {fancy ? (
          <Suspense fallback={picture}>
            <HeroMotion>{picture}</HeroMotion>
          </Suspense>
        ) : (
          picture
        )}
        <label className="field">
          Try an amount
          <input
            type="range"
            min={100}
            max={10000}
            step={100}
            value={whole}
            onChange={(event) => setWhole(Number(event.target.value))}
          />
        </label>
        <Money base={amount} large />
        <div className="stack-s">
          {(["needs", "wants", "savings"] as const).map((kind) => (
            <div className="bucket" key={kind}>
              <BucketIcon kind={kind} />
              <span>{bucketWord(kind)}</span>
              <Money base={split[kind]} />
            </div>
          ))}
        </div>
        <div className="stack">
          <Link className="btn full" to="/start?intent=earn">
            Get my pay link
          </Link>
          <Link className="btn secondary full" to="/start?intent=pay">
            Pay a team
          </Link>
          <Link className="btn secondary full" to="/start">
            Sign in
          </Link>
        </div>
        <ol className="steps">
          <li>
            <b>1</b>
            <span>Share a pay link.</span>
          </li>
          <li>
            <b>2</b>
            <span>The payment splits into needs, wants, and savings before it can be spent.</span>
          </li>
          <li>
            <b>3</b>
            <span>You see what is ready and what is still waiting.</span>
          </li>
        </ol>
        <p>Test money on the Cardano preprod network. Not a bank, and not real shillings.</p>
      </div>
    </main>
  );
}
