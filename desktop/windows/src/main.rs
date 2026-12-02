// Aether CAD for Windows (2026-12-02): a Tauri window on the system's web view (WebView2), the same idea as the Mac
// app (desktop/mac, WKWebView) and NexusUI's app_window. Node runs this computer's CAD runtime (desktop/runtime.cjs);
// the window shows the Studio server's CAD when that server answers (sign-in, Drive, account), else this computer's.
// The window keeps the system's own title bar, as the Electron app it replaces did on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{
    collections::HashSet,
    io::{BufRead, BufReader, Read},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{webview::NewWindowResponse, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};

const EXE: &str = if cfg!(windows) { ".exe" } else { "" };

/// The window stays on this app: its local runtime, or an Aether Studio server it connected to. Connecting opens this
/// app on the server (an https address, or http on this computer, at /cad/); that server's own pages, sign-in
/// included, may then load. Anything else is refused.
fn allowed(url: &Url, local: &str, servers: &Mutex<HashSet<String>>) -> bool {
    if url.as_str() == "about:blank" {
        return true;
    }
    let origin = url.origin().ascii_serialization();
    let mut servers = servers.lock().unwrap();
    if origin == local || servers.contains(&origin) {
        return true;
    }
    let loopback = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if (url.scheme() == "https" || (url.scheme() == "http" && loopback)) && url.path().starts_with("/cad/") {
        servers.insert(origin);
        return true;
    }
    false
}

/// Starts runtime.cjs; returns it, its origin and the address the window opens.
fn start_runtime(resources: &Path, data: &Path) -> Result<(Child, String, String), String> {
    let packaged = resources.join("runtime.cjs").is_file();
    let root = if packaged { resources.to_path_buf() } else { Path::new(env!("CARGO_MANIFEST_DIR")).join("../..") };
    let (script, service) = if packaged {
        (root.join("runtime.cjs"), root.join(format!("cad-service/cad-service{EXE}")))
    } else {
        (root.join("desktop/runtime.cjs"), root.join(format!("build/desktop-service/cad-service/cad-service{EXE}")))
    };
    if !root.join("dist/index.html").is_file() {
        return Err(format!("The CAD app is not built. Run npm run build in {}.", root.display()));
    }
    let bundled = root.join(format!("node/node{EXE}"));
    let node = std::env::var_os("AETHER_NODE").map(PathBuf::from)
        .unwrap_or_else(|| if bundled.is_file() { bundled } else { PathBuf::from("node") });
    let mut command = Command::new(node);
    command.arg("--use-system-ca").arg(script).arg(root.join("dist")).arg(service).arg("").arg(data)
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000); // no console window
    let mut child = command.spawn().map_err(|e| format!("Aether CAD needs Node.js to run its geometry engine ({e})."))?;
    let mut output = BufReader::new(child.stdout.take().unwrap());
    let (mut origin, mut start) = (String::new(), String::new());
    output.read_line(&mut origin).ok();
    output.read_line(&mut start).ok();
    let (origin, start) = (origin.trim().to_string(), start.trim().to_string());
    if !origin.starts_with("http://127.0.0.1:") || start.is_empty() {
        let mut why = String::new();
        child.stderr.take().unwrap().read_to_string(&mut why).ok();
        return Err(format!("This computer's CAD runtime did not start: {}", why.trim()));
    }
    Ok((child, origin, start))
}

/// Remembers the server the window is on, and leaving it for this computer (Work locally), for the next launch.
fn remember(data: &Path, origin: &str, connected: bool) {
    let value = serde_json::json!({ "origin": origin, "connected": connected });
    let _ = std::fs::write(data.join("studio-server.json"), value.to_string());
}

fn open_in_browser(url: &Url) {
    if url.scheme() != "https" && url.scheme() != "mailto" {
        return;
    }
    #[cfg(windows)]
    let _ = Command::new("rundll32").args(["url.dll,FileProtocolHandler", url.as_str()]).spawn();
    #[cfg(target_os = "macos")]
    let _ = Command::new("open").arg(url.as_str()).spawn();
}

