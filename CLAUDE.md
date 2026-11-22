# Leggio

Lettore Markdown per Mac: apre i `.md` col doppio clic (app predefinita al posto di MarkText). Solo lettura.

- `Sources/main.swift`: app AppKit, una finestra per file, WKWebView, ricarica il file quando cambia su disco (controllo ogni 0,7 s).
- `web/src/`: il rendering (markdown-it + note, checkbox, avvisi `[!NOTE]`, formule KaTeX, codice highlight.js, Mermaid caricato solo se serve) e lo stile.
- Font: Fraunces (titoli), Literata (testo), JetBrains Mono (codice), inclusi nell'app. Chiaro/scuro segue il Mac.
- `./build.sh` compila in `build/Leggio.app`; `./build.sh --install` la copia in /Applications e la rende predefinita per i .md (`duti`).
- Serve solo Command Line Tools (swiftc), niente Xcode. `esempio.md` mostra tutti gli elementi.
