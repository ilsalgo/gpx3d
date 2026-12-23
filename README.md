# gpx3d
Trasforma una traccia GPX in una vista 3D interattiva, con resoconto, animazione e video con le proprie clip.

## Sito web (cartella `docs/`)
Pubblicato con GitHub Pages: carichi un file GPX e lo vedi in 3D sul terreno vero.
Tutto avviene nel browser: il file non viene inviato a nessun server.

- titolo personalizzabile (di partenza quello del GPX)
- colori dinamici in stile Material You, chiaro o scuro; tracciato colorato per quota, pendenza o frequenza cardiaca, rilievo regolabile
- terreno vero dalle tile Terrarium di AWS Open Data (se non disponibili: "tenda" colorata)
- metriche a scelta con caselle di spunta (distanza, dislivelli, quote, pendenza massima, tempo, velocità, FC, data, salite)
- fino a 6 foto e delle note, in una fascia sotto la vista 3D; le foto con posizione GPS (o, in mancanza, con l'ora dello scatto) compaiono numerate sul tracciato e sul profilo
- due modalità: **Resoconto** (immagini e GIF) e **Video**
- esportazioni del resoconto: **JPG della vista**, **JPG del resoconto** (formato 4:5), **GIF animata**
- il logo (`docs/logo.png`) viene impresso su vista, resoconto e GIF: per cambiarlo basta sostituire il file

### Colori
Grafica in stile Material You: da un colore di partenza (campione o foto) nasce tutta la tavolozza, usata da pagina, tracciato,
esportazioni e animazioni con i colori del tema. Aspetto chiaro, scuro o automatico; la scelta resta salvata nel browser.
Gli script Python mantengono i loro due temi fissi.

### Modalità Video
Unisce le clip girate durante il giro; tra una e l'altra un'animazione mostra lo spostamento sulla mappa 3D.
- formato **9:16** o **16:9**, 1080p a 30 fps, MP4 (H.264 dove il browser lo consente) con l'audio delle clip
- le clip vengono collocate dall'orario (nome del file o metadati): servono i file originali e un GPX con gli orari
- correzione dell'orologio della camera, orario a mano per la singola clip, parte da usare di ogni clip
- mappa satellitare (Esri World Imagery) o con i colori del tema; tracciato nascosto vicino a partenza e arrivo
- serve un browser con WebCodecs: Chrome o Edge aggiornati. Il video finale resta in memoria fino al download, quindi meglio clip brevi

I video non vengono inviati a nessun server; ai servizi di mappe arrivano solo le richieste delle tessere della zona.
Per usi commerciali verificare le condizioni di Esri.

Per provarlo in locale:
```
cd docs && python3 -m http.server 8000      # poi apri http://localhost:8000
```

Struttura: `docs/js/gpx.js` (lettura ed elaborazione), `terreno.js`, `scena.js` (three.js),
`disegno.js` (profilo e disegni su canvas), `foto.js` (EXIF e posizione delle foto), `esporta.js`,
`mappa.js` (animazione della mappa per i video), `video.js` (clip e creazione del video), `app.js`, `temi.js`.
Librerie incluse in `docs/vendor/`: three.js 0.147, gif.js 0.2.0 ed exifr 7.1.3 (licenza MIT);
mediabunny 1.66.8 e il suo codificatore AAC (MPL-2.0, con FFmpeg LGPL 2.1), material-color-utilities 0.4.0 e icone Material Symbols (Apache 2.0): licenze in `docs/vendor/licenze/`.
Carattere: Google Sans Flex (OFL 1.1); gli script Python usano Space Mono (OFL 1.1).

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

## Transizioni video su mappa 3D (`python/transizioni.py`)
Date le clip girate durante un'uscita e il suo GPX, colloca ogni clip sulla traccia in base all'orario e crea,
tra una clip e la successiva, una breve animazione in cui la mappa 3D percorre il tratto fatto nel frattempo.

```
sudo apt install ffmpeg
python3 -m venv venv && . venv/bin/activate
pip install numpy pillow requests playwright && playwright install --with-deps chromium

python3 python/transizioni.py giro.gpx clip/ --controlla     # 1. verifica dove cade ogni clip
python3 python/transizioni.py giro.gpx clip/ --anteprima     # 2. prova veloce
python3 python/transizioni.py giro.gpx clip/ --monta         # 3. versione finale, con video già unito
```
- servono le clip **originali**: tagli, slow motion e timelapse cambiano il rapporto tra video e orario
- `--scarto -4` corregge l'orologio della camera (qui avanti di 4 s); `--orario a.mp4=2026-12-20T10:31:05` imposta una singola clip
- `--formato verticale|orizzontale|quadrato|4:5`, `--durata 2.8`, `--fps 30`, `--rilievo 1.3`
- `--mappa satellite|tema`, `--tema ciano|terra`, `--senza-testo`, `--pulite` (senza dissolvenza dai video)
- `--privacy 200` non disegna la traccia nel raggio indicato da partenza e arrivo (l'immagine satellitare resta visibile)

Le mappe scaricate restano in `~/.cache/gpx3d`. Immagini satellitari: Esri World Imagery, con attribuzione impressa nel video;
per usi commerciali verificare le condizioni di Esri.
