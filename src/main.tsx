import { useEffect, useState, FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { LayoutDashboard, List, Plus, Calendar, BarChart3, BookOpen, Target, Settings } from "lucide-react";
import "./style.css";

type Trade = { id: number; symbol: string; entry: string; direction: string; pnl: number; emotion: string; setup: string; notes: string; extra: string };
type X = { account?: string; entryPrice?: number; exitPrice?: number; stop?: number; target?: number; size?: number; multiplier?: number; fees?: number; files?: { name: string; data: string }[]; close?: string; risk?: number; news?: boolean; rules?: boolean; strategy?: string; tags?: string; shots?: string[] };
type Session = { name: string; tz: string; start: string; end: string };
type Note = { id: number; date: string; title: string; body: string; tags?: string; trade?: number; shots?: string[] };
let LOC = "en-US", DATE = "iso";
const when = (s: string) => { const [d, t = ""] = s.split("T"), [y, m, a] = d.split("-"); return `${DATE === "dmy" ? `${a}/${m}/${y}` : DATE === "mdy" ? `${m}/${a}/${y}` : d} ${t}`; };
const read = (f: File) => new Promise<string>(ok => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.readAsDataURL(f); });
function auto(t: Trade): Trade {
  const v = x(t);
  if (!v.entryPrice || !v.exitPrice || !v.size) return t;
  const m = v.size * (v.multiplier || 1);
  return { ...t, pnl: +((v.exitPrice - v.entryPrice) * m * (t.direction === "Buy" ? 1 : -1) - (v.fees ?? 0)).toFixed(2), extra: JSON.stringify({ ...v, risk: v.stop ? Math.abs(v.entryPrice - v.stop) * m : v.risk }) };
}
function csv(s: string) {
  const rows: string[][] = [[""]]; let quoted = false;
  for (let i = 0; i < s.length; i++) { const c = s[i], row = rows[rows.length - 1];
    if (c === '"') { if (quoted && s[i + 1] === '"') { row[row.length - 1] += c; i++; } else quoted = !quoted; }
    else if (c === "," && !quoted) row.push("");
    else if (c === "\n" && !quoted) rows.push([""]);
    else if (c !== "\r") row[row.length - 1] += c; }
  const [head, ...body] = rows.filter(r => r.join(""));
  return body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ""])));
}
const x = (t: Trade): X => JSON.parse(t.extra || "{}");
const blank = (): Trade => ({ id: 0, symbol: "", entry: new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16), direction: "Buy", pnl: 0, emotion: "Neutral", setup: "", notes: "", extra: "{}" });
const money = (n: number) => (n > 0 ? "+" : "") + n.toLocaleString(LOC, { maximumFractionDigits: 2 });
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

