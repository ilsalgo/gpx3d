// foto.js — legge le foto, i loro dati EXIF (GPS, ora dello scatto) e trova il punto del tracciato
const Foto = (() => {
  const MAX = 6;            // foto al massimo
  const SOGLIA_M = 300;     // oltre questa distanza dal tracciato niente segnaposto
  const R = 6371000;

  function caricaImg(url) {
    return new Promise((ok, ko) => {
      const im = new Image();
      im.onload = () => ok(im);
      im.onerror = () => ko(new Error("formato non supportato dal browser"));
      im.src = url;
    });
  }

  // ora dello scatto in secondi UTC (con il fuso dell'EXIF se c'è, altrimenti quello del browser)
  function oraScatto(d) {
    const t = d.DateTimeOriginal || d.CreateDate;
    if (!(t instanceof Date) || isNaN(t)) return null;
    const off = d.OffsetTimeOriginal || d.OffsetTime;
    const m = typeof off === "string" && off.match(/^([+-])(\d\d):?(\d\d)$/);
    if (m) {
      const minuti = (m[1] === "-" ? -1 : 1) * (+m[2] * 60 + +m[3]);
      return (Date.UTC(t.getFullYear(), t.getMonth(), t.getDate(), t.getHours(), t.getMinutes(), t.getSeconds()) / 1000) - minuti * 60;
    }
    return t.getTime() / 1000;
  }

  async function leggi(file) {
    const url = URL.createObjectURL(file);
    const img = await caricaImg(url);
    let lat = null, lon = null, quando = null;
    try {
      const d = await exifr.parse(file, { tiff: true, exif: true, gps: true });
      if (d) {
        if (Number.isFinite(d.latitude) && Number.isFinite(d.longitude)) { lat = d.latitude; lon = d.longitude; }
        quando = oraScatto(d);
      }
    } catch (e) { /* nessun EXIF: va bene lo stesso */ }
    return { nome: file.name, url, img, lat, lon, quando };
  }

  // restituisce { idx, modo: "gps" | "ora", dist } oppure { idx: null, motivo }
  function posiziona(f, dati) {
    const r = dati.r, [la0, lo0] = dati.centro, cos0 = Math.cos(la0 * Math.PI / 180);
    if (f.lat !== null) {
      const x = (f.lon - lo0) * Math.PI / 180 * R * cos0, y = (f.lat - la0) * Math.PI / 180 * R;
      let best = 0, bd = Infinity;
      for (let i = 0; i < r.N; i++) {
        const d = (r.x[i] - x) ** 2 + (r.y[i] - y) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      const dist = Math.sqrt(bd);
      if (dist <= SOGLIA_M) return { idx: best, modo: "gps", dist };
      return { idx: null, motivo: `scattata a ${dist >= 1000 ? (dist / 1000).toFixed(1).replace(".", ",") + " km" : Math.round(dist) + " m"} dal percorso` };
    }
    if (f.quando !== null && r.t0 !== null) {
      const s = f.quando - r.t0, fine = r.t[r.N - 1];
      if (s < -300 || s > fine + 300) return { idx: null, motivo: "scattata fuori dall'orario del giro" };
      let i = 0;
      while (i < r.N - 1 && r.t[i + 1] <= s) i++;
      return { idx: i, modo: "ora" };
    }
    return { idx: null, motivo: f.quando === null ? "senza posizione né ora di scatto" : "senza posizione (e il GPX non ha i tempi)" };
  }

  return { MAX, leggi, posiziona };
})();
