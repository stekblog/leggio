import AppKit
import UniformTypeIdentifiers
import WebKit

let markdownExtensions: Set<String> = ["md", "markdown", "mdown", "mkd", "mkdn"]
let defaults = UserDefaults.standard

/// Preferences shared by every window (theme, font, sidebar…), stored as one dictionary.
var prefs: [String: Any] {
    get { defaults.dictionary(forKey: "prefs") ?? [:] }
    set { defaults.set(newValue, forKey: "prefs") }
}

func isMarkdown(_ u: URL) -> Bool { markdownExtensions.contains(u.pathExtension.lowercased()) }

/// Interface language: English unless the reader picked Italian (prefs "lang"). Texts are written in Italian and looked up here.
var italian: Bool { prefs["lang"] as? String == "it" }
func L(_ it: String) -> String { italian ? it : english[it] ?? it }
let english: [String: String] = [
    "Informazioni su Leggio": "About Leggio", "Nascondi Leggio": "Hide Leggio", "Nascondi altre": "Hide Others", "Esci da Leggio": "Quit Leggio",
    "Apri…": "Open…", "Scrivi": "Write", "Apri in un altro editor": "Open in Another Editor", "Mostra nel Finder": "Show in Finder",
    "Chiudi": "Close", "Stampa / PDF…": "Print / PDF…",
    "Modifica": "Edit", "Annulla": "Undo", "Ripeti": "Redo", "Taglia": "Cut", "Copia": "Copy", "Incolla": "Paste", "Seleziona tutto": "Select All",
    "Cerca nella pagina…": "Find in Page…", "Trova successivo": "Find Next", "Trova precedente": "Find Previous", "Cerca ovunque…": "Search Everywhere…",
    "Vista": "View", "Barra laterale": "Sidebar", "Concentrazione": "Focus", "Chat con l'IA": "Chat with AI",
    "Scegli tema…": "Choose Theme…", "Tema successivo": "Next Theme", "Scegli font…": "Choose Font…", "Font successivo": "Next Font",
    "Righe larghe o comode": "Wide or Comfortable Lines", "Sfondo animato": "Moving Backdrop",
    "Ingrandisci testo": "Bigger Text", "Riduci testo": "Smaller Text", "Dimensione reale": "Actual Size",
    "Chiudi tutte le sezioni": "Collapse All Sections", "Apri tutte le sezioni": "Expand All Sections", "Schermo intero": "Enter Full Screen",
    "Vai": "Go", "Indietro": "Back", "Avanti": "Forward", "Torna all'inizio": "Back to Top", "Finestra": "Window", "Riduci nel Dock": "Minimize",
    "modificato": "modified",
    "Manca la chiave API di Claude: aprila nelle impostazioni della chat.": "Claude's API key is missing: add it in the chat settings.",
    "Indirizzo del modello non valido.": "The model address is not valid.", "Errore": "Error", "Errore dal servizio": "Error from the service",
    "Claude ha rifiutato di rispondere a questa richiesta.": "Claude declined to answer this request.",
    "Non riesco a raggiungere il modello:": "Can't reach the model:",
]
/// Runs before any page script, so the page is built in the right language from the first frame.
func langScript() -> WKUserScript {
    WKUserScript(source: "window.leggioLang = \"\(italian ? "it" : "en")\"", injectionTime: .atDocumentStart, forMainFrameOnly: true)
}

/// Same background as the page (black like Linear, white like Apple), so nothing flashes while it loads.
let pageBackground = NSColor(name: nil) { $0.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
    ? NSColor(srgbRed: 8 / 255, green: 9 / 255, blue: 10 / 255, alpha: 1) : .white }

/// The theme decides: "light" for Foglio bianco, dark for the others.
func applyMode(_ w: NSWindow?) {
    switch prefs["mode"] as? String {
    case "light": w?.appearance = NSAppearance(named: .aqua)
    default: w?.appearance = NSAppearance(named: .darkAqua) // the default theme (Grafite) is dark
    }
}

/// Receives calls from the page. Holds the reader weakly: WebKit keeps message handlers alive.
final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
    weak var reader: Reader?
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard let body = m.body as? [String: Any], let cmd = body["cmd"] as? String, let r = reader else { return replyHandler(nil, nil) }
        r.handle(cmd, body, replyHandler)
    }
}

