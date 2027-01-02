// NightShift menu bar app (F11). A thin shell over the executor command-line program:
// every rule lives in `executor/cli.mjs`, so the desktop and headless modes cannot disagree.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs::OpenOptions;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_dialog::DialogExt;

const POLL: Duration = Duration::from_secs(3);

/// Where Node and the executor program are, and the search path the executor needs to find Codex.
struct Runtime {
    node: Option<PathBuf>,
    cli: PathBuf,
    path: String,
}

struct Items {
    status: MenuItem<tauri::Wry>,
    revision: MenuItem<tauri::Wry>,
    toggle: MenuItem<tauri::Wry>,
    pause: MenuItem<tauri::Wry>,
    recording: MenuItem<tauri::Wry>,
    watch: MenuItem<tauri::Wry>,
    call_yes: MenuItem<tauri::Wry>,
    call_no: MenuItem<tauri::Wry>,
}

#[derive(Default)]
struct Last(Mutex<Value>);

#[derive(Default)]
struct InitialPage(Mutex<Option<String>>);

#[tauri::command]
fn initial_page(state: State<InitialPage>) -> Option<String> {
    state.0.lock().unwrap().take()
}

#[derive(Serialize)]
struct CliResult {
    code: i32,
    stdout: String,
    stderr: String,
}

/// An app started from Finder gets a minimal PATH. Ask the login shell what the terminal would use.
fn login_environment() -> (Option<PathBuf>, String) {
    let inherited = std::env::var("PATH").unwrap_or_default();
    if let Ok(node) = std::env::var("NIGHTSHIFT_NODE") {
        return (Some(PathBuf::from(node)), inherited);
    }
    if cfg!(windows) {
        return (Some(PathBuf::from("node")), inherited);
    }
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
    let output = Command::new(shell)
        .args(["-lc", "printf '%s\\n%s\\n' \"$(command -v node)\" \"$PATH\""])
        .stdin(Stdio::null())
        .output();
    if let Ok(output) = output {
        let text = String::from_utf8_lossy(&output.stdout);
        let mut lines = text.lines().rev();
        let path = lines.next().unwrap_or_default().trim().to_string();
        let node = lines.next().unwrap_or_default().trim().to_string();
        if node.starts_with('/') {
            return (Some(PathBuf::from(node)), if path.is_empty() { inherited } else { path });
        }
    }
    (None, inherited)
}

fn locate_cli(app: &AppHandle) -> PathBuf {
    if let Ok(path) = std::env::var("NIGHTSHIFT_CLI") {
        return PathBuf::from(path);
    }
    if let Ok(resources) = app.path().resource_dir() {
        let bundled = resources.join("executor").join("cli.mjs");
        if bundled.exists() {
            return bundled;
        }
    }
    // Development build: run the program from the source tree.
    PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/../../executor/cli.mjs"))
}

fn state_home() -> PathBuf {
    if let Ok(home) = std::env::var("NIGHTSHIFT_HOME") {
        return PathBuf::from(home);
    }
    let user = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")).unwrap_or_default();
    PathBuf::from(user).join(".nightshift")
}

fn command(runtime: &Runtime, args: &[String]) -> Result<Command, String> {
    let node = runtime.node.as_ref().ok_or("Node.js 22 was not found. Install it, then reopen NightShift")?;
    let mut command = Command::new(node);
    command.arg(&runtime.cli).args(args).env("PATH", &runtime.path).stdin(Stdio::null());
    Ok(command)
}

fn run_cli(runtime: &Runtime, args: &[String]) -> CliResult {
    match command(runtime, args).and_then(|mut c| c.output().map_err(|e| e.to_string())) {
        Ok(output) => CliResult {
            code: output.status.code().unwrap_or(1),
            stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
        },
        Err(error) => CliResult { code: 1, stdout: String::new(), stderr: error },
    }
}

fn run_cli_with_stdin(runtime: &Runtime, args: &[String], input: &[u8]) -> CliResult {
    let mut cmd = match command(runtime, args) {
        Ok(c) => c,
        Err(error) => return CliResult { code: 1, stdout: String::new(), stderr: error },
    };
    cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(error) => return CliResult { code: 1, stdout: String::new(), stderr: error.to_string() },
    };
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(input);
    }
    match child.wait_with_output() {
        Ok(output) => CliResult {
            code: output.status.code().unwrap_or(1),
            stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
        },
        Err(error) => CliResult { code: 1, stdout: String::new(), stderr: error.to_string() },
    }
}

fn parse_site_json(result: CliResult) -> Result<Value, String> {
    if result.code != 0 {
        let msg = result.stderr.trim();
        return Err(if msg.is_empty() { "Site session helper failed".into() } else { msg.to_string() });
    }
    serde_json::from_str(&result.stdout).map_err(|e| format!("Invalid JSON from site helper: {e}"))
}

