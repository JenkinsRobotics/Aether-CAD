# Standalone Aether CAD

**macOS (Jonathan, 2026-12-01):** the Mac app is a native Swift window on the system's WebKit, the way NexusUI's
app_window works: `desktop/mac/AetherCAD.swift` with Aether UI's `native/StudioWindowChrome.swift` (the page draws
under the title bar; its header, or the title bar's strip on any page, drags the window). It shows the Studio
server's CAD when one answers (sign-in, Drive, account) and otherwise this computer's copy, served by
`desktop/runtime.cjs` (the same `server.cjs`, run by Node) with files in a folder chosen through `desktop/mac/folders.js`.
Build it with `npm run desktop:mac` (after `npm run build` and `npm run desktop:service`); it becomes
`Aether CAD.app` at the repository root. `AETHER_DESKTOP_PROFILE=<name>` runs a second copy with its own sign-in
and settings. Not yet: a distributable signed Mac package that bundles Node.

**Windows (Jonathan, 2026-12-02):** a Tauri app on the system's web view (WebView2), replacing Electron:
`desktop/windows/` (`src/main.rs`, `tauri.conf.json`). It starts the same `runtime.cjs` with a bundled Node, opens
the Studio server's CAD when one answers (checked with Windows' trust store, where the Studio CA is installed) and
otherwise this computer's, and keeps Windows' own title bar. WebView2 has `showDirectoryPicker`, so no folder bridge.
`npm run desktop:start` runs it from this checkout (on a Mac too, in WebKit, for development).

The desktop shell packages the same `dist` frontend, OCCT WebAssembly kernel,
examples and version-pinned CAD container services as the hosted editor. It does
not connect to Studio, require an account, or depend on an installed Python/Node.
Files use the existing local-folder adapter and content fingerprint save guards.
Studio collaboration, PDM and accounts remain server services.

## Install and use

On Windows, run the x64 `.exe` installer. It is unsigned, so Windows may ask for approval. The Mac app is not
packaged for download yet.

Launch Aether CAD and choose a local folder. Create or open a `.aethercad` design;
that folder holds your saved documents. The editor and geometry engine run on
your machine without a Studio account or an internet connection. Keep the folder
available between sessions. Files can also be uploaded to hosted CAD; the native
sketches and feature history use the same format in both editions.

Studio accounts, collaboration and server PDM are not offline services. The
Studio Server installer is intentionally unavailable from the CAD download page.

## Build

Build on Windows. Python 3.13, Node and Rust are build tools; PyInstaller bundles Python and
`desktop:package` bundles the Node that runs it.

```sh
python3 tools/fetch-vendor.py
npm --prefix aether-engine ci
npm ci
npm run build
python3 -m pip install pyinstaller==6.16.0
python3 desktop/build-service.py
npm run desktop:test
npm run desktop:package
```

The installer is in `desktop/windows/target/release/bundle/nsis`. The GitHub `Standalone installers` workflow
builds it on Windows and retains it. It does not automatically publish an unqualified installer.

## Qualification and publishing

On Windows, run `node scripts/verify-desktop.mjs` with Playwright available; it drives the app's WebView2
through its debugging port. Set `AETHER_DESKTOP_EXECUTABLE` to the packaged executable to test the installed app.
The test uses a disposable profile and browser filesystem handles; it does not
exercise the native folder-selection dialog. Also manually test that dialog,
create/edit/save/reopen, installation/uninstallation, and disconnected networking
on each target platform. Preserve feature history and compare with hosted CAD.

Windows signing is not configured here; the installer carries no verified publisher signature. The Windows app has
not yet been run on Windows: the WebView2 folder picker, install/uninstall and the server connection need that test.
Never instruct users to disable system security globally.

After qualification, upload the `.exe` (x64) plus checksums to
the matching `desktop-v<desktop/windows/tauri.conf.json version>` GitHub release. Only then
set CAD's `desktop_release` in Studio `dev/site/apps.py`, regenerate with
`python3 dev/site/build_pages.py --app cad`, and publish the CAD site. The page
keeps unavailable platform downloads disabled until that release is uploaded.
Aether Studio Server installation remains disabled.

The loopback origin is private to the desktop runtime and stable across launches
so local file grants and recovery drafts survive restarts. A port conflict fails
visibly instead of silently switching origins and abandoning recovery data.
