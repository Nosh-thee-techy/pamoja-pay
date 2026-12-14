import type { ReactNode } from "react";
import { ArrowLeft, Check, CircleAlert, Info } from "lucide-react";

// The mark is the product in one picture: one payment, three shares.
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <rect width="28" height="28" rx="8" fill="#101b33" />
      <rect x="6" y="6.5" width="16" height="4" rx="2" fill="#8dbaff" />
      <rect x="6" y="12" width="11" height="4" rx="2" fill="#ffa3ca" />
      <rect x="6" y="17.5" width="7" height="4" rx="2" fill="#66deb6" />
    </svg>
  );
}

export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="page-head">
      <h1>{title}</h1>
      {children ? <p>{children}</p> : null}
    </header>
  );
}

export type Tone = "needs" | "wants" | "savings" | "warn";

export function Tile({ tone, children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={tone ? `tile t-${tone}` : "tile"} aria-hidden="true">
      {children}
    </span>
  );
}

export function Pill({ tone, children }: { tone?: Tone; children: ReactNode }) {
  return <span className={tone ? `pill t-${tone}` : "pill"}>{children}</span>;
}

export function Avatar({ name, large = false }: { name: string; large?: boolean }) {
  return (
    <span className={large ? "avatar lg" : "avatar"} aria-hidden="true">
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

// A problem is announced, and carries an icon so it is not told by colour alone.
export function Problem({ children, id }: { children: ReactNode; id?: string }) {
  if (!children) return null;
  return (
    <p className="note error" role="alert" id={id}>
      <CircleAlert aria-hidden="true" size={18} />
      <span>{children}</span>
    </p>
  );
}

export function Note({ children, caution = false }: { children: ReactNode; caution?: boolean }) {
  return (
    <p className={caution ? "note caution" : "note"} role="status">
      <Info aria-hidden="true" size={18} />
      <span>{children}</span>
    </p>
  );
}

export function Empty({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="empty">
      <Tile>{icon}</Tile>
      <p>{children}</p>
    </div>
  );
}

export function Option({
  icon,
  title,
  sub,
  pressed,
  onSelect,
}: {
  icon?: ReactNode;
  title: string;
  sub?: string;
  pressed: boolean;
  onSelect: () => void;
}) {
  return (
    <button type="button" className="option" aria-pressed={pressed} onClick={onSelect}>
      {icon ?? <span />}
      <span>
        <span className="option-title">{title}</span>
        {sub ? <span className="option-sub">{sub}</span> : null}
      </span>
      <span className="option-check" aria-hidden="true">
        <Check size={16} strokeWidth={3} />
      </span>
    </button>
  );
}

// Sign-up and plan set-up share one frame: where you are, the question, one way forward.
export function Wizard({
  step,
  total,
  onBack,
  children,
  footer,
}: {
  step: number;
  total: number;
  onBack?: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <main className="screen wizard">
      <header className="wizard-head">
        {onBack ? (
          <button type="button" className="icon-btn" aria-label="Back" onClick={onBack}>
            <ArrowLeft aria-hidden="true" size={20} />
          </button>
        ) : (
          <span className="brand">
            <Mark size={32} />
          </span>
        )}
        <div className="progress" aria-hidden="true">
          <span style={{ width: `${((step + 1) / total) * 100}%` }} />
        </div>
        <p className="meta">
          Step {step + 1} of {total}
        </p>
      </header>
      <div className="wizard-body">{children}</div>
      <footer className="wizard-foot">{footer}</footer>
    </main>
  );
}