#[derive(Deserialize, Serialize)]
struct SiteApiRequest {
    method: String,
    path: String,
    #[serde(default)]
    body: Option<Value>,
    #[serde(default, rename = "idempotencyKey")]
    idempotency_key: Option<String>,
}

#[tauri::command(async)]
fn site_auth_status(runtime: State<Runtime>) -> Result<Value, String> {
    parse_site_json(run_cli(&runtime, &["site".into(), "status".into()]))
}

#[tauri::command(async)]
fn site_auth_start(runtime: State<Runtime>, site: Option<String>) -> Result<Value, String> {
    let mut args = vec!["site".into(), "auth-start".into()];
    if let Some(s) = site {
        if !s.trim().is_empty() {
            args.push(s);
        }
    }
    parse_site_json(run_cli(&runtime, &args))
}

#[tauri::command(async)]
fn site_auth_poll(runtime: State<Runtime>) -> Result<Value, String> {
    parse_site_json(run_cli(&runtime, &["site".into(), "auth-poll".into()]))
}

#[tauri::command(async)]
fn site_sign_out(runtime: State<Runtime>) -> Result<Value, String> {
    parse_site_json(run_cli(&runtime, &["site".into(), "sign-out".into()]))
}

#[tauri::command(async)]
fn site_api(runtime: State<Runtime>, request: SiteApiRequest) -> Result<Value, String> {
    let method = request.method.to_uppercase();
    if !matches!(method.as_str(), "GET" | "POST" | "PUT" | "PATCH" | "DELETE") {
        return Err("Unsupported HTTP method".into());
    }
    if !request.path.starts_with("/api/") || request.path.starts_with("/api/executor/") {
        return Err("Only NightShift member /api/ paths are allowed".into());
    }
    let payload = serde_json::to_vec(&request).map_err(|e| e.to_string())?;
    parse_site_json(run_cli_with_stdin(&runtime, &["site".into(), "api".into()], &payload))
}

/// Start the executor as its own process. It keeps running if this app quits, like the headless mode.
fn spawn_executor(runtime: &Runtime) -> Result<(), String> {
    let home = state_home();
    std::fs::create_dir_all(&home).map_err(|e| e.to_string())?;
    let log = OpenOptions::new()
        .create(true)
        .append(true)
        .open(home.join("executor.log"))
        .map_err(|e| e.to_string())?;
    let errors = log.try_clone().map_err(|e| e.to_string())?;
    let mut command = command(runtime, &["start".to_string()])?;
    command.stdout(log).stderr(errors);
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    let mut child = command.spawn().map_err(|e| e.to_string())?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[tauri::command(async)]
fn cli(runtime: State<Runtime>, args: Vec<String>) -> CliResult {
    // The settings page gets these subcommands only. `start` has its own command because it never returns.
    const ALLOWED: [&str; 16] = [
        "status", "logs", "stop", "pause", "resume", "pair", "unpair", "repo", "worktree", "agent", "limits", "record", "workspace",
        "concierge", "live", "dictate",
    ];
    let manager = matches!(args.as_slice(), [name, operation] if name == "manager" && matches!(operation.as_str(), "status" | "open-login"))
        || matches!(args.as_slice(), [name, operation, flag] if name == "manager" && operation == "status" && flag == "--refresh");
    if !manager && !args.first().is_some_and(|name| ALLOWED.contains(&name.as_str())) {
        return CliResult { code: 1, stdout: String::new(), stderr: "This command is not available here".into() };
    }
    run_cli(&runtime, &args)
}

#[tauri::command(async)]
fn start_executor(app: AppHandle, runtime: State<Runtime>) -> Result<(), String> {
    spawn_executor(&runtime)?;
    std::thread::sleep(Duration::from_millis(600));
    refresh(&app);
    Ok(())
}

#[tauri::command(async)]
fn pick_folder(app: AppHandle) -> Option<String> {
    app.dialog().file().blocking_pick_folder().map(|path| path.to_string())
}

#[tauri::command(async)]
fn pick_file(app: AppHandle) -> Option<String> {
    app.dialog().file().blocking_pick_file().map(|path| path.to_string())
}

#[tauri::command(async)]
fn open_site(url: String) -> Result<(), String> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("Only web addresses can be opened".into());
    }
    let mut command = if cfg!(target_os = "macos") {
        Command::new("open")
    } else if cfg!(windows) {
        let mut c = Command::new("rundll32");
        c.arg("url.dll,FileProtocolHandler");
        c
    } else {
        Command::new("xdg-open")
    };
    command.arg(url).spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// The menu line for the revision this package was built from. `build` is the `build` part of the executor's
