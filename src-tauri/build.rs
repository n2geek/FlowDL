fn main() {
    // Ensure Cargo rebuilds whenever package.json (version + releaseNotes) changes.
    println!("cargo:rerun-if-changed=../package.json");
    tauri_build::build()
}
