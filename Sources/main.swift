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
    private var pageReady = false
    private var pending: (fresh: Bool, anchor: String?, find: String?) = (true, nil, nil)

    init(url: URL) {
        self.url = url
        let config = WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback = []   // the read-aloud voice starts after a network call, not inside the click
        config.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: "leggio")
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
        f.locale = Locale(identifier: "it_IT")
        f.dateFormat = "d MMM yyyy, HH:mm"
        let saved = (defaults.dictionary(forKey: "scroll") ?? [:])[url.path] as? Double ?? 0
        var args: [String: Any] = [
            "text": text, "base": url.deletingLastPathComponent().absoluteString,
            "path": url.absoluteString, "name": url.lastPathComponent,
            "modified": modified.map { "modificato " + f.string(from: $0) } ?? "",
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
        case "ttsReady": reply(GoogleTTS.ready, nil)
        case "tts":
            let text = b["text"] as? String ?? "", lang = b["lang"] as? String ?? "it-IT"
            Task {
                let r = try? await GoogleTTS.speak(text, lang: lang)
                DispatchQueue.main.async { reply(r, nil) }
            }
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

    private func makeMenu() -> NSMenu {
        let main = NSMenu()
        func sub(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
            let m = NSMenu(title: title)
            items.forEach(m.addItem)
            let host = NSMenuItem(); host.submenu = m; main.addItem(host)
            return m
        }
        func item(_ t: String, _ a: Selector?, _ k: String = "", _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let i = NSMenuItem(title: t, action: a, keyEquivalent: k); i.keyEquivalentModifierMask = mods; return i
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
            item("Apri nell'editor", #selector(Reader.openInEditor(_:)), "e"),
            item("Mostra nel Finder", #selector(Reader.revealInFinder(_:)), "r", [.command, .shift]),
            .separator(),
            item("Chiudi", #selector(NSWindow.performClose(_:)), "w"),
            .separator(),
            item("Stampa / PDF…", #selector(Reader.printPage(_:)), "p"),
        ])
        _ = sub("Modifica", [
            item("Copia", #selector(NSText.copy(_:)), "c"),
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
            page("Leggi ad alta voce", "speak", "l", [.command, .shift]),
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

// Read aloud with Google Chirp 3 HD, the voice Atlas uses. The service-account key sits in
// ~/Library/Application Support/Leggio/google-tts.json; without it the read-aloud button is hidden.
enum GoogleTTS {
    static let file = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/Leggio/google-tts.json")
    static var ready: Bool { FileManager.default.fileExists(atPath: file.path) }
    static let voice = "Chirp3-HD-Enceladus", rate = 1.0
    private static var token: (String, Date)?
    struct Failure: Error {}

    private static func b64url(_ d: Data) -> String {
        d.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
    private static func post(_ url: String, _ body: Data, _ type: String, bearer: String? = nil) async throws -> [String: Any] {
        var req = URLRequest(url: URL(string: url)!)
        req.httpMethod = "POST"; req.httpBody = body
        req.setValue(type, forHTTPHeaderField: "Content-Type")
        if let bearer { req.setValue("Bearer \(bearer)", forHTTPHeaderField: "Authorization") }
        let (d, _) = try await URLSession.shared.data(for: req)
        guard let j = try JSONSerialization.jsonObject(with: d) as? [String: Any] else { throw Failure() }
        return j
    }
    // OAuth token from the service account: a JWT signed with its RSA key, swapped at Google for an access token (cached ~50 min).
    private static func accessToken() async throws -> String {
        if let t = token, t.1 > Date() { return t.0 }
        guard let j = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any],
              let pem = j["private_key"] as? String, let email = j["client_email"] as? String,
              let der = Data(base64Encoded: pem.split(separator: "\n").filter { !$0.hasPrefix("-----") }.joined()), der.count > 26, der[22] == 0x04
        else { throw Failure() }
        // PKCS#8 wraps the PKCS#1 key the Security framework wants behind a fixed 26-byte header for 2048-bit RSA keys.
        guard let key = SecKeyCreateWithData(der.dropFirst(26) as CFData, [kSecAttrKeyType: kSecAttrKeyTypeRSA, kSecAttrKeyClass: kSecAttrKeyClassPrivate] as CFDictionary, nil) else { throw Failure() }
        let now = Int(Date().timeIntervalSince1970)
        let head = b64url(try JSONSerialization.data(withJSONObject: ["alg": "RS256", "typ": "JWT"]))
        let claim = b64url(try JSONSerialization.data(withJSONObject: ["iss": email, "scope": "https://www.googleapis.com/auth/cloud-platform", "aud": "https://oauth2.googleapis.com/token", "iat": now, "exp": now + 3600]))
        guard let sig = SecKeyCreateSignature(key, .rsaSignatureMessagePKCS1v15SHA256, Data("\(head).\(claim)".utf8) as CFData, nil) as Data? else { throw Failure() }
        let r = try await post("https://oauth2.googleapis.com/token", Data("grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=\(head).\(claim).\(b64url(sig))".utf8), "application/x-www-form-urlencoded")
        guard let t = r["access_token"] as? String else { throw Failure() }
        token = (t, Date().addingTimeInterval(3000))
        return t
    }
    // One block of text -> MP3 as base64.
    static func speak(_ text: String, lang: String) async throws -> String {
        let body = try JSONSerialization.data(withJSONObject: [
            "input": ["text": text],
            "voice": ["languageCode": lang, "name": "\(lang)-\(voice)"],
            "audioConfig": ["audioEncoding": "MP3", "speakingRate": rate],
        ])
        let r = try await post("https://texttospeech.googleapis.com/v1/text:synthesize", body, "application/json", bearer: try await accessToken())
        guard let a = r["audioContent"] as? String else { throw Failure() }
        return a
    }
}
