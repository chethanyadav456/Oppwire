// Launches the Python backend as a child process, captures the one-time admin token from its stdout,
// and hands (port, token) to the UI. The token never touches disk.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{Manager, RunEvent, State, WindowEvent};

const TOKEN_PREFIX: &str = "OPPWIRE_ADMIN_TOKEN=";
const ERROR_PREFIX: &str = "OPPWIRE_ERROR=";
const DEFAULT_PORT: u16 = 47821;

#[derive(Clone, Serialize)]
#[serde(tag = "status", rename_all = "lowercase")]
enum Phase {
    Starting,
    Ready { token: String },
    Failed { error: String },
}

struct Backend {
    port: u16,
    phase: Arc<Mutex<Phase>>,
    child: Arc<Mutex<Option<Child>>>,
}

#[derive(Serialize)]
struct Info {
    port: u16,
    #[serde(flatten)]
    phase: Phase,
}

#[tauri::command]
fn backend_info(state: State<'_, Backend>) -> Info {
    Info {
        port: state.port,
        phase: state.phase.lock().unwrap().clone(),
    }
}

/// Restarts the backend, after an update that stopped it did not go through.
#[tauri::command(async)]
fn start_backend(state: State<'_, Backend>) {
    stop(&state.child);
    *state.phase.lock().unwrap() = Phase::Starting;
    spawn_backend(state.port, state.phase.clone(), state.child.clone());
}

/// Before an update is installed: a running backend would keep its file locked on Windows.
#[tauri::command(async)]
fn stop_backend(state: State<'_, Backend>) {
    stop(&state.child);
}

/// Closing its stdin asks the backend to leave; the kill is for one that does not.
fn stop(slot: &Mutex<Option<Child>>) {
    let Some(mut child) = slot.lock().unwrap().take() else {
        return;
    };
    drop(child.stdin.take());
    for _ in 0..50 {
        if !matches!(child.try_wait(), Ok(None)) {
            return;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let _ = child.kill();
    let _ = child.wait();
}

fn backend_command() -> std::io::Result<Command> {
    if cfg!(debug_assertions) {
        // `tauri dev`: run the backend from the repo with uv.
        let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/../../backend");
        let mut c = Command::new("uv");
        c.args(["run", "--project", dir, "python", "-m", "oppwire"]);
        c.env("OPPWIRE_DEV_ORIGIN", "http://localhost:1420"); // vite dev server origin, must match tauri.conf.json devUrl
        c.current_dir(dir); // pyproject has `package = false`, so `-m oppwire` only resolves from backend/
        Ok(c)
    } else {
        // Bundled sidecar: Tauri places `externalBin` next to the app executable, without the target-triple suffix.
        let exe = std::env::current_exe()?;
        let name = if cfg!(windows) {
            "oppwire-backend.exe"
        } else {
            "oppwire-backend"
        };
        #[allow(unused_mut)]
        let mut c = Command::new(exe.parent().expect("exe has a parent dir").join(name));
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: the sidecar is a console program
        }
        Ok(c)
    }
}

/// One stdout line of the backend during startup: the one-time admin token, a fatal error, or noise.
enum Handshake {
    Token(String),
    Error(String),
    Noise,
}

fn parse_backend_line(line: &str) -> Handshake {
    let line = line.trim();
    if let Some(t) = line.strip_prefix(TOKEN_PREFIX) {
        return Handshake::Token(t.to_string());
    }
    if let Some(e) = line.strip_prefix(ERROR_PREFIX) {
        return Handshake::Error(e.to_string());
    }
    Handshake::Noise
}

fn parse_port(value: Option<String>) -> u16 {
    value.and_then(|p| p.parse().ok()).unwrap_or(DEFAULT_PORT)
}

fn spawn_backend(port: u16, phase: Arc<Mutex<Phase>>, child_slot: Arc<Mutex<Option<Child>>>) {
    std::thread::spawn(move || {
        let fail = |e: String| *phase.lock().unwrap() = Phase::Failed { error: e };
        let mut cmd = match backend_command() {
            Ok(c) => c,
            Err(e) => return fail(format!("cannot locate backend: {e}")),
        };
        // The backend exits when this stdin pipe closes, so it cannot outlive the app, however the app ends.
        cmd.env("OPPWIRE_PORT", port.to_string())
            .env("OPPWIRE_EXIT_WITH_PARENT", "1");
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit());
        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => return fail(format!("cannot start backend: {e}")),
        };
        let stdout = child.stdout.take().expect("stdout was piped");
        *child_slot.lock().unwrap() = Some(child);

        let mut reader = BufReader::new(stdout);
        let mut line = String::new();
        loop {
            line.clear();
            match reader.read_line(&mut line) {
                Ok(0) | Err(_) => {
                    return fail("backend exited before reporting its admin token".into())
                }
                Ok(_) => match parse_backend_line(&line) {
                    Handshake::Token(t) => {
                        *phase.lock().unwrap() = Phase::Ready { token: t };
                        break;
                    }
                    Handshake::Error(e) => return fail(e),
                    Handshake::Noise => {}
                },
            }
        }
        // Keep draining so the child never blocks on a full stdout pipe.
        for _ in reader.lines() { /* empty */ }
    });
}