/// status: the short form, with `-dirty` when the tree had changes that were not committed.
fn revision_line(build: &Value) -> String {
    match build["label"].as_str() {
        Some(label) => format!("Revision {label}"),
        None if build["damaged"].is_string() => "Revision unknown: the build information is damaged".to_string(),
        None => "Revision: not a packaged build".to_string(),
    }
}

/// Read the executor state and bring the menu in line with it.
fn refresh(app: &AppHandle) {
    let runtime = app.state::<Runtime>();
    let result = run_cli(&runtime, &["status".to_string(), "--json".to_string()]);
    let status: Value = serde_json::from_str(&result.stdout).unwrap_or(Value::Null);
    let items = app.state::<Items>();
    let running = status["running"].is_number();
    let paused = status["paused"].as_bool().unwrap_or(false);
    // A recording is shown in the menu bar itself for as long as it runs.
    let recording = status["recording"].as_str();
    let _ = items.recording.set_enabled(recording.is_some());
    let _ = items.recording.set_text(match recording {
        Some(title) => format!("Stop recording: {title}"),
        None => "Not recording".to_string(),
    });
    // Whether this computer asks on the site before recording when a call program holds the microphone.
    let watching = status["watching"].as_bool().unwrap_or(false);
    let _ = items.watch.set_text(if watching { "Noticing calls: on" } else { "Noticing calls: off" });
    // A call program holds the microphone and the owner has not said yet whether to record: the menu bar says so.
    let asking = status["call"]["asking"]["apps"]
        .as_array()
        .map(|apps| apps.iter().filter_map(|a| a.as_str()).collect::<Vec<_>>().join(", "));
    let _ = items.call_yes.set_enabled(asking.is_some());
    let _ = items.call_no.set_enabled(asking.is_some());
    let _ = items.call_yes.set_text(match &asking {
        Some(apps) => format!("A call is on ({apps}): record it. Everyone is told"),
        None => "No call is being asked about".to_string(),
    });
    let line = if status.is_null() {
        let reason = result.stderr.lines().next().unwrap_or("The executor program did not answer");
        format!("Unavailable: {reason}")
    } else if status["paired"].is_null() {
        "Not paired. Open Settings".to_string()
    } else if status["paired"]["revoked"].as_bool().unwrap_or(false) {
        "Revoked by the site. Pair again".to_string()
    } else if !running {
        "Executor stopped".to_string()
    } else if !status["connected"].as_bool().unwrap_or(false) {
        // The part that failed, as the executor found it: the site, its database, a time limit.
        match status["outage"]["text"].as_str() {
            Some(text) => format!("Not connected: {text}"),
            None => "Running, not connected to the site yet".to_string(),
        }
    } else if let Some(task) = status["active"]["task"].as_i64() {
        format!("Working on task {task}")
    } else if paused {
        "Paused: no new work".to_string()
    } else {
        "Ready, waiting for work".to_string()
    };
    let _ = items.status.set_text(&line);
    // The revision the package was built from, as the executor inside it reads it: the window shows the same value.
    let _ = items.revision.set_text(revision_line(&status["build"]));
    let _ = items.toggle.set_text(if running { "Stop executor" } else { "Start executor" });
    let _ = items.pause.set_text(if paused { "Resume new work" } else { "Pause new work" });
    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_title(Some(if asking.is_some() { "● CALL?" } else if recording.is_some() { "● REC" } else { "" }));
        let _ = tray.set_tooltip(Some(format!("NightShift: {line}")));
    }
    *app.state::<Last>().0.lock().unwrap() = status;
}

