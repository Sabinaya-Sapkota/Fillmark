#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::{path::PathBuf, sync::Mutex, time::{SystemTime, UNIX_EPOCH}};
use tauri::{Manager, State};

struct Db { conn: Mutex<Connection>, dir: PathBuf }

#[derive(Serialize, Deserialize)]
struct Trade { id: i64, symbol: String, entry: String, direction: String, pnl: f64, emotion: String, setup: String, notes: String, extra: String }

fn err<E: ToString>(e: E) -> String { e.to_string() }

fn migrate(c: &Connection) -> rusqlite::Result<()> {
    c.execute_batch("CREATE TABLE IF NOT EXISTS trades(id INTEGER PRIMARY KEY, symbol TEXT NOT NULL, entry TEXT NOT NULL,
        direction TEXT NOT NULL, pnl REAL NOT NULL, emotion TEXT NOT NULL, setup TEXT NOT NULL, notes TEXT NOT NULL); CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);")?;
    if c.prepare("SELECT extra FROM trades").is_err() { c.execute_batch("ALTER TABLE trades ADD COLUMN extra TEXT NOT NULL DEFAULT '{}'")?; }
    Ok(())
}

fn upsert(c: &Connection, t: &Trade) -> Result<(), String> {
    if t.symbol.trim().is_empty() || t.entry.is_empty() || !t.pnl.is_finite() { return Err("Instrument, time and P&L are required".into()); }
    let id = (t.id > 0).then_some(t.id);
    c.execute("INSERT OR REPLACE INTO trades VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)",
        params![id, t.symbol.trim(), t.entry, t.direction, t.pnl, t.emotion, t.setup, t.notes, t.extra]).map_err(err)?;
    Ok(())
}

fn all(c: &Connection) -> rusqlite::Result<Vec<Trade>> {
    let mut s = c.prepare("SELECT * FROM trades ORDER BY entry DESC")?;
    let rows = s.query_map([], |r| Ok(Trade { id: r.get(0)?, symbol: r.get(1)?, entry: r.get(2)?, direction: r.get(3)?,
        pnl: r.get(4)?, emotion: r.get(5)?, setup: r.get(6)?, notes: r.get(7)?, extra: r.get(8)? }))?.collect();
    rows
}

#[tauri::command]
fn list_trades(db: State<Db>) -> Result<Vec<Trade>, String> { all(&*db.conn.lock().map_err(err)?).map_err(err) }
#[tauri::command]
fn save_trade(db: State<Db>, trade: Trade) -> Result<(), String> { upsert(&*db.conn.lock().map_err(err)?, &trade) }
#[tauri::command]
fn delete_trade(db: State<Db>, id: i64) -> Result<(), String> {
    db.conn.lock().map_err(err)?.execute("DELETE FROM trades WHERE id=?1", [id]).map_err(err)?; Ok(())
}
#[tauri::command]
fn backup(db: State<Db>) -> Result<String, String> {
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map_err(err)?.as_secs();
    let path = db.dir.join(format!("backup-{stamp}.db"));
    db.conn.lock().map_err(err)?.execute("VACUUM INTO ?1", [path.to_string_lossy()]).map_err(err)?;
    Ok(format!("Backup saved to {}", path.display()))
}

