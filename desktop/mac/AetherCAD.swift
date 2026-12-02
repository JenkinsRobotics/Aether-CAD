// Aether CAD for macOS (Jonathan, 2026-12-01): the same web app as hosted CAD in the system's WebKit window, as
// NexusUI's app_window does with pywebview. Aether UI's StudioWindowChrome draws the page under the title bar and lets
// its header drag the window. When an Aether Studio server answers, the window shows the server's CAD (sign-in, Drive,
// account); otherwise this computer's copy, served by desktop/runtime.cjs, with files in a folder the person chooses
// (folders.js). Windows has its own Tauri app (desktop/windows).
import AppKit
import WebKit

let defaultServer = "https://aetherstudio.local:8780"

func originOf(_ url: URL) -> String? {
    guard let scheme = url.scheme, let host = url.host else { return nil }
    let shown = host.contains(":") ? "[\(host)]" : host
    return url.port.map { "\(scheme)://\(shown):\($0)" } ?? "\(scheme)://\(shown)"
}

/// Where this copy keeps its settings and web data. AETHER_DESKTOP_PROFILE runs a second, separate copy (for example
/// to compare the navigation styles side by side).
struct Profile {
    let name = ProcessInfo.processInfo.environment["AETHER_DESKTOP_PROFILE"] ?? ""
    var folder: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Aether CAD", isDirectory: true)
        return name.isEmpty ? base : base.appendingPathComponent("Profiles/\(name)", isDirectory: true)
    }
    var dataStore: WKWebsiteDataStore {
        guard !name.isEmpty else { return .default() }
        // A stable identifier per profile name keeps its sign-in and settings between launches.
        var bytes = [UInt8](repeating: 0, count: 16)
        for (index, byte) in Array("aether-cad:\(name)".utf8).enumerated() { bytes[index % 16] = bytes[index % 16] &* 31 &+ byte }
        let id = NSUUID(uuidBytes: bytes) as UUID
        return WKWebsiteDataStore(forIdentifier: id)
    }
    func read(_ file: String) -> [String: Any] {
        guard let data = try? Data(contentsOf: folder.appendingPathComponent(file)),
              let value = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [:] }
        return value
    }
    func write(_ file: String, _ value: [String: Any]) {
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        if let data = try? JSONSerialization.data(withJSONObject: value) { try? data.write(to: folder.appendingPathComponent(file), options: .atomic) }
    }
}

struct LaunchError: LocalizedError { let errorDescription: String? }

