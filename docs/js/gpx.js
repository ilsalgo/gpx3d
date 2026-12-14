// gpx.js — lettura del GPX ed elaborazione della traccia (tutto nel browser)
const GPX = (() => {
  const R = 6371000, PASSO = 25;

  function leggi(testo, nomeFile) {
    const doc = new DOMParser().parseFromString(testo, "application/xml");
    if (doc.querySelector("parsererror")) throw new Error("il file non è un GPX valido");
    const pts = [...doc.getElementsByTagNameNS("*", "trkpt")];
    if (pts.length < 2) throw new Error("nel file non ci sono punti di traccia (<trkpt>)");
    const figlio = (el, nome) => { const c = el.getElementsByTagNameNS("*", nome)[0]; return c ? c.textContent : null; };
    const lat = [], lon = [], ele = [], t = [], hr = [];
    for (const p of pts) {
      lat.push(+p.getAttribute("lat")); lon.push(+p.getAttribute("lon"));
      const e = figlio(p, "ele"), tm = figlio(p, "time"), h = figlio(p, "hr");
      ele.push(e === null ? NaN : +e);
      t.push(tm === null ? NaN : Date.parse(tm) / 1000);
      hr.push(h === null ? NaN : +h);
    }
    const trk = doc.getElementsByTagNameNS("*", "trk")[0];
    const nomeEl = trk && [...trk.children].find(c => c.localName === "name");
    const nome = (nomeEl && nomeEl.textContent.trim()) || nomeFile.replace(/\.gpx$/i, "");
    return { nome, lat, lon, ele, t, hr, inizio: t.find(Number.isFinite) };
  }

  const media = a => { const v = a.filter(Number.isFinite); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : NaN; };
  function smussa(a, k) {
    const n = a.length, out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = i - k; j <= i + k; j++) s += a[Math.min(n - 1, Math.max(0, j))];
      out[i] = s / (2 * k + 1);
    }
    return out;
  }
  function interp(xs, xp, fp) {              // come numpy.interp (xp crescente)
    const out = new Float64Array(xs.length); let j = 0;
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i];
      while (j < xp.length - 2 && xp[j + 1] < x) j++;
      const d = xp[j + 1] - xp[j], f = d > 0 ? (x - xp[j]) / d : 0;
      out[i] = fp[j] + (fp[j + 1] - fp[j]) * Math.min(1, Math.max(0, f));
    }
    return out;
  }

  function elabora(g) {
    const n = g.lat.length;
    const mEle = media(g.ele), mHr = media(g.hr);
    const ele = g.ele.map(v => Number.isFinite(v) ? v : (Number.isFinite(mEle) ? mEle : 0));
    const la0 = media(g.lat), lo0 = media(g.lon), cos0 = Math.cos(la0 * Math.PI / 180);
    const x = g.lon.map(v => (v - lo0) * Math.PI / 180 * R * cos0);
    const y = g.lat.map(v => (v - la0) * Math.PI / 180 * R);
    const d = new Float64Array(n);
    for (let i = 1; i < n; i++) d[i] = d[i - 1] + Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
    const es = smussa(ele, 15);
    let dplus = 0, dmeno = 0;
    for (let i = 1; i < n; i++) { const v = es[i] - es[i - 1]; v > 0 ? dplus += v : dmeno -= v; }
    const tf = g.t.filter(Number.isFinite), haTempo = tf.length > 1;
    const durata = haTempo ? Math.max(...tf) - Math.min(...tf) : null;
    const haFc = Number.isFinite(mHr);

    // ricampionamento ogni 25 m
    const tot = d[n - 1], grid = [];
    for (let s = 0; s < tot; s += PASSO) grid.push(s);
    grid.push(tot);
    const t0 = haTempo ? Math.min(...tf) : 0;
    const r = {
      d: grid.map(v => v / 1000),
      x: interp(grid, d, x), y: interp(grid, d, y), z: interp(grid, d, es),
      hr: interp(grid, d, g.hr.map(v => Number.isFinite(v) ? v : (haFc ? mHr : 0))),
      t: interp(grid, d, g.t.map(v => Number.isFinite(v) ? v - t0 : 0)),
    };
    const N = grid.length, sl = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1);
      const dd = grid[b] - grid[a];
      sl[i] = dd > 0 ? (r.z[b] - r.z[a]) / dd * 100 : 0;
    }
    r.slope = smussa(sl, 2);
    r.t0 = haTempo ? t0 : null;              // ora assoluta della partenza (secondi), per le foto
    r.N = N;
    let emin = Infinity, emax = -Infinity;
    for (const v of ele) { if (v < emin) emin = v; if (v > emax) emax = v; }
    const stats = {
      km: tot / 1000, dplus, dmeno, emin, emax, durata,
      fcMedia: haFc ? mHr : null, fcMax: haFc ? Math.max(...g.hr.filter(Number.isFinite)) : null,
    };
    return { r, stats, centro: [la0, lo0], salite: salite(r.d, r.z) };
  }

  function salite(d, z, minimo = 150, toll = 40) {
    const out = []; let lo = 0, hi = 0;
    for (let i = 1; i < z.length; i++) {
      if (z[i] > z[hi]) hi = i;
      if (z[hi] - z[i] > toll || i === z.length - 1) {
        if (z[hi] - z[lo] >= minimo) out.push({ da: d[lo], a: d[hi], dplus: z[hi] - z[lo], top: z[hi], pend: (z[hi] - z[lo]) / ((d[hi] - d[lo]) * 10) });
        lo = hi = i;
      }
      if (z[i] < z[lo] && hi === lo) lo = hi = i;
    }
    return out;
  }

  return { leggi, elabora };
})();