#[tauri::command]
fn get_setting(db: State<Db>, key: String) -> Result<Option<String>, String> {
    let c = db.conn.lock().map_err(err)?;
    let mut s = c.prepare("SELECT value FROM settings WHERE key=?1").map_err(err)?;
    let v = s.query_map([key], |r| r.get(0)).map_err(err)?.next().transpose().map_err(err);
    v
}
#[tauri::command]
fn set_setting(db: State<Db>, key: String, value: String) -> Result<(), String> {
    db.conn.lock().map_err(err)?.execute("INSERT OR REPLACE INTO settings VALUES(?1,?2)", [key, value]).map_err(err)?; Ok(())
}
#[derive(Serialize, Deserialize)]
struct Dump { trades: Vec<Trade>, settings: Vec<(String, String)> }
fn dump(c: &Connection) -> rusqlite::Result<Dump> {
    let mut s = c.prepare("SELECT key, value FROM settings")?;
    let settings = s.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<rusqlite::Result<_>>()?;
    Ok(Dump { trades: all(c)?, settings })
}
fn load(c: &mut Connection, d: &Dump) -> Result<(), String> {
    let tx = c.transaction().map_err(err)?;
    tx.execute_batch("DELETE FROM trades; DELETE FROM settings;").map_err(err)?;
    for t in &d.trades { upsert(&tx, t)?; }
    for (k, v) in &d.settings { tx.execute("INSERT INTO settings VALUES(?1,?2)", [k, v]).map_err(err)?; }
    tx.commit().map_err(err)
}
#[tauri::command]
fn export_json(db: State<Db>) -> Result<String, String> {
    let d = dump(&*db.conn.lock().map_err(err)?).map_err(err)?;
    let path = db.dir.join("fillmark-export.json");
    std::fs::write(&path, serde_json::to_string(&d).map_err(err)?).map_err(err)?;
    Ok(format!("Exported to {}", path.display()))
}
#[tauri::command]
fn replace_all(db: State<Db>, data: String) -> Result<String, String> {
    let d: Dump = serde_json::from_str(&data).map_err(err)?;
    let safety = backup(db.clone())?;
    load(&mut *db.conn.lock().map_err(err)?, &d)?;
    Ok(format!("Data replaced. Previous data: {safety}"))
}
#[tauri::command]
fn import_trades(db: State<Db>, trades: Vec<Trade>) -> Result<String, String> {
    let mut c = db.conn.lock().map_err(err)?;
    let tx = c.transaction().map_err(err)?;
    for t in &trades { upsert(&tx, &Trade { id: 0, symbol: t.symbol.clone(), entry: t.entry.clone(), direction: t.direction.clone(), emotion: t.emotion.clone(), setup: t.setup.clone(), notes: t.notes.clone(), extra: t.extra.clone(), pnl: t.pnl })?; }
    tx.commit().map_err(err)?;
    Ok(format!("Imported {} trades", trades.len()))
}
#[tauri::command]
fn save_file(db: State<Db>, name: String, bytes: Vec<u8>) -> Result<String, String> {
    let name = std::path::Path::new(&name).file_name().ok_or("Bad file name")?;
    let dir = db.dir.join("exports");
    std::fs::create_dir_all(&dir).map_err(err)?;
    std::fs::write(dir.join(name), bytes).map_err(err)?;
    Ok(format!("Saved to {}", dir.join(name).display()))
}
#[tauri::command]
fn check_integrity(db: State<Db>) -> Result<String, String> {
    db.conn.lock().map_err(err)?.query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0)).map(|r| format!("Integrity check: {r}")).map_err(err)
}
#[tauri::command]
fn export_csv(db: State<Db>) -> Result<String, String> {
    let q = |v: &str| format!("\"{}\"", v.replace('"', "\"\""));
    let keys = ["account", "close", "entryPrice", "exitPrice", "stop", "target", "size", "fees", "tags"];
    let mut out = format!("entry,symbol,direction,pnl,emotion,setup,notes,{}\n", keys.join(","));
    for t in all(&*db.conn.lock().map_err(err)?).map_err(err)? {
        let x: serde_json::Value = serde_json::from_str(&t.extra).unwrap_or_default();
        let more: Vec<String> = keys.iter().map(|k| x.get(*k).map(|v| q(v.as_str().unwrap_or(&v.to_string()))).unwrap_or_default()).collect();
        out += &format!("{},{},{},{},{},{},{},{}\n", q(&t.entry), q(&t.symbol), q(&t.direction), t.pnl, q(&t.emotion), q(&t.setup), q(&t.notes), more.join(","));
    }
    let path = db.dir.join("trades.csv");
    std::fs::write(&path, out).map_err(err)?;
    Ok(format!("Exported to {}", path.display()))
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let conn = Connection::open(dir.join("journal.db"))?;
            migrate(&conn)?;
            let auto = dir.join(format!("auto-{}.db", SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs() / 86400));
            if !auto.exists() { conn.execute("VACUUM INTO ?1", [auto.to_string_lossy()])?; }
            app.manage(Db { conn: Mutex::new(conn), dir });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![list_trades, save_trade, delete_trade, backup, get_setting, set_setting, export_csv, export_json, replace_all, import_trades, save_file, check_integrity])
        .run(tauri::generate_context!())
        .expect("failed to start Fillmark");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn saves_and_reloads() {
        let c = Connection::open_in_memory().unwrap();
        migrate(&c).unwrap();
        let mut t = Trade { id: 0, symbol: "EUR/USD".into(), entry: "2026-01-02T10:00".into(), direction: "Buy".into(), pnl: 5.0, emotion: "Neutral".into(), setup: "".into(), notes: "".into(), extra: "{}".into() };
        upsert(&c, &t).unwrap();
        t.id = 1; t.pnl = -2.0;
        upsert(&c, &t).unwrap();
        let v = all(&c).unwrap();
        assert_eq!((v.len(), v[0].pnl), (1, -2.0));
        let d = dump(&c).unwrap();
        let mut other = Connection::open_in_memory().unwrap();
        migrate(&other).unwrap();
        load(&mut other, &d).unwrap();
        assert_eq!(all(&other).unwrap().len(), 1);
    }
}
