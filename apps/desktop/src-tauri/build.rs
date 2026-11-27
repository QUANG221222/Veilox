fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["desktop_status", "inspect_text"]),
    ))
    .expect("failed to generate the VEILOX desktop configuration");
}
