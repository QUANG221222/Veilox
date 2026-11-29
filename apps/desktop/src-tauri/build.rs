fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "desktop_status",
            "inspect_lines",
            "inspect_text",
            "rewrite_prompt",
            "load_management",
            "save_policy",
            "purge_history",
            "prompt_monitor_status",
            "prompt_monitor_control",
        ]),
    ))
    .expect("failed to generate the VEILOX desktop configuration");
}
