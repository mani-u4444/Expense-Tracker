"use client";

import { createElement, useState } from "react";
import { Plus, Search } from "lucide-react";
import { resolveIcon } from "@/lib/icon-catalog";
import type { RecordItem } from "@/lib/finance";

type Props = {
  type: "income" | "expense";
  categories: RecordItem[];
  selected: string;
  onSelect: (name: string) => void;
  onAdd: () => void;
};

export default function TransactionCategoryChooser({ type, categories, selected, onSelect, onAdd }: Props) {
  const [query, setQuery] = useState("");
  const available = categories.filter(category => category.type === type);
  const visible = available.filter(category => String(category.name).toLowerCase().includes(query.trim().toLowerCase()));

  return <div className="transaction-category-chooser"><div className="transaction-category-heading"><div><strong>{type === "income" ? "Income" : "Expense"} category</strong><small>{available.length} available · choose one or add your own</small></div><button type="button" onClick={onAdd}><Plus size={15} /> Add {type} category</button></div>{available.length > 8 && <label className="transaction-category-search"><Search size={15} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Find a category..." /></label>}<div className="transaction-category-list" role="group" aria-label={`${type} categories`}>{visible.map(category => <button type="button" key={category.id} className={selected === category.name ? "selected" : ""} onClick={() => onSelect(String(category.name))} title={String(category.name)}><span className="transaction-category-icon" style={{ background: `${category.color || "#7466eb"}20`, color: String(category.color || "#7466eb") }}>{createElement(resolveIcon(category.icon), { size: 16, strokeWidth: 2 })}</span><span>{category.name}</span></button>)}{!visible.length && <p>{available.length ? "No categories match your search." : `No ${type} categories yet. Add your first one above.`}</p>}</div></div>;
}