fn show_settings(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("settings") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn menu_action(app: &AppHandle, id: &str) {
    let last = app.state::<Last>().0.lock().unwrap().clone();
    let runtime = app.state::<Runtime>();
    match id {
        "toggle" => {
            if last["running"].is_number() {
                run_cli(&runtime, &["stop".to_string()]);
            } else if last["paired"].is_null() {
                show_settings(app);
            } else if let Err(error) = spawn_executor(&runtime) {
                let _ = app.state::<Items>().status.set_text(format!("Could not start: {error}"));
                return;
            }
            std::thread::sleep(Duration::from_millis(600));
        }
        "pause" => {
            let verb = if last["paused"].as_bool().unwrap_or(false) { "resume" } else { "pause" };
            run_cli(&runtime, &[verb.to_string()]);
        }
        "recording" => {
            run_cli(&runtime, &["record".to_string(), "stop".to_string()]);
        }
        "watch" => {
            // Off until the owner turns it on. Nothing is recorded before the owner answers on the site.
            let verb = if last["watching"].as_bool().unwrap_or(false) { "off" } else { "on" };
            run_cli(&runtime, &["record".to_string(), "watch".to_string(), verb.to_string()]);
        }
        "call_yes" => {
            run_cli(&runtime, &["record".to_string(), "answer".to_string(), "record".to_string()]);
        }
        "call_no" => {
            run_cli(&runtime, &["record".to_string(), "answer".to_string(), "decline".to_string()]);
        }
        "cockpit" => {
            show_settings(app);
            if let Some(window) = app.get_webview_window("settings") {
                let _ = window.emit("open-project-workspace", ());
            }
        }
        "settings" => show_settings(app),
        "quit" => app.exit(0),
        _ => {}
    }
    refresh(app);
}

fn main() {
    let open_workspace = std::env::args().any(|arg| arg == "--open-workspace");
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Last::default())
        .manage(InitialPage(Mutex::new(if open_workspace { Some("workspace".to_string()) } else { None })))
        .invoke_handler(tauri::generate_handler![
            cli, start_executor, pick_folder, pick_file, open_site, initial_page,
            site_auth_status, site_auth_start, site_auth_poll, site_sign_out, site_api
        ])
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let handle = app.handle().clone();
            let (node, path) = login_environment();
            app.manage(Runtime { node, cli: locate_cli(&handle), path });

            let status = MenuItem::with_id(app, "status", "Starting…", false, None::<&str>)?;
            let revision = MenuItem::with_id(app, "revision", "Revision …", false, None::<&str>)?;
            let toggle = MenuItem::with_id(app, "toggle", "Start executor", true, None::<&str>)?;
            let pause = MenuItem::with_id(app, "pause", "Pause new work", true, None::<&str>)?;
            let cockpit = MenuItem::with_id(app, "cockpit", "Open Cockpit", true, None::<&str>)?;
            let settings = MenuItem::with_id(app, "settings", "Settings…", true, None::<&str>)?;
            let recording = MenuItem::with_id(app, "recording", "Not recording", false, None::<&str>)?;
            let watch = MenuItem::with_id(app, "watch", "Noticing calls: off", true, None::<&str>)?;
            let call_yes = MenuItem::with_id(app, "call_yes", "No call is being asked about", false, None::<&str>)?;
            let call_no = MenuItem::with_id(app, "call_no", "Not this call", false, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit NightShift menu", true, None::<&str>)?;
            let menu = Menu::with_items(
                app,
                &[
                    &status,
                    &revision,
                    &PredefinedMenuItem::separator(app)?,
                    &toggle,
                    &pause,
                    &recording,
                    &watch,
                    &call_yes,
                    &call_no,
                    &PredefinedMenuItem::separator(app)?,
                    &cockpit,
                    &settings,
                    &PredefinedMenuItem::separator(app)?,
                    &quit,
                ],
            )?;
            app.manage(Items { status, revision, toggle, pause, recording, watch, call_yes, call_no });

            TrayIconBuilder::with_id("main")
                .icon(Image::from_bytes(include_bytes!("../icons/tray.png"))?)
                .icon_as_template(true)
                .tooltip("NightShift")
                .menu(&menu)
                .show_menu_on_left_click(true)
                .on_menu_event(|app, event| {
                    let app = app.clone();
                    let id = event.id.as_ref().to_string();
                    // Menu actions start processes, so they stay off the interface thread.
                    std::thread::spawn(move || menu_action(&app, &id));
                })
                .build(app)?;

            if open_workspace {
                show_settings(&handle);
            }
            std::thread::spawn(move || {
                refresh(&handle);
                // Nothing works before pairing, so the first thing shown is where to do it.
                if handle.state::<Last>().0.lock().unwrap()["paired"].is_null() {
                    show_settings(&handle);
                }
                loop {
                    std::thread::sleep(POLL);
                    refresh(&handle);
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the settings window keeps the menu bar item alive.
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .run(tauri::generate_context!())
        .expect("NightShift menu could not start");
}

#[cfg(test)]
mod tests {
    use super::revision_line;
    use serde_json::{json, Value};

    #[test]
    fn the_menu_shows_the_short_revision_and_marks_a_dirty_build() {
        let clean = json!({ "commit": "a".repeat(40), "short": "aaaaaaa", "dirty": false, "label": "aaaaaaa", "full": "a".repeat(40) });
        assert_eq!(revision_line(&clean), "Revision aaaaaaa");
        let dirty = json!({ "commit": "a".repeat(40), "short": "aaaaaaa", "dirty": true, "label": "aaaaaaa-dirty", "full": format!("{}-dirty", "a".repeat(40)) });
        assert_eq!(revision_line(&dirty), "Revision aaaaaaa-dirty");
    }

    #[test]
    fn a_copy_that_is_not_a_package_and_a_damaged_file_are_said_plainly() {
        assert_eq!(revision_line(&Value::Null), "Revision: not a packaged build");
        assert_eq!(revision_line(&json!({ "damaged": "no commit" })), "Revision unknown: the build information is damaged");
    }
}
