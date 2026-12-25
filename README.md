# Fillmark
An offline trading journal for Windows. No account, no cloud.

## Features
Trade management with screenshots, dashboard and analytics, calendar, journal, strategies, trading sessions, multiple accounts, templates, CSV import/export, JSON restore, attachments, light theme, keyboard shortcuts.

## Screenshots
_To be added._

## Stack
Tauri 2, Rust, SQLite (rusqlite), React, TypeScript, Tailwind CSS, Vite.

## Install
Download the installer or portable exe from Releases. WebView2 is required (included with Windows 11).

## Build from source
Install Node 22, Rust and the Microsoft C++ Build Tools, then:

    npm install
    npx tauri icon logo.svg
    npx tauri build

## Data
Stored in `%APPDATA%\com.sabinayasapkota.fillmark\journal.db`. Backups are saved beside it; copy them elsewhere for safety.
To restore, close the app and replace `journal.db` with a backup.

## Structure
`src/` interface, `src-tauri/` Rust and database, `.github/` release build.

## Contributing
Open an issue before large changes. Run `cargo test` and `npm run build` first.

## License
MIT
