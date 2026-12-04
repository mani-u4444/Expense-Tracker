"use client";

import { useRef, useState } from "react";
import { FileSpreadsheet, UploadCloud } from "lucide-react";
import { authHeaders } from "@/lib/supabase-browser";
import { entities, sheets, type FinanceData, type RecordItem } from "@/lib/finance";

export default function WorkbookImport({ connected, onImported, say }: { connected: boolean; onImported: (data: FinanceData) => void; say: (message: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false);
  async function importFile(file?: File) {
    if (!file) return;
    if (!connected) return say("Sign in before importing a workbook.");
    if (file.size > 5_000_000) return say("Choose a workbook smaller than 5 MB.");
    setWorking(true);
    try {
      const XLSX = await import("xlsx");
      const book = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const data = Object.fromEntries(entities.map(entity => [entity, book.Sheets[sheets[entity].name] ? XLSX.utils.sheet_to_json<RecordItem>(book.Sheets[sheets[entity].name], { defval: "" }) : []])) as FinanceData;
      const count = entities.reduce((sum, entity) => sum + data[entity].length, 0);
      if (!data.accounts.length) throw new Error("No Accounts sheet was found in this workbook.");
      if (!window.confirm(`Import ${count} records from ${file.name}? This REPLACES the data currently in your Supabase account. Export a backup first.`)) return;
      const headers = await authHeaders();
      const response = await fetch("/api/import", { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ data }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Import failed.");
      onImported(result.data); say(`Imported ${result.count} records into Supabase. Your old Excel file was not changed.`);
    } catch (error) { say(error instanceof Error ? error.message : "Could not import workbook."); }
    finally { setWorking(false); if (input.current) input.current.value = ""; }
  }
  return <section className="panel settings-panel import-panel"><div className="settings-heading"><span className="settings-icon violet"><FileSpreadsheet size={21} /></span><div><h2>Move from Excel to Supabase</h2><p>One-time import if you used the previous OneDrive version.</p></div></div><p className="import-explain">Download <strong>Daily Expenses.xlsx</strong> from your OneDrive, then upload it here. The import includes jars, transactions, budgets, goals, investments, recurring payments and home settings. It replaces your current Supabase records, so export a backup first.</p><input ref={input} hidden type="file" accept=".xlsx,.xls" onChange={e => { void importFile(e.target.files?.[0]); }} /><button className="outline-btn" disabled={!connected || working} onClick={() => input.current?.click()}><UploadCloud size={17} /> {working ? "Importing..." : "Import Excel workbook"}</button></section>;
}
