import type { ReactNode } from "react";

// Static picture when motion is reduced, the device is small, or this file
// fails to load. The tilt is CSS only so the extra download stays tiny.
export default function HeroMotion({ children }: { children: ReactNode }) {
  return <div className="hero-stage">{children}</div>;
}
