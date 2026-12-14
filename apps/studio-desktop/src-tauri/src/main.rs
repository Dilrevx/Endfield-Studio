// Prevents an additional console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod dds;
mod native;
mod roots;
mod sidecar;
mod studiofs;

#[cfg(target_os = "macos")]
fn bring_to_front(app: &tauri::AppHandle) {
    use tauri::Manager;

    // Reuse the live webview, including its route, scene and playback state.
    if let Some(window) = app.get_webview_window("main") {
        let _ = app.show();
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn main() {
    let builder = tauri::Builder::default();
    // Register first, before creating windows or spawning a second backend.
    // tauri-build sets dev from tauri/custom-protocol. The CLI does not need
    // to enable the similarly named feature on our own crate.
    #[cfg(all(target_os = "macos", not(dev)))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
        bring_to_front(app);
    }));

    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .manage(roots::RootRegistry::new())
        .manage(sidecar::SidecarState::new())
        .register_uri_scheme_protocol("studiofs", |ctx, request| {
            studiofs::handle_request(ctx.app_handle(), request)
        })
        .invoke_handler(tauri::generate_handler![
            sidecar::studio_invoke,
            studiofs::studiofs_check,
            native::open_path,
            native::stage_read_glb,
            native::decode_eff_dds
        ])
        .setup(|app| {
            sidecar::spawn_backend(app.handle());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|_app, _event| {
        // Opening the same bundle from Finder or the Dock can skip main entirely.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = _event {
            bring_to_front(_app);
        }
    });
}
