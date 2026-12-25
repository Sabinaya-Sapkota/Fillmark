#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::{path::PathBuf, sync::Mutex, time::{SystemTime, UNIX_EPOCH}};
use tauri::{Manager, State};

struct Db { conn: Mutex<Connection>, dir: PathBuf }

#[derive(Serialize, Deserialize)]
struct Trade { id: i64, symbol: String, entry: String, direction: String, pnl: f64, emotion: String, setup: String, notes: String }

fn err<E: ToString>(e: E) -> String { e.to_string() }

fn migrate(c: &Connection) -> rusqlite::Result<()> {
    c.execute_batch("CREATE TABLE IF NOT EXISTS trades(id INTEGER PRIMARY KEY, symbol TEXT NOT NULL, entry TEXT NOT NULL,
        direction TEXT NOT NULL, pnl REAL NOT NULL, emotion TEXT NOT NULL, setup TEXT NOT NULL, notes TEXT NOT NULL);")
}

fn upsert(c: &Connection, t: &Trade) -> Result<(), String> {
    if t.symbol.trim().is_empty() || t.entry.is_empty() || !t.pnl.is_finite() { return Err("Instrument, time and P&L are required".into()); }
    let id = (t.id > 0).then_some(t.id);
    c.execute("INSERT OR REPLACE INTO trades VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
        params![id, t.symbol.trim(), t.entry, t.direction, t.pnl, t.emotion, t.setup, t.notes]).map_err(err)?;
    Ok(())
}

fn all(c: &Connection) -> rusqlite::Result<Vec<Trade>> {
    let mut s = c.prepare("SELECT * FROM trades ORDER BY entry DESC")?;
    let rows = s.query_map([], |r| Ok(Trade { id: r.get(0)?, symbol: r.get(1)?, entry: r.get(2)?, direction: r.get(3)?,
        pnl: r.get(4)?, emotion: r.get(5)?, setup: r.get(6)?, notes: r.get(7)? }))?.collect();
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

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let conn = Connection::open(dir.join("journal.db"))?;
            migrate(&conn)?;
            app.manage(Db { conn: Mutex::new(conn), dir });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![list_trades, save_trade, delete_trade, backup])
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
        let mut t = Trade { id: 0, symbol: "EUR/USD".into(), entry: "2026-01-02T10:00".into(), direction: "Buy".into(), pnl: 5.0, emotion: "Neutral".into(), setup: "".into(), notes: "".into() };
        upsert(&c, &t).unwrap();
        t.id = 1; t.pnl = -2.0;
        upsert(&c, &t).unwrap();
        let v = all(&c).unwrap();
        assert_eq!((v.len(), v[0].pnl), (1, -2.0));
    }
}
