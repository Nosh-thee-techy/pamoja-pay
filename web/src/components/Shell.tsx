import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Clock, History, Home, Target, Wallet } from "lucide-react";
import { demoTimers, useMocks } from "../api/client";
import { useOnline, useProfile } from "../state/profile";
import { Speak, SignClip } from "./Access";
import { HideBalances } from "./Money";

export function TopBar({
  help,
  onHelp,
  hidden,
  onToggleHidden,
  wide = false,
}: {
  help: "read" | "listen" | "sign";
  onHelp: (next: "read" | "listen" | "sign") => void;
  hidden: boolean;
  onToggleHidden: () => void;
  wide?: boolean;
}) {
  return (
    <header className={wide ? "app wide" : "app"} style={{ paddingBottom: 0 }}>
      {useMocks ? (
        <p className="banner mock">Mock data. These figures are examples, not your account.</p>
      ) : null}
      <div className="nav-top">
        <Link to="/home">Mshahara</Link>
        <label className="stack-s">
          <span className="muted">Help</span>
          <select value={help} onChange={(event) => onHelp(event.target.value as typeof help)}>
            <option value="read">Read and type</option>
            <option value="listen">Listen and speak</option>
            <option value="sign">Sign language</option>
          </select>
        </label>
      </div>
      <div className="row">
        {demoTimers ? <span className="chip">Demo timers</span> : null}
        <HideBalances hidden={hidden} onToggle={onToggleHidden} />
      </div>
    </header>
  );
}

export function BottomNav({ intent }: { intent: "earn" | "pay" | "both" }) {
  return (
    <nav className="nav-bottom" aria-label="Main">
      <NavLink to="/home">
        <Home aria-hidden="true" size={18} /> Home
      </NavLink>
      <NavLink to="/goals">
        <Target aria-hidden="true" size={18} /> Goals
      </NavLink>
      <NavLink to="/get-paid">
        <Wallet aria-hidden="true" size={18} /> Get paid
      </NavLink>
      <NavLink to="/history">
        <History aria-hidden="true" size={18} /> History
      </NavLink>
      {intent !== "earn" ? (
        <NavLink to="/business">
          <Clock aria-hidden="true" size={18} /> Team
        </NavLink>
      ) : null}
    </nav>
  );
}

export function Frame({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const { profile, setProfile } = useProfile();
  const online = useOnline();
  const client = useQueryClient();
  const mainRef = useRef<HTMLElement>(null);
  const [savedAt, setSavedAt] = useState<number | undefined>();
  useEffect(() => {
    const update = () => {
      const times = client
        .getQueryCache()
        .findAll()
        .map((query) => query.state.dataUpdatedAt)
        .filter((time) => time > 0);
      setSavedAt(times.length > 0 ? Math.max(...times) : undefined);
    };
    update();
    return client.getQueryCache().subscribe(update);
  }, [client]);
  return (
    <>
      <TopBar
        help={profile.help}
        onHelp={(help) => setProfile({ help })}
        hidden={profile.hidden}
        onToggleHidden={() => setProfile({ hidden: !profile.hidden })}
        wide={wide}
      />
      <main ref={mainRef} className={wide ? "app wide stack" : "app stack"}>
        {online ? null : <OfflineNote at={savedAt} />}
        {profile.help === "listen" ? (
          <Speak read={() => mainRef.current?.innerText || "Mshahara"} />
        ) : null}
        {profile.help === "sign" ? <SignClip step="screen" /> : null}
        {children}
      </main>
      <BottomNav intent={profile.intent} />
    </>
  );
}
export function Skeleton({ label }: { label: string }) {
  return (
    <div className="skeleton" role="status">
      {label}
    </div>
  );
}

export function OfflineNote({ at }: { at: number | undefined }) {
  const when = at ? new Date(at).toLocaleString() : "an earlier visit";
  return (
    <p className="banner" role="status">
      You are offline. Showing what we last loaded at {when}. Sending money is turned off until you
      are back online.
    </p>
  );
}