final class AetherCADApplication: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate,
    WKDownloadDelegate, WKScriptMessageHandlerWithReply
{
    let profile = Profile()
    var runtimeOrigin = ""
    var runtime: Process?
    var runtimeInput: Pipe?
    /// Studio servers this window may show: connecting opens CAD on one (an https address, or http on this computer).
    var servers = Set<String>()
    var shownOrigin: String?
    var windows: [NSWindow] = []
    var chromes: [StudioWindowChrome] = []

    // MARK: Launch

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()
        do { try startRuntime() } catch { fail(error) }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification: Notification) {
        try? runtimeInput?.fileHandleForWriting.close()
        runtime?.terminate()
    }

    /// The app's files: inside the app when packaged, else the repository checkout the app sits in.
    var resources: URL {
        let packaged = Bundle.main.resourceURL!
        return FileManager.default.fileExists(atPath: packaged.appendingPathComponent("dist/index.html").path)
            ? packaged : Bundle.main.bundleURL.deletingLastPathComponent()
    }
    var packaged: Bool { resources == Bundle.main.resourceURL! }

    func nodePath() throws -> String {
        let environment = ProcessInfo.processInfo.environment
        let candidates = [environment["AETHER_NODE"], resources.appendingPathComponent("node/bin/node").path,
                          "/opt/homebrew/bin/node", "/usr/local/bin/node"].compactMap { $0 }
        if let node = candidates.first(where: { FileManager.default.isExecutableFile(atPath: $0) }) { return node }
        throw LaunchError(errorDescription: "Aether CAD needs Node.js to run its geometry engine. Install it from nodejs.org.")
    }

    func startRuntime() throws {
        let root = resources.appendingPathComponent("dist")
        let service = packaged ? resources.appendingPathComponent("cad-service/cad-service")
            : resources.appendingPathComponent("build/desktop-service/cad-service/cad-service")
        let script = resources.appendingPathComponent("desktop/runtime.cjs")
        guard FileManager.default.fileExists(atPath: root.appendingPathComponent("index.html").path) else {
            throw LaunchError(errorDescription: "The CAD app is not built. Run npm run build in \(resources.path).")
        }
        // A stable port keeps this computer's address, and with it the chosen folder's drafts, between launches.
        let port = profile.read("runtime-port.json")["port"] as? Int ?? 0
        let process = Process(), output = Pipe(), input = Pipe()
        process.executableURL = URL(fileURLWithPath: try nodePath())
        process.arguments = [script.path, root.path, service.path, String(port)]
        process.standardOutput = output
        process.standardInput = input
        var environment = ProcessInfo.processInfo.environment
        environment.removeValue(forKey: "ELECTRON_RUN_AS_NODE")
        process.environment = environment
        try process.run()
        runtime = process; runtimeInput = input
        DispatchQueue.global().async {
            var line = Data()
            while let byte = try? output.fileHandleForReading.read(upToCount: 1), let first = byte.first, first != 10 { line.append(first) }
            let origin = String(decoding: line, as: UTF8.self)
            DispatchQueue.main.async {
                guard origin.hasPrefix("http://127.0.0.1:"), let url = URL(string: origin) else {
                    return self.fail(LaunchError(errorDescription: "This computer's CAD runtime did not start (port \(port) may be in use)."))
                }
                self.runtimeOrigin = origin
                self.profile.write("runtime-port.json", ["port": url.port ?? 0])
                self.openMainWindow()
            }
        }
    }

    /// The server it was last connected to (else the office server) is used when it answers, unless the person chose
    /// Work locally there last time.
    func openMainWindow() {
        let saved = profile.read("studio-server.json")
        let server = saved["origin"] as? String ?? defaultServer
        let local = runtimeOrigin + "/cad/"
        let webView = makeWindow(configuration: WKWebViewConfiguration())
        guard saved["connected"] as? Bool != false, let status = URL(string: server + "/api/status") else { return load(webView, local) }
        var request = URLRequest(url: status); request.timeoutInterval = 3
        URLSession.shared.dataTask(with: request) { _, response, _ in
            let answers = (response as? HTTPURLResponse)?.statusCode == 200
            DispatchQueue.main.async {
                if answers {
                    self.servers.insert(server)
                    let back = local.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? local
                    self.load(webView, "\(server)/cad/?local=\(back)")
                } else { self.load(webView, local) }
            }
        }.resume()
    }

    func load(_ webView: WKWebView, _ address: String) { if let url = URL(string: address) { webView.load(URLRequest(url: url)) } }

    func makeWindow(configuration: WKWebViewConfiguration) -> WKWebView {
        let chrome = StudioWindowChrome()
        if windows.isEmpty {
            // The windows the page opens get this configuration from WebKit, with these already in it.
            // ponytail: their header drags through the first window's chrome; give each its own if pages open windows.
            configuration.websiteDataStore = profile.dataStore
            chrome.install(in: configuration)
            let bridge = (try? String(contentsOf: resources.appendingPathComponent("desktop/mac/folders.js"), encoding: .utf8)) ?? ""
            let script = bridge.replacingOccurrences(of: "__RUNTIME_ORIGIN__", with: "\"\(runtimeOrigin)\"")
            configuration.userContentController.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "aetherFolders")
        }
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = false
        webView.isInspectable = true
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1440, height: 960),
                              styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Aether CAD"
        chrome.attach(to: window)
        window.contentView = webView
        window.delegate = self
        if windows.isEmpty {
            window.setFrameAutosaveName(profile.name.isEmpty ? "AetherCADMainWindow" : "AetherCADMainWindow-\(profile.name)")
            if !window.setFrameUsingName(window.frameAutosaveName) { window.center() }
        } else { window.cascadeTopLeft(from: windows.last!.frame.origin) }
        window.makeKeyAndOrderFront(nil)
        windows.append(window); chromes.append(chrome)
        NSApp.activate(ignoringOtherApps: true)
        return webView
    }

    func windowWillClose(_ notification: Notification) {
        guard let window = notification.object as? NSWindow, let index = windows.firstIndex(of: window) else { return }
        windows.remove(at: index); chromes.remove(at: index)
    }

    func fail(_ error: Error) {
        let alert = NSAlert()
        alert.alertStyle = .critical
        alert.messageText = "Aether CAD could not start"
        alert.informativeText = error.localizedDescription
        alert.runModal()
        NSApp.terminate(nil)
    }

    func buildMenu() {
        let main = NSMenu(), appItem = NSMenuItem(), appMenu = NSMenu()
        appMenu.addItem(withTitle: "Hide Aether CAD", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit Aether CAD", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu; main.addItem(appItem)
        let editItem = NSMenuItem(), edit = NSMenu(title: "Edit")
        for (title, action, key) in [("Undo", "undo:", "z"), ("Redo", "redo:", "Z"), ("Cut", "cut:", "x"), ("Copy", "copy:", "c"),
                                     ("Paste", "paste:", "v"), ("Select All", "selectAll:", "a")] {
            edit.addItem(withTitle: title, action: Selector(action), keyEquivalent: key)
        }
        editItem.submenu = edit; main.addItem(editItem)
        let windowItem = NSMenuItem(), window = NSMenu(title: "Window")
        window.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        window.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowItem.submenu = window; main.addItem(windowItem)
        NSApp.mainMenu = main; NSApp.windowsMenu = window
    }

    // MARK: Navigation: this app, on this computer or on a Studio server; anything else opens in the browser.

    func allowed(_ url: URL) -> Bool {
        if url.absoluteString == "about:blank" || url.scheme == "blob" || url.scheme == "data" { return true }
        guard let origin = originOf(url) else { return false }
        if origin == runtimeOrigin || servers.contains(origin) { return true }
        let loopback = ["localhost", "127.0.0.1", "::1"].contains(url.host ?? "")
        let path = URLComponents(url: url, resolvingAgainstBaseURL: false)?.path ?? ""
        if (url.scheme == "https" || (url.scheme == "http" && loopback)) && path.hasPrefix("/cad/") { servers.insert(origin); return true }
        return false
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, preferences: WKWebpagePreferences,
                 decisionHandler: @escaping (WKNavigationActionPolicy, WKWebpagePreferences) -> Void) {
        if action.shouldPerformDownload { return decisionHandler(.download, preferences) }
        guard action.targetFrame?.isMainFrame != false, let url = action.request.url else { return decisionHandler(.allow, preferences) }
        if allowed(url) { return decisionHandler(.allow, preferences) }
        if url.scheme == "https" || url.scheme == "mailto" { NSWorkspace.shared.open(url) }
        decisionHandler(.cancel, preferences)
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        decisionHandler(response.canShowMIMEType ? .allow : .download)
    }

    /// Reopens where it was: on a server it is connected; leaving a server for this computer is choosing to work locally.
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        guard webView.window == windows.first, let url = webView.url, let origin = originOf(url) else { return }
        if servers.contains(origin) { profile.write("studio-server.json", ["origin": origin, "connected": true]) }
        else if origin == runtimeOrigin, let shown = shownOrigin, servers.contains(shown) {
            var saved = profile.read("studio-server.json"); saved["connected"] = false; profile.write("studio-server.json", saved)
        }
        shownOrigin = origin
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        // A server that stopped answering: this computer's copy instead.
        if let failing = (error as NSError).userInfo[NSURLErrorFailingURLErrorKey] as? URL, let origin = originOf(failing),
           servers.contains(origin), webView.window == windows.first {
            load(webView, runtimeOrigin + "/cad/")
        }
    }

    // A server whose page cannot be reached leaves the web content process to WebKit; reload if it stops.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let url = action.request.url else { return nil }
        if allowed(url) { return makeWindow(configuration: configuration) }
        if url.scheme == "https" { NSWorkspace.shared.open(url) }
        return nil
    }

    func webViewDidClose(_ webView: WKWebView) { webView.window?.close() }

    // MARK: The page's dialogs, file pickers and downloads

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert(); alert.messageText = message
        alert.beginSheetModal(for: webView.window!) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert(); alert.messageText = message
        alert.addButton(withTitle: "OK"); alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: webView.window!) { completionHandler($0 == .alertFirstButtonReturn) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let alert = NSAlert(); alert.messageText = prompt
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24)); field.stringValue = defaultText ?? ""
        alert.accessoryView = field
        alert.addButton(withTitle: "OK"); alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: webView.window!) { completionHandler($0 == .alertFirstButtonReturn ? field.stringValue : nil) }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.beginSheetModal(for: webView.window!) { completionHandler($0 == .OK ? panel.urls : nil) }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void) {
        let panel = NSSavePanel(); panel.nameFieldStringValue = suggestedFilename
        guard let window = download.webView?.window ?? windows.first else { return completionHandler(nil) }
        panel.beginSheetModal(for: window) { completionHandler($0 == .OK ? panel.url : nil) }
    }

    // MARK: Local folders (folders.js): file work inside the folder the person chose, for this computer's page only.

    struct FolderError: Error { let name: String, message: String }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let origin = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, "\(origin.protocol)://\(origin.host):\(origin.port)" == runtimeOrigin,
              let body = message.body as? [String: Any], let op = body["op"] as? String, let app = body["app"] as? String,
              !app.isEmpty, app.count < 64, let path = body["path"] as? [String] else {
            return replyHandler(nil, "SecurityError|Local folders are only for this computer's copy of the app.")
        }
        if op == "choose" { return chooseFolder(app: app, window: message.webView?.window, reply: replyHandler) }
        do { replyHandler(try folderOperation(op, app: app, path: path, body: body), nil) }
        catch let error as FolderError { replyHandler(nil, "\(error.name)|\(error.message)") }
        catch { replyHandler(nil, "Error|\(error.localizedDescription)") }
    }

    func folders() -> [String: Any] { profile.read("folders.json") }

    func chooseFolder(app: String, window: NSWindow?, reply: @escaping (Any?, String?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true; panel.canChooseFiles = false; panel.canCreateDirectories = true
        panel.prompt = "Use Folder"; panel.message = "Choose the folder that holds your Aether documents."
        panel.directoryURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
        let done: (NSApplication.ModalResponse) -> Void = { response in
            guard response == .OK, let url = panel.url else { return reply(nil, nil) }
            var saved = self.folders(); saved[app] = url.path; self.profile.write("folders.json", saved)
            reply(["name": url.lastPathComponent], nil)
        }
        if let window { panel.beginSheetModal(for: window, completionHandler: done) } else { done(panel.runModal()) }
    }

    func folderOperation(_ op: String, app: String, path: [String], body: [String: Any]) throws -> Any? {
        guard let rootPath = folders()[app] as? String else {
            if op == "root" { return nil }
            throw FolderError(name: "NotAllowedError", message: "Choose your local Documents folder first.")
        }
        let root = URL(fileURLWithPath: rootPath, isDirectory: true).resolvingSymlinksInPath()
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: root.path, isDirectory: &isDirectory), isDirectory.boolValue else {
            if op == "root" { return nil }
            throw FolderError(name: "NotFoundError", message: "The folder \(root.lastPathComponent) is no longer there. Choose it again.")
        }
        if op == "root" { return ["name": root.lastPathComponent] }
        guard path.allSatisfy({ !$0.isEmpty && $0 != "." && $0 != ".." && !$0.contains("/") && !$0.contains("\0") && $0.count <= 255 }), path.count < 64 else {
            throw FolderError(name: "TypeError", message: "Invalid local file path.")
        }
        let target = path.reduce(root) { $0.appendingPathComponent($1) }
        let resolved = target.resolvingSymlinksInPath().path
        guard resolved == root.path || resolved.hasPrefix(root.path + "/") else { throw FolderError(name: "SecurityError", message: "That file is outside your folder.") }
        let files = FileManager.default
        let exists = files.fileExists(atPath: target.path, isDirectory: &isDirectory)
        let missing = FolderError(name: "NotFoundError", message: "\(path.last ?? root.lastPathComponent) was not found.")
        let mismatch = FolderError(name: "TypeMismatchError", message: "\(path.last ?? "") is not a \(op == "dir" ? "folder" : "file").")
        switch op {
        case "list":
            guard exists, isDirectory.boolValue else { throw missing }
            return try files.contentsOfDirectory(atPath: target.path).sorted().map { name -> [String] in
                var directory: ObjCBool = false
                _ = files.fileExists(atPath: target.appendingPathComponent(name).path, isDirectory: &directory)
                return [name, directory.boolValue ? "directory" : "file"]
            }
        case "dir":
            if exists { guard isDirectory.boolValue else { throw mismatch }; return true }
            guard body["create"] as? Bool == true else { throw missing }
            try files.createDirectory(at: target, withIntermediateDirectories: false); return true
        case "file":
            if exists { guard !isDirectory.boolValue else { throw mismatch }; return true }
            guard body["create"] as? Bool == true else { throw missing }
            guard files.createFile(atPath: target.path, contents: Data()) else { throw FolderError(name: "NoModificationAllowedError", message: "Could not create \(path.last!).") }
            return true
        case "read":
            guard exists, !isDirectory.boolValue else { throw missing }
            let data = try Data(contentsOf: target)
            let modified = (try files.attributesOfItem(atPath: target.path)[.modificationDate] as? Date) ?? Date()
            return ["data": data.base64EncodedString(), "modified": Int(modified.timeIntervalSince1970 * 1000)]
        case "write":
            guard exists, !isDirectory.boolValue else { throw missing }
            guard let text = body["data"] as? String, let data = Data(base64Encoded: text) else { throw FolderError(name: "TypeError", message: "Invalid file contents.") }
            try data.write(to: target, options: .atomic); return true
        case "remove":
            guard exists else { throw missing }
            try files.trashItem(at: target, resultingItemURL: nil); return true
        default:
            throw FolderError(name: "NotSupportedError", message: "Unknown folder operation.")
        }
    }
}

@main enum AetherCADMain {
    static let delegate = AetherCADApplication()
    static func main() {
        NSApplication.shared.delegate = delegate
        NSApplication.shared.setActivationPolicy(.regular)
        NSApplication.shared.run()
    }
}