/// One window, one Markdown file at a time; links to other .md files open in the same window with back/forward.
final class Reader: NSWindowController, NSWindowDelegate, WKNavigationDelegate {
    static var open: [Reader] = []
    private(set) var url: URL
    let web: WKWebView
    private let bridge = Bridge()
    private var back: [URL] = [], forward: [URL] = []
    private var modified: Date?
    private var poll: Timer?
    private var chats: [String: Task<Void, Never>] = [:]
    fileprivate var pageReady = false
    private var pending: (fresh: Bool, anchor: String?, find: String?) = (true, nil, nil)

    init(url: URL) {
        self.url = url
        let config = WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: "leggio")
        config.userContentController.addUserScript(langScript())
        web = WKWebView(frame: .zero, configuration: config)
        let win = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1180, height: 1000),
                           styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                           backing: .buffered, defer: false)
        win.titlebarAppearsTransparent = true
        win.titleVisibility = .hidden // the page shows the title itself
        win.backgroundColor = pageBackground
        win.minSize = NSSize(width: 480, height: 400)
        win.isReleasedWhenClosed = false
        super.init(window: win)
        bridge.reader = self
        win.delegate = self
        applyMode(win)

        web.setValue(false, forKey: "drawsBackground")
        web.navigationDelegate = self
        web.pageZoom = defaults.object(forKey: "zoom") as? CGFloat ?? 1
        win.contentView = web

        if let last = Reader.open.last?.window {
            win.setFrame(last.frame, display: false)
            win.setFrameTopLeftPoint(win.cascadeTopLeft(from: NSPoint(x: last.frame.minX, y: last.frame.maxY)))
        } else if !win.setFrameUsingName("Leggio") {
            win.center()
        }
        updateWindow()

        let page = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "web")!
        // Read access to the whole disk: images and links next to the .md must load.
        web.loadFileURL(page, allowingReadAccessTo: URL(fileURLWithPath: "/"))
    }
    required init?(coder: NSCoder) { fatalError() }

    private func updateWindow() {
        window?.title = url.lastPathComponent
        window?.representedURL = url
        NSDocumentController.shared.noteNewRecentDocumentURL(url)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        pageReady = true
        render()
        poll?.invalidate()   // a reload (language change) finishes loading again
        poll = Timer.scheduledTimer(withTimeInterval: 0.7, repeats: true) { [weak self] _ in self?.reloadIfChanged() }
    }

    private func modDate(_ u: URL) -> Date? {
        try? FileManager.default.attributesOfItem(atPath: u.path)[.modificationDate] as? Date
    }

    private func reloadIfChanged() {
        // Editors save atomically, so the file can be missing for a moment: just wait for the next tick.
        guard let m = modDate(url), m != modified else { return }
        render()
    }

    private func render() {
        guard pageReady else { return }
        modified = modDate(url)
        guard let data = try? Data(contentsOf: url) else { return }
        let text = String(data: data, encoding: .utf8) ?? String(decoding: data, as: UTF8.self)
        let f = DateFormatter()
        f.locale = Locale(identifier: italian ? "it_IT" : "en_US")
        f.dateFormat = "d MMM yyyy, HH:mm"
        let saved = (defaults.dictionary(forKey: "scroll") ?? [:])[url.path] as? Double ?? 0
        var args: [String: Any] = [
            "text": text, "base": url.deletingLastPathComponent().absoluteString,
            "path": url.absoluteString, "name": url.lastPathComponent,
            "modified": modified.map { L("modificato") + " " + f.string(from: $0) } ?? "",
            "fresh": pending.fresh, "prefs": prefs, "savedY": saved,
            "canBack": !back.isEmpty, "canForward": !forward.isEmpty,
        ]
        if let a = pending.anchor { args["anchor"] = a }
        if let q = pending.find { args["find"] = q }
        pending = (false, nil, nil)
        web.callAsyncJavaScript("leggio.render(a)", arguments: ["a": args], in: nil, in: .page) { _ in }
    }

    /// Shows another file in this window.
    func go(_ target: URL, anchor: String? = nil, find: String? = nil, history: Bool = true) {
        let file = URL(fileURLWithPath: target.path)
        if file.standardizedFileURL == url.standardizedFileURL {
            if let q = find { js("leggioFind(\(jsString(q)))") }
            else if let a = anchor { js("document.getElementById(\(jsString(a)))?.scrollIntoView({behavior:'smooth'})") }
            return
        }
        if history { back.append(url); forward.removeAll() }
        url = file
        pending = (true, anchor, find)
        updateWindow()
        render()
    }

    private func jsString(_ s: String) -> String {
        let d = try! JSONSerialization.data(withJSONObject: [s])
        return String(String(data: d, encoding: .utf8)!.dropFirst().dropLast())
    }
    private func js(_ code: String) { web.callAsyncJavaScript(code, arguments: [:], in: nil, in: .page) { _ in } }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard action.navigationType == .linkActivated, let target = action.request.url else { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        if target.isFileURL, isMarkdown(target) {
            if action.modifierFlags.contains(.command) { AppDelegate.show(target) }
            else { go(target, anchor: target.fragment) }
        } else {
            NSWorkspace.shared.open(target)
        }
    }

    // MARK: calls from the page
    func handle(_ cmd: String, _ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        switch cmd {
        case "setPref":
            if let k = b["key"] as? String { var p = prefs; p[k] = b["value"]; prefs = p }
            reply(nil, nil)
        case "scroll":
            var s = defaults.dictionary(forKey: "scroll") ?? [:]
            s[url.path] = b["y"]
            defaults.set(s, forKey: "scroll"); reply(nil, nil)
        case "mode":
            var p = prefs; p["mode"] = b["mode"]; prefs = p
            Reader.open.forEach { applyMode($0.window) }
            reply(nil, nil)
        case "lang":
            // New language: every window reloads with the new script (didFinish renders the file again), the menu is rebuilt.
            var p = prefs; p["lang"] = b["lang"] as? String == "it" ? "it" : "en"; prefs = p
            reply(nil, nil)
            NSApp.mainMenu = (NSApp.delegate as? AppDelegate)?.makeMenu()
            for r in Reader.open {
                let c = r.web.configuration.userContentController
                c.removeAllUserScripts(); c.addUserScript(langScript())
                r.pageReady = false; r.web.reload()
            }
        case "folder":
            reply(folderFiles(), nil)
        case "read":
            if let p = b["path"] as? String, let u = URL(string: p), u.isFileURL,
               let d = try? Data(contentsOf: u) { reply(String(decoding: d.prefix(200_000), as: UTF8.self), nil) }
            else { reply(nil, nil) }
        case "search":
            let q = b["q"] as? String ?? ""
            let dir = url.deletingLastPathComponent()
            DispatchQueue.global(qos: .userInitiated).async {
                let res = Reader.search(q, in: dir)
                DispatchQueue.main.async { reply(res, nil) }
            }
        case "open":
            if let p = b["path"] as? String, let u = URL(string: p) { go(u, find: b["find"] as? String) }
            reply(nil, nil)
        case "back": goBack(nil); reply(nil, nil)
        case "forward": goForward(nil); reply(nil, nil)
        case "edit": openInEditor(nil); reply(nil, nil)
        case "reveal": revealInFinder(nil); reply(nil, nil)
        case "finder":
            // A path written in the document, relative to the document's folder.
            let raw = (b["path"] as? String ?? "").replacingOccurrences(of: "~", with: NSHomeDirectory(), options: .anchored)
            let f = raw.hasPrefix("/") ? URL(fileURLWithPath: raw) : url.deletingLastPathComponent().appendingPathComponent(raw)
            let ok = FileManager.default.fileExists(atPath: f.path)
            if ok { NSWorkspace.shared.activateFileViewerSelecting([f]) }
            reply(ok, nil)
        case "write":
            // Small edits made in the page. Refused if the file changed on disk since the page last read it, so nothing written elsewhere is lost.
            guard let text = b["text"] as? String, let base = b["base"] as? String else { return reply(false, nil) }
            let now = (try? Data(contentsOf: url)).map { String(decoding: $0, as: UTF8.self) }
            guard now == base else { return reply(false, nil) }
            do { try text.write(to: url, atomically: true, encoding: .utf8); reply(true, nil) } catch { reply(false, nil) }
        case "keySet":
            Keys.set(b["account"] as? String ?? "", b["key"] as? String ?? ""); reply(true, nil)
        case "keyHas":
            reply(Keys.get(b["account"] as? String ?? "") != nil, nil)
        case "chat":
            let id = b["id"] as? String ?? ""
            chats[id] = Task { [weak self] in
                await Chat.run(b) { event in DispatchQueue.main.async { self?.js("leggioChat.on(\(Chat.json(event)))") } }
                DispatchQueue.main.async { self?.chats[id] = nil }
            }
            reply(true, nil)
        case "chatModels":
            Task { let m = await Chat.models(b); DispatchQueue.main.async { reply(m, nil) } }
        case "chatStop":
            chats[b["id"] as? String ?? ""]?.cancel(); reply(nil, nil)
        case "print": printPage(nil); reply(nil, nil)
        case "copy":
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(b["text"] as? String ?? "", forType: .string)
            reply(nil, nil)
        case "zoom":
            let step = b["step"] as? Double ?? 0
            if step != 0 { setZoom(web.pageZoom + step * 0.1) }
            reply(Double(web.pageZoom), nil)
        default: reply(nil, nil)
        }
    }

    private func folderFiles() -> [[String: Any]] {
        let dir = url.deletingLastPathComponent()
        let items = (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.contentModificationDateKey], options: [.skipsHiddenFiles])) ?? []
        return items.filter(isMarkdown).sorted { $0.lastPathComponent.localizedStandardCompare($1.lastPathComponent) == .orderedAscending }.map {
            let m = (try? $0.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? Date()
            return ["name": $0.lastPathComponent, "path": $0.absoluteString, "modified": m.timeIntervalSince1970 * 1000,
                    "current": $0.standardizedFileURL == url.standardizedFileURL]
        }
    }

    /// Lines containing `q` in the Markdown files of a folder and its subfolders (bounded, so a huge folder stays fast).
    static func search(_ q: String, in dir: URL) -> [[String: Any]] {
        guard q.count >= 3 else { return [] }
        var out: [[String: Any]] = [], seen = 0
        let skip: Set<String> = ["node_modules", ".git", "build", "dist", "Library"]
        let en = FileManager.default.enumerator(at: dir, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles, .skipsPackageDescendants])
        while let u = en?.nextObject() as? URL {
            if skip.contains(u.lastPathComponent) || en!.level > 3 { en?.skipDescendants(); continue }
            guard isMarkdown(u) else { continue }
            seen += 1
            if seen > 400 || out.count >= 50 { break }
            guard let text = try? String(contentsOf: u, encoding: .utf8) else { continue }
            var perFile = 0
            for (i, line) in text.components(separatedBy: .newlines).enumerated()
            where line.range(of: q, options: [.caseInsensitive, .diacriticInsensitive]) != nil {
                let clean = line.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: #"^[#>*\-\d.\s|]+"#, with: "", options: .regularExpression)
                out.append(["name": u.lastPathComponent, "path": u.absoluteString, "line": i + 1, "text": String(clean.prefix(140))])
                perFile += 1
                if perFile == 3 { break }
            }
        }
        return out
    }

    func windowWillClose(_ notification: Notification) {
        poll?.invalidate()
        window?.saveFrame(usingName: "Leggio")
        web.configuration.userContentController.removeScriptMessageHandler(forName: "leggio", contentWorld: .page)
        Reader.open.removeAll { $0 === self }
    }

    // MARK: menu actions (they reach the key window through the responder chain)
    @objc func pageCommand(_ s: NSMenuItem) { if let c = s.representedObject as? String { js("leggio.cmd(\(jsString(c)))") } }
    @objc func findInPage(_ s: Any?) { js("leggio.cmd('find')") }
    @objc func findNextInPage(_ s: Any?) { js("leggio.findNext(false)") }
    @objc func findPreviousInPage(_ s: Any?) { js("leggio.findNext(true)") }
    @objc func textBigger(_ s: Any?) { setZoom(web.pageZoom + 0.1) }
    @objc func textSmaller(_ s: Any?) { setZoom(web.pageZoom - 0.1) }
    @objc func textActualSize(_ s: Any?) { setZoom(1) }
    private func setZoom(_ z: CGFloat) {
        let v = (min(2.5, max(0.6, z)) * 10).rounded() / 10
        Reader.open.forEach { $0.web.pageZoom = v }
        defaults.set(v, forKey: "zoom")
    }
    @objc func goBack(_ s: Any?) {
        guard let prev = back.popLast() else { return }
        forward.append(url); go(prev, history: false)
    }
    @objc func goForward(_ s: Any?) {
        guard let next = forward.popLast() else { return }
        back.append(url); go(next, history: false)
    }
    @objc func revealInFinder(_ s: Any?) { NSWorkspace.shared.activateFileViewerSelecting([url]) }
    @objc func openInEditor(_ s: Any?) {
        let editors = ["com.microsoft.VSCode", "com.todesktop.230313mzl4w4u92", "dev.zed.Zed", "com.apple.TextEdit"]
        let app = editors.lazy.compactMap { NSWorkspace.shared.urlForApplication(withBundleIdentifier: $0) }.first
        if let app { NSWorkspace.shared.open([url], withApplicationAt: app, configuration: NSWorkspace.OpenConfiguration()) }
    }
    @objc func printPage(_ s: Any?) {
        guard let win = window else { return }
        let op = web.printOperation(with: NSPrintInfo.shared)
        op.view?.frame = web.bounds
        op.runModal(for: win, delegate: nil, didRun: nil, contextInfo: nil)
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    static func show(_ url: URL) {
        if let existing = Reader.open.first(where: { $0.url.standardizedFileURL == url.standardizedFileURL }) {
            existing.window?.makeKeyAndOrderFront(nil)
            return
        }
        let r = Reader(url: url)
        Reader.open.append(r)
        r.showWindow(nil)
    }

    func application(_ application: NSApplication, open urls: [URL]) { urls.forEach(AppDelegate.show) }

    func applicationDidFinishLaunching(_ n: Notification) {
        NSApp.mainMenu = makeMenu()
        // Launched by double-clicking a file: open(urls:) already ran. Launched on its own: ask for a file.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { if Reader.open.isEmpty { self.openDocument(nil) } }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    @objc func openDocument(_ sender: Any?) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = true
        panel.allowedContentTypes = markdownExtensions.compactMap { UTType(filenameExtension: $0) }
        NSApp.activate(ignoringOtherApps: true)
        if panel.runModal() == .OK { panel.urls.forEach(AppDelegate.show) }
        else if Reader.open.isEmpty { NSApp.terminate(nil) }
    }

    func makeMenu() -> NSMenu {
        let main = NSMenu()
        func sub(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
            let m = NSMenu(title: L(title))
            items.forEach(m.addItem)
            let host = NSMenuItem(); host.submenu = m; main.addItem(host)
            return m
        }
        func item(_ t: String, _ a: Selector?, _ k: String = "", _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let i = NSMenuItem(title: L(t), action: a, keyEquivalent: k); i.keyEquivalentModifierMask = mods; return i
        }
        func page(_ t: String, _ c: String, _ k: String = "", _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let i = item(t, #selector(Reader.pageCommand(_:)), k, mods); i.representedObject = c; return i
        }
        _ = sub("Leggio", [
            item("Informazioni su Leggio", #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
            .separator(),
            item("Nascondi Leggio", #selector(NSApplication.hide(_:)), "h"),
            item("Nascondi altre", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            .separator(),
            item("Esci da Leggio", #selector(NSApplication.terminate(_:)), "q"),
        ])
        _ = sub("File", [
            item("Apri…", #selector(openDocument(_:)), "o"),
            page("Scrivi", "edit", "e"),
            item("Apri in un altro editor", #selector(Reader.openInEditor(_:))),
            item("Mostra nel Finder", #selector(Reader.revealInFinder(_:)), "r", [.command, .shift]),
            .separator(),
            item("Chiudi", #selector(NSWindow.performClose(_:)), "w"),
            .separator(),
            item("Stampa / PDF…", #selector(Reader.printPage(_:)), "p"),
        ])
        _ = sub("Modifica", [
            item("Annulla", Selector(("undo:")), "z"),
            item("Ripeti", Selector(("redo:")), "z", [.command, .shift]),
            .separator(),
            item("Taglia", #selector(NSText.cut(_:)), "x"),
            item("Copia", #selector(NSText.copy(_:)), "c"),
            item("Incolla", #selector(NSText.paste(_:)), "v"),
            item("Seleziona tutto", #selector(NSText.selectAll(_:)), "a"),
            .separator(),
            item("Cerca nella pagina…", #selector(Reader.findInPage(_:)), "f"),
            item("Trova successivo", #selector(Reader.findNextInPage(_:)), "g"),
            item("Trova precedente", #selector(Reader.findPreviousInPage(_:)), "g", [.command, .shift]),
            .separator(),
            page("Cerca ovunque…", "palette", "k"),
        ])
        _ = sub("Vista", [
            page("Barra laterale", "sidebar", "b"),
            page("Concentrazione", "focus", "f", [.command, .shift]),
            page("Chat con l'IA", "chat", "j"),
            .separator(),
            page("Scegli tema…", "theme"),
            page("Tema successivo", "nextTheme", "t"),
            page("Scegli font…", "font"),
            page("Font successivo", "nextFont", "t", [.command, .shift]),
            page("Righe larghe o comode", "wide"),
            page("Sfondo animato", "motion"),
            .separator(),
            item("Ingrandisci testo", #selector(Reader.textBigger(_:)), "+"),
            item("Riduci testo", #selector(Reader.textSmaller(_:)), "-"),
            item("Dimensione reale", #selector(Reader.textActualSize(_:)), "0"),
            .separator(),
            page("Chiudi tutte le sezioni", "foldAll"),
            page("Apri tutte le sezioni", "unfoldAll"),
            .separator(),
            item("Schermo intero", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ])
        _ = sub("Vai", [
            item("Indietro", #selector(Reader.goBack(_:)), "["),
            item("Avanti", #selector(Reader.goForward(_:)), "]"),
            page("Torna all'inizio", "top", String(Character(UnicodeScalar(NSUpArrowFunctionKey)!))),
        ])
        let w = sub("Finestra", [item("Riduci nel Dock", #selector(NSWindow.performMiniaturize(_:)), "m")])
        NSApp.windowsMenu = w
        return main
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()


// API keys for the chat live in the login Keychain, never in the page or in the prefs.
enum Keys {
    private static func query(_ account: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "it.stek.leggio.chat", kSecAttrAccount as String: account]
    }
    static func set(_ account: String, _ value: String) {
        SecItemDelete(query(account) as CFDictionary)
        guard !value.isEmpty else { return }
        var q = query(account); q[kSecValueData as String] = Data(value.utf8)
        SecItemAdd(q as CFDictionary, nil)
    }
    static func get(_ account: String) -> String? {
        var q = query(account); q[kSecReturnData as String] = true; q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(decoding: d, as: UTF8.self)
    }
}

// Chat with an AI about the open document, streamed back to the page as {id, type: text|done|error, text}.
// provider "anthropic": Claude Messages API with the key from the Keychain.
// provider "openai": any OpenAI-compatible endpoint (Ollama, LM Studio, OpenAI...); the key is optional.
enum Chat {
    static func json(_ o: Any) -> String { (try? JSONSerialization.data(withJSONObject: o)).map { String(decoding: $0, as: UTF8.self) } ?? "{}" }

    // The models the provider offers, for the menu: Claude's Models API, or /models of the OpenAI-compatible endpoint.
    static func models(_ b: [String: Any]) async -> [String] {
        var req: URLRequest
        if b["provider"] as? String == "openai" {
            let base = (b["url"] as? String ?? "").trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
            guard let u = URL(string: (base.isEmpty ? "http://localhost:11434/v1" : base) + "/models") else { return [] }
            req = URLRequest(url: u)
            if let key = Keys.get("openai"), !key.isEmpty { req.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization") }
        } else {
            guard let key = Keys.get("anthropic") else { return [] }
            req = URLRequest(url: URL(string: "https://api.anthropic.com/v1/models?limit=100")!)
            req.setValue(key, forHTTPHeaderField: "x-api-key"); req.setValue("2026-10-21", forHTTPHeaderField: "anthropic-version")
        }
        req.timeoutInterval = 8
        guard let (d, _) = try? await URLSession.shared.data(for: req),
              let j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any], let list = j["data"] as? [[String: Any]] else { return [] }
        return list.compactMap { $0["id"] as? String }
    }

    static func run(_ b: [String: Any], emit: @escaping ([String: String]) -> Void) async {
        let id = b["id"] as? String ?? "", provider = b["provider"] as? String ?? "anthropic"
        let model = b["model"] as? String ?? "", system = b["system"] as? String ?? ""
        let messages = b["messages"] as? [[String: Any]] ?? []
        let say = { (type: String, text: String) in emit(["id": id, "type": type, "text": text]) }
        var req: URLRequest
        if provider == "anthropic" {
            guard let key = Keys.get("anthropic") else { return say("error", L("Manca la chiave API di Claude: aprila nelle impostazioni della chat.")) }
            req = URLRequest(url: URL(string: "https://api.anthropic.com/v1/messages")!)
            req.setValue(key, forHTTPHeaderField: "x-api-key")
            req.setValue("2026-10-21", forHTTPHeaderField: "anthropic-version")
            var body: [String: Any] = ["model": model, "max_tokens": 64000, "stream": true, "system": system, "messages": messages,
                                       "cache_control": ["type": "ephemeral"]]   // the document sits in the system prompt: cached between questions
            // On a safety decline the API re-runs the turn on another model by itself (models that support it).
            if ["claude-opus-5", "claude-fable-5", "claude-sonnet-5-5"].contains(where: { model.hasPrefix($0) }) {
                req.setValue("server-side-fallback-2026-07-01", forHTTPHeaderField: "anthropic-beta"); body["fallbacks"] = "default"
            }
            req.httpBody = try? JSONSerialization.data(withJSONObject: body)
        } else {
            let base = (b["url"] as? String ?? "http://localhost:11434/v1").trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
            guard let u = URL(string: base + "/chat/completions") else { return say("error", L("Indirizzo del modello non valido.")) }
            req = URLRequest(url: u)
            if let key = Keys.get("openai"), !key.isEmpty { req.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization") }
            req.httpBody = try? JSONSerialization.data(withJSONObject: ["model": model, "stream": true, "messages": [["role": "system", "content": system]] + messages])
        }
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = 300   // local models can think a long time before the first word
        do {
            let (bytes, resp) = try await URLSession.shared.bytes(for: req)
            if let h = resp as? HTTPURLResponse, h.statusCode != 200 {
                var raw = ""; for try await l in bytes.lines { raw += l; if raw.count > 2000 { break } }
                let msg = ((try? JSONSerialization.jsonObject(with: Data(raw.utf8))) as? [String: Any]).flatMap { ($0["error"] as? [String: Any])?["message"] as? String ?? $0["error"] as? String }
                return say("error", L("Errore") + " \(h.statusCode): \(msg ?? String(raw.prefix(300)))")
            }
            for try await line in bytes.lines {
                guard line.hasPrefix("data:") else { continue }
                let data = line.dropFirst(5).trimmingCharacters(in: .whitespaces)
                if data == "[DONE]" { break }
                guard let e = (try? JSONSerialization.jsonObject(with: Data(data.utf8))) as? [String: Any] else { continue }
                if provider == "anthropic" {
                    switch e["type"] as? String {
                    case "content_block_delta":
                        if let d = e["delta"] as? [String: Any], d["type"] as? String == "text_delta", let t = d["text"] as? String { say("text", t) }
                    case "message_delta":
                        if (e["delta"] as? [String: Any])?["stop_reason"] as? String == "refusal" { say("error", L("Claude ha rifiutato di rispondere a questa richiesta.")) }
                    case "error":
                        say("error", ((e["error"] as? [String: Any])?["message"] as? String) ?? L("Errore dal servizio"))
                    default: break
                    }
                } else if let c = (e["choices"] as? [[String: Any]])?.first, let d = c["delta"] as? [String: Any], let t = d["content"] as? String {
                    say("text", t)
                }
            }
            say("done", "")
        } catch is CancellationError {
            say("done", "")
        } catch {
            say(Task.isCancelled ? "done" : "error", Task.isCancelled ? "" : L("Non riesco a raggiungere il modello:") + " " + error.localizedDescription)
        }
    }
}
