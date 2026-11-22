# Leggio

Lettore Markdown per Mac: apre i `.md` col doppio clic (app predefinita al posto di MarkText). Solo lettura.

- `Sources/main.swift`: app AppKit. Una finestra per file con WKWebView; i link ad altri .md si aprono nella stessa finestra (⌘[ ⌘] per tornare), ⌘clic in una nuova. Ricarica il file quando cambia (controllo ogni 0,7 s). Il ponte `leggio` risponde alla pagina: preferenze, posizione di lettura, file della cartella, ricerca nei file, copia, zoom, editor.
- `web/src/main.js`: rendering (markdown-it + note, checkbox, avvisi `[!NOTE]`, KaTeX, highlight.js, Mermaid caricato solo se serve), sezioni numerate e richiudibili, tabelle con numeri allineati.
- `web/src/themes.js`: 10 temi; "Automatico" sceglie il colore dalle parole del testo (elettronica, soldi, musica, codice, sicurezza, allenamento, viaggi, appunti). Sfondo liquido WebGL in testa alla pagina. 4 coppie di font incluse nell'app.
- `web/src/ui.js`: barra in basso, barra laterale (indice con avanzamento + file della cartella), ⌘K, temi e font dal vivo, concentrazione, lettura ad alta voce, ordinamento e CSV delle tabelle, diagrammi e tabelle a tutto schermo, galleria immagini, anteprima di note e link .md, "ripreso da dove eri".
- `./build.sh` compila in `build/Leggio.app`; `./build.sh --install` la copia in /Applications e la rende predefinita per i .md (`duti`).
- Serve solo Command Line Tools (swiftc), niente Xcode. `esempio.md` mostra tutti gli elementi.
