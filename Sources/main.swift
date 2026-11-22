import AppKit
import UniformTypeIdentifiers
import WebKit

let markdownExtensions: Set<String> = ["md", "markdown", "mdown", "mkd", "mkdn"]
let paper = NSColor(name: nil) { $0.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
    ? NSColor(srgbRed: 0x16 / 255, green: 0x16 / 255, blue: 0x15 / 255, alpha: 1)
    : NSColor(srgbRed: 0xfb / 255, green: 0xfa / 255, blue: 0xf8 / 255, alpha: 1) }

/// One window per Markdown file. The page lives in a WKWebView; the file is re-read when it changes on disk.
final class Reader: NSWindowController, NSWindowDelegate, WKNavigationDelegate {
    static var open: [Reader] = []
    let url: URL
    let web: WKWebView
    private var modified: Date?
    private var poll: Timer?

    init(url: URL) {
        self.url = url
        web = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
        let win = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 980, height: 1040),
                           styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                           backing: .buffered, defer: false)
        win.titlebarAppearsTransparent = true
        win.title = url.lastPathComponent
        win.representedURL = url
        win.backgroundColor = paper
        win.minSize = NSSize(width: 420, height: 360)
        win.isReleasedWhenClosed = false
        super.init(window: win)
        win.delegate = self

        web.setValue(false, forKey: "drawsBackground") // no white flash in dark mode
        web.navigationDelegate = self
        web.pageZoom = UserDefaults.standard.object(forKey: "zoom") as? CGFloat ?? 1
        win.contentView = web

        if let last = Reader.open.last?.window {
            win.setFrame(last.frame, display: false)
            win.setFrameTopLeftPoint(win.cascadeTopLeft(from: NSPoint(x: last.frame.minX, y: last.frame.maxY)))
        } else if !win.setFrameUsingName("Leggio") {
            win.center()
        }

        let page = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "web")!
        // Read access to the whole disk: images and links next to the .md must load.
        web.loadFileURL(page, allowingReadAccessTo: URL(fileURLWithPath: "/"))
        NSDocumentController.shared.noteNewRecentDocumentURL(url)
    }
    required init?(coder: NSCoder) { fatalError() }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        render()
        poll = Timer.scheduledTimer(withTimeInterval: 0.7, repeats: true) { [weak self] _ in self?.reloadIfChanged() }
    }

    private func modDate() -> Date? {
        try? FileManager.default.attributesOfItem(atPath: url.path)[.modificationDate] as? Date
    }

    private func reloadIfChanged() {
        // Editors save atomically, so the file can be missing for a moment: just wait for the next tick.
        guard let m = modDate(), m != modified else { return }
        render()
    }

    private func render() {
        modified = modDate()
        guard let data = try? Data(contentsOf: url) else { return }
        let text = String(data: data, encoding: .utf8) ?? String(decoding: data, as: UTF8.self)
        let f = DateFormatter()
        f.locale = Locale(identifier: "it_IT")
        f.dateFormat = "d MMM yyyy, HH:mm"
        let args: [String: Any] = [
            "text": text,
            "base": url.deletingLastPathComponent().absoluteString,
            "name": url.lastPathComponent,
            "modified": modified.map { "modificato " + f.string(from: $0) } ?? "",
        ]
        web.callAsyncJavaScript("leggio.render(a)", arguments: ["a": args], in: nil, in: .page) { _ in }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard action.navigationType == .linkActivated, let target = action.request.url else {
            return decisionHandler(.allow)
        }
        decisionHandler(.cancel)
        if target.isFileURL, markdownExtensions.contains(target.pathExtension.lowercased()) {
            AppDelegate.show(target)
        } else {
            NSWorkspace.shared.open(target)
        }
    }

    func windowWillClose(_ notification: Notification) {
        poll?.invalidate()
        window?.saveFrame(usingName: "Leggio")
        Reader.open.removeAll { $0 === self }
    }

    private func js(_ code: String) { web.callAsyncJavaScript(code, arguments: [:], in: nil, in: .page) { _ in } }
    @objc func findInPage(_ s: Any?) { js("leggio.find()") }
    @objc func findNextInPage(_ s: Any?) { js("leggio.findNext(false)") }
    @objc func findPreviousInPage(_ s: Any?) { js("leggio.findNext(true)") }
    @objc func textBigger(_ s: Any?) { setZoom(web.pageZoom + 0.1) }
    @objc func textSmaller(_ s: Any?) { setZoom(web.pageZoom - 0.1) }
    @objc func textActualSize(_ s: Any?) { setZoom(1) }
    private func setZoom(_ z: CGFloat) {
        web.pageZoom = min(2.5, max(0.6, z))
        UserDefaults.standard.set(web.pageZoom, forKey: "zoom")
    }
    @objc func revealInFinder(_ s: Any?) { NSWorkspace.shared.activateFileViewerSelecting([url]) }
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
        func sub(_ title: String, _ items: [NSMenuItem]) {
            let m = NSMenu(title: title)
            items.forEach(m.addItem)
            let host = NSMenuItem(); host.submenu = m; main.addItem(host)
        }
        func item(_ t: String, _ a: Selector?, _ k: String = "", _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let i = NSMenuItem(title: t, action: a, keyEquivalent: k); i.keyEquivalentModifierMask = mods; return i
        }
        sub("Leggio", [
            item("Informazioni su Leggio", #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
            .separator(),
            item("Nascondi Leggio", #selector(NSApplication.hide(_:)), "h"),
            item("Nascondi altre", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            .separator(),
            item("Esci da Leggio", #selector(NSApplication.terminate(_:)), "q"),
        ])
        sub("File", [
            item("Apri…", #selector(openDocument(_:)), "o"),
            item("Mostra nel Finder", #selector(Reader.revealInFinder(_:)), "r", [.command, .shift]),
            .separator(),
            item("Chiudi", #selector(NSWindow.performClose(_:)), "w"),
            .separator(),
            item("Stampa / PDF…", #selector(Reader.printPage(_:)), "p"),
        ])
        sub("Modifica", [
            item("Copia", #selector(NSText.copy(_:)), "c"),
            item("Seleziona tutto", #selector(NSText.selectAll(_:)), "a"),
            .separator(),
            item("Cerca…", #selector(Reader.findInPage(_:)), "f"),
            item("Trova successivo", #selector(Reader.findNextInPage(_:)), "g"),
            item("Trova precedente", #selector(Reader.findPreviousInPage(_:)), "g", [.command, .shift]),
        ])
        sub("Vista", [
            item("Ingrandisci testo", #selector(Reader.textBigger(_:)), "+"),
            item("Riduci testo", #selector(Reader.textSmaller(_:)), "-"),
            item("Dimensione reale", #selector(Reader.textActualSize(_:)), "0"),
            .separator(),
            item("Schermo intero", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ])
        let windowMenu = NSMenu(title: "Finestra")
        windowMenu.addItem(item("Riduci nel Dock", #selector(NSWindow.performMiniaturize(_:)), "m"))
        let host = NSMenuItem(); host.submenu = windowMenu; main.addItem(host)
        NSApp.windowsMenu = windowMenu
        return main
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
