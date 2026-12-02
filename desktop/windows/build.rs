fn main() {
    // Node is bundled from here by npm run desktop:package; development runs use the computer's Node.
    std::fs::create_dir_all("../../build/desktop-node").unwrap();
    tauri_build::build()
}
