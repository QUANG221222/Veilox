fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "desktop_status",
            "inspect_text",
            "load_management",
            "save_policy",
            "purge_history",
        ]),
    ))
    .expect("failed to generate the VEILOX desktop configuration");
}
