# gpx3d
Trasforma una traccia GPX in una vista 3D interattiva, con resoconto e animazione.

## Sito web (cartella `docs/`)
Pubblicato con GitHub Pages: carichi un file GPX e lo vedi in 3D sul terreno vero.
Tutto avviene nel browser: il file non viene inviato a nessun server.

- titolo personalizzabile (di partenza quello del GPX)
- temi **ciano** e **terra**, colore per quota, pendenza o frequenza cardiaca, rilievo regolabile
- terreno vero dalle tile Terrarium di AWS Open Data (se non disponibili: "tenda" colorata)
- metriche a scelta con caselle di spunta (distanza, dislivelli, quote, pendenza massima, tempo, velocità, FC, data, salite)
- fino a 6 foto e delle note, in una fascia sotto la vista 3D; le foto con posizione GPS (o, in mancanza, con l'ora dello scatto) compaiono numerate sul tracciato e sul profilo
- esportazioni: **JPG della vista**, **JPG del resoconto** (formato 4:5), **GIF animata**
- il logo (`docs/logo.png`) viene impresso su vista, resoconto e GIF: per cambiarlo basta sostituire il file

Per provarlo in locale:
```
cd docs && python3 -m http.server 8000      # poi apri http://localhost:8000
```

Struttura: `docs/js/gpx.js` (lettura ed elaborazione), `terreno.js`, `scena.js` (three.js),
`disegno.js` (profilo e disegni su canvas), `foto.js` (EXIF e posizione delle foto), `esporta.js`, `app.js`, `temi.js`.
Librerie incluse in `docs/vendor/`: three.js 0.147, gif.js 0.2.0 ed exifr 7.1.3 (licenza MIT). Carattere: Space Mono, incluso in `docs/fonts/` (SIL Open Font License).

## Script Python (cartella `python/`)
Versione da riga di comando, utile per generare pagine in serie.

Dipendenze: `pip install plotly numpy` (per `--terreno` anche `pip install requests pillow`)

```
python3 python/gpx3d.py                       # modalità interattiva (anche: -i)
python3 python/gpx3d.py giro.gpx
python3 python/gpx3d.py giro.gpx --colore pendenza --rilievo 4
python3 python/gpx3d.py giro.gpx --tema terra          # stile caldo (default: ciano)
python3 python/gpx3d.py giro.gpx --terreno            # terreno vero (tile Terrarium AWS)
python3 python/gpx3d.py giro.gpx -o giro.html --no-apri
```
Colori e font sono nel dizionario `TEMI` all'inizio dello script.