fn main() {
    let runtime: Arc<Mutex<Option<Child>>> = Arc::default();
    let held = runtime.clone();
    let app = tauri::Builder::default()
        .setup(move |app| {
            // AETHER_DESKTOP_TEST_PROFILE: a disposable profile for scripts/verify-desktop.mjs.
            let data = std::env::var_os("AETHER_DESKTOP_TEST_PROFILE").map(PathBuf::from)
                .map_or_else(|| app.path().app_data_dir(), Ok)?;
            std::fs::create_dir_all(&data)?;
            let started = start_runtime(&app.path().resource_dir()?, &data);
            let address = match &started {
                Ok((_, _, start)) => WebviewUrl::External(Url::parse(start)?),
                Err(_) => WebviewUrl::App("index.html".into()),
            };
            let window = WebviewWindowBuilder::new(app, "main", address)
                .title("Aether CAD").inner_size(1440.0, 960.0).min_inner_size(900.0, 600.0)
                .data_directory(data.join("webview"));
            let (mut child, local, start) = match started {
                Ok(started) => started,
                Err(why) => {
                    window.initialization_script(format!("window.aetherError = {};", serde_json::json!(why))).build()?;
                    return Ok(());
                }
            };
            let mut errors = child.stderr.take().unwrap();
            std::thread::spawn(move || std::io::copy(&mut errors, &mut std::io::sink()));
            *held.lock().unwrap() = Some(child);
            let servers: Arc<Mutex<HashSet<String>>> = Arc::default();
            let start = Url::parse(&start)?;
            if start.origin().ascii_serialization() != local {
                servers.lock().unwrap().insert(start.origin().ascii_serialization());
            }
            let shown = Mutex::new(start.origin().ascii_serialization());
            let (guard, popups) = (servers.clone(), servers.clone());
            let popup_local = local.clone();
            window
                .on_navigation(move |url| {
                    if !allowed(url, &local, &guard) {
                        return false;
                    }
                    // Only leaving a server for this computer is a choice to stay local next time.
                    let origin = url.origin().ascii_serialization();
                    let mut shown = shown.lock().unwrap();
                    if guard.lock().unwrap().contains(&origin) {
                        remember(&data, &origin, true);
                    } else if origin == local && guard.lock().unwrap().contains(&*shown) {
                        remember(&data, &shown, false);
                    }
                    *shown = origin;
                    true
                })
                .on_new_window(move |url, _| {
                    if allowed(&url, &popup_local, &popups) {
                        NewWindowResponse::Allow
                    } else {
                        open_in_browser(&url);
                        NewWindowResponse::Deny
                    }
                })
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Aether CAD could not start");
    app.run(move |_, event| {
        if let RunEvent::Exit = event {
            // Closing its input stops the runtime, which stops the CAD service it started.
            if let Some(mut child) = runtime.lock().unwrap().take() {
                drop(child.stdin.take());
                let deadline = Instant::now() + Duration::from_secs(3);
                while Instant::now() < deadline && matches!(child.try_wait(), Ok(None)) {
                    std::thread::sleep(Duration::from_millis(50));
                }
                let _ = child.kill();
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_window_stays_on_the_local_runtime_or_a_studio_server() {
        let servers = Mutex::new(HashSet::new());
        let ok = |url: &str| allowed(&Url::parse(url).unwrap(), "http://127.0.0.1:5555", &servers);
        assert!(ok("http://127.0.0.1:5555/cad/"));
        assert!(!ok("https://evil.example/")); // not a connection
        assert!(!ok("http://evil.example/cad/")); // plain http only on this computer
        assert!(!ok("javascript:alert(1)"));
        assert!(ok("https://aetherstudio.local:8780/cad/?local=x")); // connecting opens CAD on the server
        assert!(ok("https://aetherstudio.local:8780/")); // then its own pages (sign-in)
        assert!(ok("http://localhost:8780/cad/"));
        assert!(ok("about:blank"));
    }
}