fn show_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn main() {
    let port = parse_port(std::env::var("OPPWIRE_PORT").ok());
    let backend = Backend {
        port,
        phase: Arc::new(Mutex::new(Phase::Starting)),
        child: Arc::new(Mutex::new(None)),
    };
    spawn_backend(port, backend.phase.clone(), backend.child.clone());

    let context = tauri::generate_context!();
    // Only builds made with an update key carry the config the updater needs; on Linux only an AppImage can replace itself.
    let updates = context.config().plugins.0.contains_key("updater")
        && (!cfg!(target_os = "linux") || std::env::var_os("APPIMAGE").is_some());
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_notification::init());
    if updates {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }
    builder
        .manage(backend)
        .setup(|app| {
            // Closing the window only hides it: the app keeps running so notifications still arrive. Quit lives in the tray.
            let open = MenuItem::with_id(app, "open", "Open Oppwire", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let mut tray = TrayIconBuilder::new()
                .menu(&Menu::with_items(app, &[&open, &quit])?)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "open" => show_main(app),
                    _ => app.exit(0),
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            Ok(())
        })
        .on_window_event(|w, e| {
            if let WindowEvent::CloseRequested { api, .. } = e {
                api.prevent_close();
                let _ = w.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            backend_info,
            start_backend,
            stop_backend
        ])
        .build(context)
        .expect("error while building Oppwire")
        .run(|app, event| {
            match event {
                RunEvent::Exit => stop(&app.state::<Backend>().child),
                #[cfg(target_os = "macos")]
                RunEvent::Reopen { .. } => show_main(app), // Dock click while hidden
                _ => {}
            }
        });
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_the_admin_token_line() {
        match parse_backend_line("OPPWIRE_ADMIN_TOKEN=abc123\n") {
            Handshake::Token(t) => assert_eq!(t, "abc123"),
            _ => panic!("the token line must parse as a token"),
        }
    }

    #[test]
    fn parses_an_error_line() {
        match parse_backend_line("OPPWIRE_ERROR=port already in use") {
            Handshake::Error(e) => assert_eq!(e, "port already in use"),
            _ => panic!("the error line must parse as an error"),
        }
    }

    #[test]
    fn any_other_line_is_noise() {
        assert!(matches!(
            parse_backend_line("INFO starting up"),
            Handshake::Noise
        ));
        assert!(matches!(parse_backend_line(""), Handshake::Noise));
        // a prefix inside the line does not count: only a line starting with it is the handshake
        assert!(matches!(
            parse_backend_line("log OPPWIRE_ADMIN_TOKEN=x"),
            Handshake::Noise
        ));
    }

    #[test]
    fn empty_token_still_counts() {
        // the backend owns token generation; the shell passes through whatever followed the prefix
        assert!(matches!(
            parse_backend_line("OPPWIRE_ADMIN_TOKEN="),
            Handshake::Token(_)
        ));
    }

    #[test]
    fn port_falls_back_to_the_default() {
        assert_eq!(parse_port(None), DEFAULT_PORT);
        assert_eq!(parse_port(Some("not a port".into())), DEFAULT_PORT);
        assert_eq!(parse_port(Some("99999".into())), DEFAULT_PORT); // does not fit u16
        assert_eq!(parse_port(Some("1234".into())), 1234);
    }

    #[test]
    fn phase_serializes_with_a_status_tag() {
        let starting = serde_json::to_value(Phase::Starting).unwrap();
        assert_eq!(starting, serde_json::json!({ "status": "starting" }));
        let ready = serde_json::to_value(Phase::Ready {
            token: "tok".into(),
        })
        .unwrap();
        assert_eq!(
            ready,
            serde_json::json!({ "status": "ready", "token": "tok" })
        );
        let failed = serde_json::to_value(Phase::Failed {
            error: "boom".into(),
        })
        .unwrap();
        assert_eq!(
            failed,
            serde_json::json!({ "status": "failed", "error": "boom" })
        );
    }

    #[test]
    fn info_flattens_the_phase() {
        let info = Info {
            port: 47821,
            phase: Phase::Ready {
                token: "tok".into(),
            },
        };
        let v = serde_json::to_value(info).unwrap();
        // the UI reads one flat object: port next to status and token
        assert_eq!(
            v,
            serde_json::json!({ "port": 47821, "status": "ready", "token": "tok" })
        );
    }
}
