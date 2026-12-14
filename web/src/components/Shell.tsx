import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { FlaskConical, Hand, HandCoins, History, Home, Target, Type, Users, Volume2, WifiOff } from "lucide-react";
import { demoTimers, useMocks } from "../api/client";
import { DEMO_KES_PER_TUSD } from "../lib/money";
import { useOnline, useProfile, type Help } from "../state/profile";
import { Speak, SignClip } from "./Access";
import { HideBalances } from "./Money";
import { Guide } from "./Guide";
import { Mark } from "./ui";

const HELP: Array<{ id: Help; label: string; Icon: typeof Type }> = [
  { id: "read", label: "Read and type", Icon: Type },
  { id: "listen", label: "Listen and speak", Icon: Volume2 },
  { id: "sign", label: "Sign language", Icon: Hand },
];

export function TopBar({
  help,
  onHelp,
  hidden,
  onToggleHidden,
  wide = false,
}: {
  help: Help;
  onHelp: (next: Help) => void;
  hidden: boolean;
  onToggleHidden: () => void;
  wide?: boolean;
}) {
  return (
    <header className={wide ? "topbar wide" : "topbar"}>
      <div className="topbar-row">
        <Link className="brand" to="/home">
          <Mark /> Mshahara
        </Link>
        <div className="topbar-actions">
          <div className="seg" role="group" aria-label="Help">
            {HELP.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={help === id}
                aria-label={label}
                title={label}
                onClick={() => onHelp(id)}
              >
                <Icon aria-hidden="true" size={18} />
              </button>
            ))}
          </div>
          <HideBalances hidden={hidden} onToggle={onToggleHidden} />
        </div>
      </div>
      {useMocks || demoTimers ? (
        <p className="demo-strip">
          <FlaskConical aria-hidden="true" size={16} />
          <span>
            {useMocks ? "Mock data. These figures are examples, not your account. " : null}
            {demoTimers ? "Demo timers: waits are minutes, not days." : null}
          </span>
        </p>
      ) : null}
    </header>
  );
}

const TABS = [
  { to: "/home", label: "Home", Icon: Home },
  { to: "/goals", label: "Goals", Icon: Target },
  { to: "/get-paid", label: "Get paid", Icon: HandCoins },
  { to: "/history", label: "History", Icon: History },
];

export function BottomNav({ intent }: { intent: "earn" | "pay" | "both" }) {
  const tabs = intent === "earn" ? TABS : [...TABS, { to: "/business", label: "Team", Icon: Users }];
  return (
    <nav className="tabbar" aria-label="Main">
      <div className="tabbar-inner">
        <span className="brand tabbar-brand">
          <Mark /> Mshahara
        </span>
        {tabs.map(({ to, label, Icon }) => (
          <NavLink key={to} to={to}>
            <span className="tab-icon">
              <Icon aria-hidden="true" size={20} />
            </span>
            {label}
          </NavLink>
        ))}
      </div>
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
    <div className="shell">
      <TopBar
        help={profile.help}
        onHelp={(help) => setProfile({ help })}
        hidden={profile.hidden}
        onToggleHidden={() => setProfile({ hidden: !profile.hidden })}
        wide={wide}
      />
      <main ref={mainRef} className={wide ? "screen wide" : "screen"}>
        {online ? null : <OfflineNote at={savedAt} />}
        {profile.help === "listen" ? (
          <Speak read={() => mainRef.current?.innerText || "Mshahara"} />
        ) : null}
        {profile.help === "sign" ? <SignClip step="screen" /> : null}
        {children}
        <RateNote />
      </main>
      <Guide />
      <BottomNav intent={profile.intent} />
    </div>
  );
}

// Said once per screen so the figures above it can stay short.
export function RateNote() {
  return (
    <p className="footnote">
      tUSD is test money on the Cardano preprod network. KSh figures are a guide at a demo rate of KSh{" "}
      {DEMO_KES_PER_TUSD.toString()} to 1 tUSD, not a live rate.
    </p>
  );
}

export function Skeleton({ label }: { label: string }) {
  return (
    <div className="skeleton" role="status">
      <span className="sr-only">{label}</span>
      <i />
      <i />
      <i />
    </div>
  );
}

export function OfflineNote({ at }: { at: number | undefined }) {
  const when = at ? new Date(at).toLocaleString() : "an earlier visit";
  return (
    <p className="note caution" role="status">
      <WifiOff aria-hidden="true" size={18} />
      <span>
        You are offline. Showing what we last loaded at {when}. Sending money is turned off until you
        are back online.
      </span>
    </p>
  );
}