const zones = Intl.supportedValuesOf("timeZone").concat("Asia/Kathmandu");
const wall = (ms: number, tz: string) => Date.parse(new Date(ms).toLocaleString("sv-SE", { timeZone: tz }).replace(" ", "T") + "Z");
function session(entry: string, tz: string, list: Session[]) {
  const w = Date.parse(entry + "Z"), off = (m: number) => wall(m, tz) - m, at = w - off(w - off(w));
  return list.find(s => { const h = new Date(wall(at, s.tz)).toISOString().slice(11, 16); return s.start <= s.end ? h >= s.start && h < s.end : h >= s.start || h < s.end; })?.name ?? "Other";
}
function Breakdown({ title, trades, by }: { title: string; trades: Trade[]; by: (t: Trade) => string }) {
  const g: Record<string, Trade[]> = {};
  trades.forEach(t => (g[by(t) || "Unset"] ??= []).push(t));
  return <div className={card}><h3>{title}</h3><table className="w-full text-sm"><tbody>{Object.entries(g).map(([k, a]) => { const net = a.reduce((s, t) => s + t.pnl, 0), wr = 100 * a.filter(t => t.pnl > 0).length / a.length;
    return <tr key={k}><td>{k}<div className="h-1 rounded bg-emerald-500" style={{ width: wr + "%" }} /></td><td>{wr.toFixed(0)}% of {a.length}</td><td className={tone(net)}>{money(net)}</td></tr>; })}</tbody></table>{!trades.length && <p className="text-gray-400">No trades yet.</p>}</div>;
}
function Month({ trades, open }: { trades: Trade[]; open: (d: string) => void }) {
  const [m, setM] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const y = m.getFullYear(), mo = m.getMonth(), pre = `${y}-${String(mo + 1).padStart(2, "0")}`;
  const cells = [...Array(42)].map((_, i) => { const d = i - m.getDay() + 1; return d > 0 && d <= new Date(y, mo + 1, 0).getDate() ? `${pre}-${String(d).padStart(2, "0")}` : ""; });
  const net = (a: Trade[]) => a.reduce((s, t) => s + t.pnl, 0);
  const on = (d: string) => trades.filter(t => d && t.entry.startsWith(d));
  const month = net(on(pre));
  return <div className={card}><div className="flex gap-3 items-center mb-2"><button className={btn} onClick={() => setM(new Date(y, mo - 1))}>Previous</button><button className={btn} onClick={() => setM(new Date(y, mo + 1))}>Next</button>
    <h3>{m.toLocaleString("en", { month: "long", year: "numeric" })}</h3><span className={tone(month)}>{money(month)}</span></div>
    <div className="grid grid-cols-8 gap-1 text-sm">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Week"].map(d => <b key={d}>{d}</b>)}
      {[0, 1, 2, 3, 4, 5].flatMap(w => { const row = cells.slice(w * 7, w * 7 + 7), wk = net(row.flatMap(on));
        return [...row.map((d, i) => { const a = on(d), n = net(a); return <button key={w + "-" + i} disabled={!d} onClick={() => open(d)} className={`h-16 rounded border text-left p-1 ${n > 0 ? "border-emerald-500 bg-emerald-950" : n < 0 ? "border-red-500 bg-red-950" : "border-[#2a3236]"}`}>{d && +d.slice(8)}{a.length > 0 && <div className={tone(n)}>{money(n)} ({a.filter(t => t.pnl > 0).length}W {a.filter(t => t.pnl < 0).length}L)</div>}</button>; }),
          <div key={"w" + w} className={"p-1 " + tone(wk)}>{wk ? money(wk) : ""}</div>]; })}</div></div>;
}
function Notes({ kind, hint, trades }: { kind: "journal" | "strategies"; hint: string; trades: Trade[] }) {
  const [list, setList] = useState<Note[]>([]);
  const [cur, setCur] = useState<Note | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { invoke<string | null>("get_setting", { key: kind }).then(v => { setList(JSON.parse(v ?? "[]")); setReady(true); }); }, []);
  const [find, setFind] = useState("");
  const store = async (next: Note[]) => { await invoke("set_setting", { key: kind, value: JSON.stringify(next) }); setList(next); setCur(null); };
  return <div className={card + " space-y-2"}>
    <button className={btn} disabled={!ready} onClick={() => setCur({ id: Date.now(), date: blank().entry.slice(0, 10), title: "", body: "" })}>New</button>
    <input placeholder="Search title, text or tags" value={find} onChange={e => setFind(e.target.value)} />
    {cur && <div className="space-y-2"><input placeholder="Tags" value={cur.tags ?? ""} onChange={e => setCur({ ...cur, tags: e.target.value })} />
      <select value={cur.trade ?? ""} onChange={e => setCur({ ...cur, trade: Number(e.target.value) })}><option value="">No linked trade</option>{trades.map(t => <option key={t.id} value={t.id}>{t.symbol} {when(t.entry)}</option>)}</select>
      <input type="file" accept="image/*" multiple onChange={async e => { const added = await Promise.all(Array.from(e.target.files ?? []).map(read)); setCur(c => c && { ...c, shots: [...(c.shots ?? []), ...added] }); }} />
      <div className="flex gap-2">{cur.shots?.map((src, i) => <img key={i} src={src} title="Click to remove" className="h-24" onClick={() => setCur({ ...cur, shots: cur.shots!.filter((_, j) => j !== i) })} />)}</div><input type="date" value={cur.date} onChange={e => setCur({ ...cur, date: e.target.value })} /><input placeholder="Title" value={cur.title} onChange={e => setCur({ ...cur, title: e.target.value })} /><textarea rows={6} placeholder={hint} value={cur.body} onChange={e => setCur({ ...cur, body: e.target.value })} />
      <button className={btn} onClick={() => store([cur, ...list.filter(n => n.id !== cur.id)])}>Save</button> <button className={btn + " text-red-400"} onClick={() => confirmTwice(cur.id) && store(list.filter(n => n.id !== cur.id))}>Delete (click twice)</button></div>}
    {list.filter(n => `${n.title} ${n.body} ${n.tags ?? ""}`.toLowerCase().includes(find.toLowerCase())).map(n => { const a = trades.filter(t => x(t).strategy === n.title); return <button key={n.id} className="block text-left w-full border-b border-[#2a3236] py-2" onClick={() => setCur(n)}>{n.title || "Untitled"} <span className="text-gray-400 text-sm">{n.date}{kind === "strategies" && `, ${a.length} trades, net ${money(a.reduce((s, t) => s + t.pnl, 0))}`}</span></button>; })}
  </div>;
}
let armed = 0;
const confirmTwice = (id: number) => { const ok = armed === id; armed = id; return ok; };

