use serde::Serialize;
use std::process::Command;

#[derive(Serialize)]
struct ActivityStatus {
    front_app: String,
    idle_seconds: f64,
}

#[tauri::command]
fn activity_status() -> ActivityStatus {
    let front_app = Command::new("osascript")
        .args([
            "-e",
            "tell application \"System Events\" to get name of first application process whose frontmost is true",
        ])
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_default();

    let idle_seconds = Command::new("ioreg")
        .args(["-c", "IOHIDSystem"])
        .output()
        .map(|o| {
            let text = String::from_utf8_lossy(&o.stdout);
            for line in text.lines() {
                if line.contains("HIDIdleTime") {
                    if let Some(value) = line.split('=').nth(1) {
                        if let Ok(ns) = value.trim().parse::<f64>() {
                            return ns / 1_000_000_000.0;
                        }
                    }
                }
            }
            0.0
        })
        .unwrap_or(0.0);

    ActivityStatus {
        front_app,
        idle_seconds,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_process::init());
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }
    builder
        .invoke_handler(tauri::generate_handler![activity_status])
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
