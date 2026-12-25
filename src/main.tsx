import { useEffect, useState, FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { LayoutDashboard, List, Plus } from "lucide-react";
import "./style.css";

type Trade = { id: number; symbol: string; entry: string; direction: string; pnl: number; emotion: string; setup: string; notes: string };
const blank = (): Trade => ({ id: 0, symbol: "", entry: new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16), direction: "Buy", pnl: 0, emotion: "Neutral", setup: "", notes: "" });
const money = (n: number) => (n > 0 ? "+" : "") + n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const tone = (n: number) => (n > 0 ? "text-emerald-400" : n < 0 ? "text-red-400" : "");
const card = "rounded-lg border border-[#2a3236] bg-[#171c1f] p-4";
const btn = "rounded-md px-3 py-1.5 border border-[#2a3236] cursor-pointer";

function stats(trades: Trade[]) {
  const w = trades.filter(t => t.pnl > 0), l = trades.filter(t => t.pnl < 0);
  const sum = (a: Trade[]) => a.reduce((s, t) => s + t.pnl, 0);
  let eq = 0, peak = 0, dd = 0;
  const curve = [0, ...[...trades].sort((a, b) => a.entry.localeCompare(b.entry)).map(t => { eq += t.pnl; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq); return eq; })];
  const n = trades.length, na = "n/a";
  return { curve, cards: [
    ["Net P&L", money(sum(trades))], ["Trades", n],
    ["Win rate", n ? (100 * w.length / n).toFixed(1) + "%" : na],
    ["Profit factor", l.length ? (sum(w) / -sum(l)).toFixed(2) : na],
    ["Average win", w.length ? money(sum(w) / w.length) : na],
    ["Average loss", l.length ? money(sum(l) / l.length) : na],
    ["Expectancy", n ? money(sum(trades) / n) : na], ["Max drawdown", money(dd)],
  ] };
}

function App() {
  const [trades, setTrades] = useState<Trade[]>([]);
  const [page, setPage] = useState("Dashboard");
  const [edit, setEdit] = useState<Trade | null>(null);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const [doomed, setDoomed] = useState(0);
  const run = async (cmd: string, args?: Record<string, unknown>) => {
    try { const r = await invoke<string | null>(cmd, args); setTrades(await invoke("list_trades")); setMsg(r ?? ""); return true; }
    catch (e) { setMsg(String(e)); return false; }
  };
  useEffect(() => { invoke<Trade[]>("list_trades").then(setTrades, e => setMsg(String(e))); }, []);
  const save = async (e: FormEvent) => { e.preventDefault(); if (await run("save_trade", { trade: edit })) setEdit(null); };
  const set = (k: keyof Trade, v: string | number) => setEdit({ ...edit!, [k]: v });
  const s = stats(trades);
  const min = Math.min(...s.curve), range = Math.max(...s.curve) - min || 1;
  const points = s.curve.map((v, i) => `${(i / Math.max(s.curve.length - 1, 1)) * 600},${190 - ((v - min) / range) * 180}`).join(" ");
  const shown = trades.filter(t => `${t.symbol} ${t.setup} ${t.emotion} ${t.notes}`.toLowerCase().includes(q.toLowerCase()));
  const field = (label: string, el: React.ReactNode) => <label className="grid gap-1 text-sm text-gray-400">{label}{el}</label>;
  const pick = (k: "direction" | "emotion", opts: string[]) => <select value={edit![k]} onChange={e => set(k, e.target.value)}>{opts.map(o => <option key={o}>{o}</option>)}</select>;

  return <div className="flex min-h-screen">
    <nav className="w-48 border-r border-[#2a3236] p-3 space-y-1">
      <h1 className="text-lg font-semibold mb-4 text-emerald-400">Fillmark</h1>
      {([["Dashboard", LayoutDashboard], ["Trades", List]] as const).map(([name, Icon]) =>
        <button key={name} onClick={() => { setPage(name); setEdit(null); }} className={`flex gap-2 items-center w-full rounded-md p-2 cursor-pointer ${page === name ? "bg-[#1d2a27]" : ""}`}><Icon size={17} />{name}</button>)}
      <button className={btn + " w-full mt-6"} onClick={() => run("backup")}>Back up data</button>
    </nav>
    <main className="flex-1 p-6 space-y-4">
      <header className="flex justify-between"><h2 className="text-2xl">{edit ? (edit.id ? "Edit trade" : "New trade") : page}</h2>
        <button className={btn + " flex gap-1 bg-emerald-700"} onClick={() => setEdit(blank())}><Plus size={18} />Add trade</button></header>
      {msg && <p role="status" className={card}>{msg}</p>}
      {edit ? <form onSubmit={save} className={card + " grid grid-cols-2 gap-3 max-w-2xl"}>
        {field("Instrument", <input required value={edit.symbol} onChange={e => set("symbol", e.target.value)} />)}
        {field("Entry time", <input required type="datetime-local" value={edit.entry} onChange={e => set("entry", e.target.value)} />)}
        {field("Direction", pick("direction", ["Buy", "Sell"]))}
        {field("Net P&L", <input required type="number" step="any" defaultValue={edit.id ? edit.pnl : ""} onChange={e => set("pnl", Number(e.target.value))} />)}
        {field("Emotion", pick("emotion", ["Neutral", "Disciplined", "Confident", "Fearful", "Greedy", "Revenge", "Anxious"]))}
        {field("Setup", <input value={edit.setup} onChange={e => set("setup", e.target.value)} />)}
        <div className="col-span-2">{field("Notes", <textarea rows={4} value={edit.notes} onChange={e => set("notes", e.target.value)} />)}</div>
        <button className={btn + " bg-emerald-700"}>Save trade</button><button type="button" className={btn} onClick={() => setEdit(null)}>Cancel</button>
      </form> : page === "Dashboard" ? <>
        <div className="grid grid-cols-4 gap-3">{s.cards.map(([k, v]) => <div key={k} className={card}><div className="text-sm text-gray-400">{k}</div><div className="text-2xl">{v}</div></div>)}</div>
        <div className={card}><h3 className="mb-2">Equity curve</h3>{trades.length ? <svg viewBox="0 0 600 200" className="w-full"><polyline points={points} fill="none" stroke="#2fbf8a" strokeWidth="2" /></svg> : <p className="text-gray-400">Add your first trade to see the curve.</p>}</div>
      </> : <div className={card}>
        <input placeholder="Search instrument, setup, emotion or notes" value={q} onChange={e => setQ(e.target.value)} />
        <table className="w-full mt-2"><thead><tr>{["Time", "Instrument", "Side", "Setup", "Emotion", "P&L", ""].map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{shown.map(t => <tr key={t.id}><td>{t.entry.replace("T", " ")}</td><td>{t.symbol}</td><td>{t.direction}</td><td>{t.setup}</td><td>{t.emotion}</td><td className={tone(t.pnl)}>{money(t.pnl)}</td>
            <td className="space-x-3 text-sm">
              <button onClick={() => setEdit(t)}>Edit</button>
              <button onClick={() => setEdit({ ...t, id: 0 })}>Duplicate</button>
              <button className="text-red-400" onClick={() => doomed === t.id ? run("delete_trade", { id: t.id }) : setDoomed(t.id)}>{doomed === t.id ? "Confirm delete" : "Delete"}</button>
            </td></tr>)}</tbody></table>
        {!shown.length && <p className="p-3 text-gray-400">No trades to show.</p>}
      </div>}
    </main>
  </div>;
}
createRoot(document.getElementById("root")!).render(<App />);