function App() {
  const [trades, setTrades] = useState<Trade[]>([]);
  const [page, setPage] = useState("Dashboard");
  const [edit, setEdit] = useState<Trade | null>(null);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const [doomed, setDoomed] = useState(0);
  const [tz, setTz] = useState("Asia/Kathmandu");
  const [sessions, setSessions] = useState<Session[]>([["London", "Europe/London", "08:00", "12:00"], ["New York", "America/New_York", "08:00", "12:00"], ["Asian", "Asia/Tokyo", "09:00", "13:00"]].map(([name, tz, start, end]) => ({ name, tz, start, end })));
  const [filter, setFilter] = useState({ session: "", outcome: "", pair: "" });
  const [days, setDays] = useState(0);
  const [pageNo, setPageNo] = useState(0);
  const [shot, setShot] = useState("");
  const [fmt, setFmt] = useState({ light: false, date: "iso", num: "en-US" });
  const [account, setAccount] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [templates, setTemplates] = useState<Trade[]>([]);
  const [armedReset, setArmedReset] = useState(false);
  LOC = fmt.num; DATE = fmt.date;
  useEffect(() => { document.documentElement.classList.toggle("light", fmt.light); }, [fmt.light]);
  useEffect(() => { invoke<string | null>("get_setting", { key: "templates" }).then(v => v && setTemplates(JSON.parse(v))); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setShot(""); setEdit(null); }
      if (!e.ctrlKey) return;
      if (e.key === "n") { e.preventDefault(); setEdit(blank()); }
      if (e.key === "k") { e.preventDefault(); setEdit(null); setPage("Trades"); setTimeout(() => document.getElementById("search")?.focus()); }
      if (e.key === "s") { e.preventDefault(); document.querySelector("form")?.requestSubmit(); }
    };
    addEventListener("keydown", key); return () => removeEventListener("keydown", key);
  }, []);
  useEffect(() => { invoke<string | null>("get_setting", { key: "prefs" }).then(v => { if (v) { const p = JSON.parse(v); setTz(p.tz); setSessions(p.sessions); if (p.fmt) setFmt(p.fmt); } }); }, []);
  const ses = (t: Trade) => session(t.entry, tz, sessions);
  const outcome = (t: Trade) => t.pnl > 0 ? "Win" : t.pnl < 0 ? "Loss" : "Breakeven";
  const ex = edit ? x(edit) : {};
  const setX = (v: X) => setEdit(e => e && { ...e, extra: JSON.stringify({ ...x(e), ...v }) });
  const addShots = (files: FileList) => Array.from(files).forEach(f => { const r = new FileReader(); r.onload = () => setEdit(e => e && { ...e, extra: JSON.stringify({ ...x(e), shots: [...(x(e).shots ?? []), r.result as string] }) }); r.readAsDataURL(f); });
  const run = async (cmd: string, args?: Record<string, unknown>) => {
    try { const r = await invoke<string | null>(cmd, args); setTrades(await invoke("list_trades")); setMsg(r ?? ""); return true; }
    catch (e) { setMsg(String(e)); return false; }
  };
  useEffect(() => { invoke<Trade[]>("list_trades").then(setTrades, e => setMsg(String(e))); }, []);
  const save = async (e: FormEvent) => { e.preventDefault(); if (await run("save_trade", { trade: auto(edit!) })) setEdit(null); };
  const set = (k: keyof Trade, v: string | number) => setEdit({ ...edit!, [k]: v });
  const mine = trades.filter(t => !account || x(t).account === account);
  const ranged = mine.filter(t => (!days || Date.parse(t.entry) > Date.now() - days * 864e5) && (!from || t.entry.slice(0, 10) >= from) && (!to || t.entry.slice(0, 10) <= to));
  const accounts = [...new Set(trades.map(t => x(t).account).filter(Boolean))] as string[];
  const s = stats(ranged);
  const daily: Record<string, number> = {};
  ranged.forEach(t => daily[t.entry.slice(0, 10)] = (daily[t.entry.slice(0, 10)] ?? 0) + t.pnl);
  const dv = Object.values(daily);
  let ws = 0, ls = 0, bw = 0, bl = 0;
  [...ranged].reverse().forEach(t => { ws = t.pnl > 0 ? ws + 1 : 0; ls = t.pnl < 0 ? ls + 1 : 0; bw = Math.max(bw, ws); bl = Math.max(bl, ls); });
  const rs = ranged.filter(t => x(t).risk).map(t => t.pnl / x(t).risk!);
  s.cards.push(["Day win rate", dv.length ? (100 * dv.filter(v => v > 0).length / dv.length).toFixed(0) + "%" : "n/a"], ["Best day", dv.length ? money(Math.max(...dv)) : "n/a"], ["Worst day", dv.length ? money(Math.min(...dv)) : "n/a"], ["Average R", rs.length ? (rs.reduce((a, b) => a + b, 0) / rs.length).toFixed(2) : "n/a"], ["Longest win streak", bw], ["Longest loss streak", bl], ["Trading days", dv.length]);
  let eq = 0, peak = 0, maxDd = 0;
  const dd = [0, ...[...ranged].sort((a, b) => a.entry.localeCompare(b.entry)).map(t => { eq += t.pnl; peak = Math.max(peak, eq); maxDd = Math.max(maxDd, peak - eq); return peak - eq; })];
  const held = ranged.filter(t => x(t).close).map(t => (Date.parse(x(t).close!) - Date.parse(t.entry)) / 6e4);
  s.cards.push(["Recovery factor", maxDd ? (eq / maxDd).toFixed(2) : "n/a"], ["Average hold", held.length ? Math.round(held.reduce((a, b) => a + b, 0) / held.length) + " min" : "n/a"]);
  const importCsv = async (f: File) => run("import_trades", { trades: csv(await f.text()).map(r => { const { entry, symbol, direction, pnl, emotion, setup, notes, ...rest } = r; const extra = Object.fromEntries(Object.entries(rest).filter(([, v]) => v).map(([k, v]) => [k, ["account", "close", "tags"].includes(k) ? v : Number(v)])); return auto({ id: 0, entry, symbol, direction: direction || "Buy", pnl: Number(pnl), emotion: emotion || "Neutral", setup: setup ?? "", notes: notes ?? "", extra: JSON.stringify(extra) }); }) });
  const restore = async (data: string) => { if (await run("replace_all", { data })) location.reload(); };
  const download = async (f: { name: string; data: string }) => run("save_file", { name: f.name, bytes: Array.from(new Uint8Array(await (await fetch(f.data)).arrayBuffer())) });
  const num = (k: "entryPrice" | "exitPrice" | "stop" | "target" | "size" | "multiplier" | "fees", label: string) => field(label, <input type="number" step="any" value={ex[k] ?? ""} onChange={e => setX({ [k]: e.target.value ? Number(e.target.value) : undefined })} />);
  const openDay = (d: string) => { setQ(d); setPage("Trades"); setPageNo(0); };
  const min = Math.min(...s.curve), range = Math.max(...s.curve) - min || 1;
  const points = s.curve.map((v, i) => `${(i / Math.max(s.curve.length - 1, 1)) * 600},${190 - ((v - min) / range) * 180}`).join(" ");
  const shown = mine.filter(t => (!filter.session || ses(t) === filter.session) && (!filter.outcome || outcome(t) === filter.outcome) && (!filter.pair || t.symbol === filter.pair) && `${t.entry} ${x(t).tags ?? ""} ${t.symbol} ${t.setup} ${t.emotion} ${t.notes}`.toLowerCase().includes(q.toLowerCase()));
  const field = (label: string, el: React.ReactNode) => <label className="grid gap-1 text-sm text-gray-400">{label}{el}</label>;
  const pick = (k: "direction" | "emotion", opts: string[]) => <select value={edit![k]} onChange={e => set(k, e.target.value)}>{opts.map(o => <option key={o}>{o}</option>)}</select>;

  return <div className="flex min-h-screen">
    <nav className="w-48 border-r border-[#2a3236] p-3 space-y-1">
      <h1 className="text-lg font-semibold mb-4 text-emerald-400">Fillmark</h1>
      {([["Dashboard", LayoutDashboard], ["Trades", List], ["Calendar", Calendar], ["Analytics", BarChart3], ["Journal", BookOpen], ["Strategies", Target], ["Settings", Settings]] as const).map(([name, Icon]) =>
        <button key={name} onClick={() => { setPage(name); setEdit(null); }} className={`flex gap-2 items-center w-full rounded-md p-2 cursor-pointer ${page === name ? "bg-[#1d2a27]" : ""}`}><Icon size={17} />{name}</button>)}
      <button className={btn + " w-full mt-6"} onClick={() => run("backup")}>Back up data</button>
    </nav>
    <main className="flex-1 p-6 space-y-4">
      <header className="flex justify-between"><h2 className="text-2xl">{edit ? (edit.id ? "Edit trade" : "New trade") : page}</h2>
        <select className="!w-40 ml-auto mr-2" value={account} onChange={e => setAccount(e.target.value)}><option value="">All accounts</option>{accounts.map(a => <option key={a}>{a}</option>)}</select><button title="Ctrl+N" className={btn + " flex gap-1 bg-emerald-700"} onClick={() => setEdit(blank())}><Plus size={18} />Add trade</button></header>
      {msg && <p role="status" className={card}>{msg}</p>}
      {edit ? <form onSubmit={save} className={card + " grid grid-cols-2 gap-3 max-w-2xl"}>
        <div className="col-span-2 flex gap-2"><select value="" onChange={e => { const t = templates[Number(e.target.value)]; setEdit({ ...t, id: edit.id, entry: edit.entry }); }}><option value="" disabled>Apply a template</option>{templates.map((t, i) => <option key={i} value={i}>{t.symbol} {t.setup}</option>)}</select><button type="button" className={btn} onClick={() => { const { shots, files, close, ...keep } = x(edit); const next = [...templates, { ...edit, extra: JSON.stringify(keep) }]; setTemplates(next); run("set_setting", { key: "templates", value: JSON.stringify(next) }); }}>Save as template</button></div>
        {field("Account", <input value={ex.account ?? ""} onChange={e => setX({ account: e.target.value })} />)}
        {num("entryPrice", "Entry price")}{num("exitPrice", "Exit price")}{num("stop", "Stop loss")}{num("target", "Take profit")}{num("size", "Position size")}{num("multiplier", "Contract size (forex lot: 100000)")}{num("fees", "Fees")}
        <p>Reward to risk: {ex.entryPrice && ex.stop && ex.target && ex.entryPrice !== ex.stop ? (Math.abs(ex.target - ex.entryPrice) / Math.abs(ex.entryPrice - ex.stop)).toFixed(2) : "n/a"}</p>
        {field("Instrument", <input required value={edit.symbol} onChange={e => set("symbol", e.target.value)} />)}
        {field("Entry time", <input required type="datetime-local" value={edit.entry} onChange={e => set("entry", e.target.value)} />)}
        {field("Direction", pick("direction", ["Buy", "Sell"]))}
        {field("Net P&L", <input key={auto(edit).pnl} required type="number" step="any" readOnly={!!(ex.entryPrice && ex.exitPrice && ex.size)} defaultValue={ex.entryPrice && ex.exitPrice && ex.size ? auto(edit).pnl : edit.id ? edit.pnl : ""} onChange={e => set("pnl", Number(e.target.value))} />)}
        {field("Emotion", pick("emotion", ["Neutral", "Disciplined", "Confident", "Fearful", "Greedy", "Revenge", "Anxious"]))}
        {field("Setup", <input value={edit.setup} onChange={e => set("setup", e.target.value)} />)}
        {field("Close time", <input type="datetime-local" min={edit.entry} value={ex.close ?? ""} onChange={e => setX({ close: e.target.value })} />)}
        {field("Risk amount (for R)", <input type="number" step="any" min="0" value={ex.risk ?? ""} onChange={e => setX({ risk: Number(e.target.value) })} />)}
        {field("Strategy (exact name)", <input value={ex.strategy ?? ""} onChange={e => setX({ strategy: e.target.value })} />)}
        {field("Tags", <input placeholder="breakout, retest" value={ex.tags ?? ""} onChange={e => setX({ tags: e.target.value })} />)}
        <label><input className="!w-auto mr-2" type="checkbox" checked={!!ex.news} onChange={e => setX({ news: e.target.checked })} />Major news during this trade</label>
        <label><input className="!w-auto mr-2" type="checkbox" checked={!!ex.rules} onChange={e => setX({ rules: e.target.checked })} />Followed my rules</label>
        <div className="col-span-2">{field("Chart screenshots", <input type="file" accept="image/*" multiple onChange={e => e.target.files && addShots(e.target.files)} />)}
          <div className="flex gap-2 mt-2">{ex.shots?.map((src, i) => <div key={i}><img src={src} className="h-20 cursor-pointer" onClick={() => setShot(src)} /><button type="button" onClick={() => setX({ shots: ex.shots!.filter((_, j) => j !== i) })}>Remove</button></div>)}</div></div>
        <div className="col-span-2">{field("Attachments", <input type="file" multiple onChange={async e => { const added = await Promise.all(Array.from(e.target.files ?? []).map(async f => ({ name: f.name, data: await read(f) }))); setX({ files: [...(ex.files ?? []), ...added] }); }} />)}{ex.files?.map((f, i) => <p key={i} className="flex gap-3">{f.name}<button type="button" onClick={() => download(f)}>Save copy</button><button type="button" onClick={() => setX({ files: ex.files!.filter((_, j) => j !== i) })}>Remove</button></p>)}</div>
        <div className="col-span-2">{field("Notes", <textarea rows={4} value={edit.notes} onChange={e => set("notes", e.target.value)} />)}</div>
        <button className={btn + " bg-emerald-700"}>Save trade</button><button type="button" className={btn} onClick={() => setEdit(null)}>Cancel</button>
      </form> : page === "Calendar" ? <Month trades={mine} open={openDay} />
      : page === "Journal" ? <Notes key="j" kind="journal" hint="Reflections, goals, mistakes, lessons" trades={trades} />
      : page === "Strategies" ? <Notes key="s" kind="strategies" hint="Entry, exit and risk rules" trades={trades} />
      : page === "Settings" ? <div className={card + " space-y-3"}>
        {field("Journal timezone", <select value={tz} onChange={e => setTz(e.target.value)}>{zones.map((z, i) => <option key={i}>{z}</option>)}</select>)}
        {sessions.map((v, i) => <div key={i} className="grid grid-cols-4 gap-2">{(["name", "tz", "start", "end"] as const).map(k => { const up = (val: string) => setSessions(sessions.map((o, j) => j === i ? { ...o, [k]: val } : o));
          return k === "tz" ? <select key={k} value={v.tz} onChange={e => up(e.target.value)}>{zones.map((z, n) => <option key={n}>{z}</option>)}</select> : <input key={k} type={k === "name" ? "text" : "time"} value={v[k]} onChange={e => up(e.target.value)} />; })}</div>)}
        <button className={btn} onClick={() => setSessions([...sessions, { name: "Custom", tz, start: "00:00", end: "01:00" }])}>Add session</button> <button className={btn} onClick={() => run("set_setting", { key: "prefs", value: JSON.stringify({ tz, sessions, fmt }) })}>Save settings</button> <button className={btn} onClick={() => run("export_csv")}>Export CSV</button>
        <button className={btn} onClick={() => run("export_json")}>Export everything (JSON)</button> <button className={btn} onClick={() => run("check_integrity")}>Check data</button>
        {field("Import trades from CSV (same columns as the export)", <input type="file" accept=".csv" onChange={e => e.target.files?.[0] && importCsv(e.target.files[0])} />)}
        {field("Restore from JSON export (replaces all data, backs up first)", <input type="file" accept=".json" onChange={async e => e.target.files?.[0] && restore(await e.target.files[0].text())} />)}
        <button className={btn + " text-red-400"} onClick={() => armedReset ? restore('{"trades":[],"settings":[]}') : setArmedReset(true)}>{armedReset ? "Click again to erase everything" : "Reset app data"}</button>
        <label><input type="checkbox" className="!w-auto mr-2" checked={fmt.light} onChange={e => setFmt({ ...fmt, light: e.target.checked })} />Light theme</label>
        {field("Date format", <select value={fmt.date} onChange={e => setFmt({ ...fmt, date: e.target.value })}><option value="iso">2026-12-25</option><option value="dmy">25/12/2026</option><option value="mdy">12/25/2026</option></select>)}
        {field("Number format", <select value={fmt.num} onChange={e => setFmt({ ...fmt, num: e.target.value })}><option value="en-US">1,234,567.5</option><option value="de-DE">1.234.567,5</option><option value="en-IN">12,34,567.5</option></select>)}
        <p className="text-sm text-gray-400">Shortcuts: Ctrl+N new trade, Ctrl+K search, Ctrl+S save trade, Esc close</p>
      </div>
      : page === "Dashboard" || page === "Analytics" ? <>
        <div className="flex gap-2">{[[7, "7 days"], [30, "30 days"], [90, "90 days"], [0, "All time"]].map(([d, l]) => <button key={l} className={btn + (days === d ? " bg-[#1d2a27]" : "")} onClick={() => setDays(d as number)}>{l}</button>)}<input type="date" aria-label="From" className="!w-40" value={from} onChange={e => { setDays(0); setFrom(e.target.value); }} /><input type="date" aria-label="To" className="!w-40" value={to} onChange={e => { setDays(0); setTo(e.target.value); }} /></div>
        <div className="grid grid-cols-4 gap-3">{s.cards.map(([k, v]) => <div key={k} className={card}><div className="text-sm text-gray-400">{k}</div><div className="text-2xl">{v}</div></div>)}</div>
        <div className={card}><h3>Equity curve</h3>{ranged.length ? <svg viewBox="0 0 600 200" className="w-full"><polyline points={points} fill="none" stroke="#2fbf8a" strokeWidth="2" /></svg> : <p className="text-gray-400">No trades in this range.</p>}</div>
        {page === "Dashboard" && <><Month trades={mine} open={openDay} /><div className={card}><h3>Recent trades</h3>{mine.slice(0, 5).map(t => <button key={t.id} className="flex justify-between w-full py-1" onClick={() => setEdit(t)}><span>{t.symbol} {t.entry.slice(0, 10)} {t.notes.slice(0, 60)}</span><span className={tone(t.pnl)}>{money(t.pnl)}</span></button>)}</div></>}
        <div className={card}><h3>Drawdown</h3><svg viewBox="0 0 600 120" className="w-full"><polyline fill="none" stroke="#f87171" strokeWidth="2" points={dd.map((v, i) => `${i * 600 / Math.max(dd.length - 1, 1)},${5 + v / (maxDd || 1) * 110}`).join(" ")} /></svg></div>
        <div className="grid grid-cols-2 gap-3">{([["Account", (t: Trade) => x(t).account ?? ""], ["Session", ses], ["Buy vs sell", (t: Trade) => t.direction], ["Emotion", (t: Trade) => t.emotion], ["Setup", (t: Trade) => t.setup], ["Weekday", (t: Trade) => new Date(t.entry).toLocaleString("en", { weekday: "long" })], ["Instrument", (t: Trade) => t.symbol],
          ...(page === "Analytics" ? [["Strategy", (t: Trade) => x(t).strategy ?? ""], ["Month", (t: Trade) => t.entry.slice(0, 7)], ["Hour", (t: Trade) => t.entry.slice(11, 13) + ":00"]] : [])] as [string, (t: Trade) => string][]).map(([n, f]) => <Breakdown key={n} title={n} trades={ranged} by={f} />)}</div>
      </>: <div className={card}>
        <input id="search" placeholder="Search instrument, setup, emotion or notes" value={q} onChange={e => setQ(e.target.value)} />
        <div className="flex gap-2 mt-2">{([["session", "All sessions", [...sessions.map(v => v.name), "Other"]], ["outcome", "All outcomes", ["Win", "Loss", "Breakeven"]], ["pair", "All pairs", [...new Set(trades.map(t => t.symbol))]]] as const).map(([k, all, opts]) => <select key={k} value={filter[k]} onChange={e => { setFilter({ ...filter, [k]: e.target.value }); setPageNo(0); }}><option value="">{all}</option>{opts.map(o => <option key={o}>{o}</option>)}</select>)}</div>
        <table className="w-full mt-2"><thead><tr>{["Time", "Instrument", "Side", "Setup", "Emotion", "P&L", ""].map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{shown.slice(pageNo * 25, pageNo * 25 + 25).map(t => <tr key={t.id}><td>{when(t.entry)}</td><td>{t.symbol}</td><td>{t.direction}</td><td>{t.setup}</td><td>{t.emotion}</td><td className={tone(t.pnl)}>{money(t.pnl)}</td>
            <td className="space-x-3 text-sm">
              <button onClick={() => setEdit(t)}>Edit</button>
              <button onClick={() => setEdit({ ...t, id: 0 })}>Duplicate</button>
              <button className="text-red-400" onClick={() => doomed === t.id ? run("delete_trade", { id: t.id }) : setDoomed(t.id)}>{doomed === t.id ? "Confirm delete" : "Delete"}</button>
            </td></tr>)}</tbody></table>
        {!shown.length && <p className="p-3 text-gray-400">No trades to show.</p>}
        <div className="flex gap-2 mt-2"><button className={btn} disabled={!pageNo} onClick={() => setPageNo(pageNo - 1)}>Previous</button><button className={btn} disabled={(pageNo + 1) * 25 >= shown.length} onClick={() => setPageNo(pageNo + 1)}>Next</button></div>
      </div>}
      {shot && <div className="fixed inset-0 bg-black/90 grid place-items-center" onClick={() => setShot("")}><img src={shot} className="max-h-[90vh] max-w-[90vw]" /></div>}
    </main>
  </div>;
}
createRoot(document.getElementById("root")!).render(<App />);
