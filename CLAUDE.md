# Leggio

Lettore Markdown per Mac: apre i `.md` col doppio clic (app predefinita al posto di MarkText). Solo lettura.

- `Sources/main.swift`: app AppKit. Una finestra per file con WKWebView; i link ad altri .md si aprono nella stessa finestra (⌘[ ⌘] per tornare), ⌘clic in una nuova. Ricarica il file quando cambia (controllo ogni 0,7 s). Il ponte `leggio` risponde alla pagina: preferenze, posizione di lettura, file della cartella, ricerca nei file, copia, zoom, editor.
- Stile scelto da lui il 22/11/2026 tra 6 siti veri: **Linear (1), Raycast (3), Apple Newsroom (6)**, "dove ci sono più immagini e meno cose funziona di più". Nero come Linear o bianco come Apple (segue il Mac), font di sistema SF Pro, titolo enorme, copertina scura grande sotto il titolo, colore solo su un puntino. Bocciati prima: sfondo colorato su tutta la pagina, serif + corsivo, etichette mono maiuscole, vetro.
- `web/src/main.js`: rendering (markdown-it + note, checkbox, avvisi `[!NOTE]`, KaTeX, highlight.js con colori Xcode, Mermaid caricato solo se serve), titolo + sottotitolo dal primo paragrafo, copertina = prima foto del file (se ha forma da foto) altrimenti fumo animato WebGL, sezioni richiudibili, tabelle con numeri allineati.
- `web/src/themes.js`: accento unico scelto dalle parole del testo (elettronica, soldi, musica, codice, sicurezza, allenamento, viaggi, appunti) e shader della copertina.
- `web/src/ui.js`: barra in basso, barra laterale (indice con avanzamento + file della cartella), ⌘K, aspetto chiaro/scuro/come il Mac, concentrazione, lettura ad alta voce, ordinamento e CSV delle tabelle, diagrammi e tabelle a tutto schermo, galleria immagini, anteprima di note e link .md, "ripreso da dove eri".
- `./build.sh` compila in `build/Leggio.app`; `./build.sh --install` la copia in /Applications e la rende predefinita per i .md (`duti`).
- Serve solo Command Line Tools (swiftc), niente Xcode. `esempio.md` mostra tutti gli elementi.
