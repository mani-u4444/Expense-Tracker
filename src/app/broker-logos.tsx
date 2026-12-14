"use client";

import type { BrokerId } from "@/lib/brokers/types";

/** Compact geometric SVG brand marks for the 5 supported Indian stockbrokers. */
export function BrokerLogo({ id, size = 34 }: { id: BrokerId; size?: number }) {
  const s = { width: size, height: size };
  if (id === "upstox") {
    return (
      <span className="bp-logo" style={{ ...s, background: "#6b3fa0" }} aria-hidden>
        <svg viewBox="0 0 32 32" width={size * 0.64} height={size * 0.64} fill="none">
          <path d="M8 10v7.5a8 8 0 0 0 16 0V10" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M19.5 11.5L24 7m0 0h-4.5M24 7v4.5" stroke="#d9c2ff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }
  if (id === "zerodha") {
    return (
      <span className="bp-logo" style={{ ...s, background: "#387ed1" }} aria-hidden>
        <svg viewBox="0 0 32 32" width={size * 0.62} height={size * 0.62} fill="none">
          <path d="M7 9h10l-8 14h16l-6-10" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }
  if (id === "angelone") {
    return (
      <span className="bp-logo" style={{ ...s, background: "#f26522" }} aria-hidden>
        <svg viewBox="0 0 32 32" width={size * 0.62} height={size * 0.62} fill="none">
          <path d="M8 23L16 8l8 15" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M11.5 18h9" stroke="#ffd8c2" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      </span>
    );
  }
  if (id === "fyers") {
    return (
      <span className="bp-logo" style={{ ...s, background: "#1e4e8c" }} aria-hidden>
        <svg viewBox="0 0 32 32" width={size * 0.62} height={size * 0.62} fill="none">
          <path d="M10 24V8h13M10 15.5h9.5" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="22.5" cy="22" r="2.2" fill="#63b3ed" />
        </svg>
      </span>
    );
  }
  return (
    <span className="bp-logo" style={{ ...s, background: "#00b386" }} aria-hidden>
      <svg viewBox="0 0 32 32" width={size * 0.62} height={size * 0.62} fill="none">
        <path d="M10 8h5.5a8 8 0 0 1 0 16H10V8Z" stroke="#fff" strokeWidth="3" strokeLinejoin="round" />
        <path d="M14 16h6" stroke="#b8f5e3" strokeWidth="2.6" strokeLinecap="round" />
      </svg>
    </span>
  );
}
