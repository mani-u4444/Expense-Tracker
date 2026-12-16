"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, LogOut, Settings2, UserRound, Wand2 } from "lucide-react";

export type ProfileInfo = { name: string; email: string; phone: string; avatar: string };

type Props = {
  connected: boolean;
  profile: ProfileInfo;
  onProfile: () => void;
  onSettings: () => void;
  onLogout: () => void;
};

/** Avatar + dropdown in the top bar: My Profile, Settings, Log out. */
export default function ProfileMenu({ connected, profile, onProfile, onSettings, onLogout }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => { if (root.current && !root.current.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [open]);
  const displayName = connected ? profile.name || profile.email.split("@")[0] || "My account" : "Demo workspace";
  return (
    <div className="profile-menu" ref={root}>
      <button className="profile-trigger" aria-haspopup="menu" aria-expanded={open} aria-label="Account menu" onClick={() => setOpen(value => !value)}>
        <Avatar profile={profile} fallback={displayName} />
        <ChevronDown size={14} className={`profile-caret ${open ? "flip" : ""}`} />
      </button>
      {open && (
        <div className="profile-dropdown" role="menu">
          <div className="profile-dropdown-head">
            <Avatar profile={profile} fallback={displayName} large />
            <div><strong>{displayName}</strong><small>{connected ? profile.email || "Personal account" : "Sample records · this browser only"}</small></div>
          </div>
          <button role="menuitem" onClick={() => { setOpen(false); onProfile(); }}><UserRound size={16} /><span><strong>My Profile</strong><small>{connected ? "Photo, name and contact details" : "View profile options"}</small></span></button>
          <button role="menuitem" onClick={() => { setOpen(false); onSettings(); }}><Settings2 size={16} /><span><strong>Settings</strong><small>Appearance, notifications, data</small></span></button>
          <div className="profile-dropdown-sep" />
          <button role="menuitem" className="profile-danger" onClick={() => { setOpen(false); onLogout(); }}><LogOut size={16} /><span><strong>{connected ? "Log out" : "Exit demo"}</strong><small>{connected ? "Return to the welcome page" : "Back to the welcome page"}</small></span></button>
        </div>
      )}
    </div>
  );
}

export function Avatar({ profile, fallback, large = false }: { profile: ProfileInfo; fallback: string; large?: boolean }) {
  const initial = (profile.name || fallback || "D").trim()[0]?.toUpperCase() || "D";
  if (profile.avatar) return <span className={`avatar-img ${large ? "large" : ""}`} style={{ backgroundImage: `url(${profile.avatar})` }} aria-hidden />;
  return <span className={`top-avatar ${large ? "large" : ""}`} aria-hidden>{initial}</span>;
}

export function DemoProfileBadge() {
  return <span className="demo-profile-badge"><Wand2 size={12} /> Demo</span>;
}
