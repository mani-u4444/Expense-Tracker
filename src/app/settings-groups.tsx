"use client";

import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export type SettingsGroupInfo = { id: string; name: string; blurb: string; icon: LucideIcon; tint: string };

export function SettingsGroup({ group, children }: { group: SettingsGroupInfo; children: ReactNode }) {
  const Icon = group.icon;
  return (
    <section className="settings-group" id={`settings-group-${group.id}`} aria-label={group.name}>
      <header className="settings-group-head">
        <span className="settings-group-icon" style={{ background: `${group.tint}1f`, color: group.tint }}><Icon size={19} /></span>
        <div>
          <h2>{group.name}</h2>
          <p>{group.blurb}</p>
        </div>
      </header>
      <div className="settings-grid settings-group-body">{children}</div>
    </section>
  );
}

/** Category navigation: vertical sidebar on desktop, compact pills on mobile. */
export function SettingsNavigator({ groups, activeId, onSelect }: { groups: SettingsGroupInfo[]; activeId: string; onSelect: (id: string) => void }) {
  return (
    <nav className="settings-nav" aria-label="Settings sections">
      {groups.map(group => {
        const Icon = group.icon;
        return (
          <button key={group.id} className={`settings-nav-item ${activeId === group.id ? "active" : ""}`} aria-current={activeId === group.id ? "page" : undefined} onClick={() => onSelect(group.id)}>
            <span className="settings-nav-icon" style={{ background: `${group.tint}1f`, color: group.tint }}><Icon size={16} /></span>
            <span className="settings-nav-text"><strong>{group.name}</strong><small>{group.blurb}</small></span>
          </button>
        );
      })}
    </nav>
  );
}
