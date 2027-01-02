fn main() {
    // The package carries the revision it was built from (#103). `tauri build` writes the file first; a plain
    // `cargo check` needs `node desktop/build-info.mjs` once, because tauri-build refuses a resource that is not there.
    println!("cargo:rerun-if-changed=build-info.json");
    if !std::path::Path::new("build-info.json").exists() {
        panic!("build-info.json is missing. Run `node desktop/build-info.mjs` first (`tauri build` does it)");
    }
    tauri_build::build()
}
