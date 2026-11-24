import AppKit
import WebKit
// Snapshot of a page in the real WebKit of the Mac (Chrome headless hides WebKit-only bugs).
// swiftc -O tools/wk.swift -o /tmp/wk -target arm64-apple-macos13 && /tmp/wk page.html out.png 4
let a = CommandLine.arguments
let app = NSApplication.shared
let w = WKWebView(frame: NSRect(x: 0, y: 0, width: 1180, height: 860))
let win = NSWindow(contentRect: w.frame, styleMask: [.borderless], backing: .buffered, defer: false)
win.contentView = w
w.loadFileURL(URL(fileURLWithPath: a[1]), allowingReadAccessTo: URL(fileURLWithPath: "/"))
DispatchQueue.main.asyncAfter(deadline: .now() + Double(a[3])!) {
  w.evaluateJavaScript("document.getElementById('res')?.textContent || ''") { r, _ in print(r ?? "") 
    w.takeSnapshot(with: nil) { img, _ in
      if let img, let t = img.tiffRepresentation, let b = NSBitmapImageRep(data: t), let p = b.representation(using: .png, properties: [:]) { try? p.write(to: URL(fileURLWithPath: a[2])) }
      exit(0)
    }
  }
}
app.run()
