// mappa.js — animazione della mappa 3D tra due punti della traccia (per i video)
// Stessa regia dello script python/transizioni.py.
const Mappa = (() => {
  const R = 6371000, FOV = 45, VICINO = 480, G = 24, MAX_TILE = 420, ZOOM_QUOTE = 14, ZOOM_SAT = 17, ZOOM_TEMA = 15;
  const URL_QUOTE = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
  const URL_SAT = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
  const rad = g => g * Math.PI / 180, { min, max, abs, hypot, floor, round, cos, sin, tan } = Math;

  // ---------- traccia originale (con le soste), in metri locali
  function traccia(g) {
    const idx = g.t.map((_, i) => i).filter(i => Number.isFinite(g.t[i])).sort((a, b) => g.t[a] - g.t[b]);
    const p = idx.filter((i, k) => !k || g.t[i] > g.t[idx[k - 1]]);
    if (p.length < 2) return null;
    const media = a => a.reduce((s, v) => s + v, 0) / a.length;
    const T = { t: p.map(i => g.t[i]), lat: p.map(i => g.lat[i]), lon: p.map(i => g.lon[i]) };
    T.la0 = media(T.lat); T.lo0 = media(T.lon); T.c0 = cos(rad(T.la0));
    T.x = T.lon.map(v => rad(v - T.lo0) * R * T.c0); T.y = T.lat.map(v => rad(v - T.la0) * R);
    T.d = [0];
    for (let i = 1; i < p.length; i++) T.d.push(T.d[i - 1] + hypot(T.x[i] - T.x[i - 1], T.y[i] - T.y[i - 1]));
    T.tot = T.d[p.length - 1];
    // quota smussata ogni 10 m, per dislivelli realistici
    const con = p.map((i, k) => [T.d[k], g.ele[i]]).filter(v => Number.isFinite(v[1]));
    const n = max(2, Math.ceil(T.tot / 10) + 1);
    const cd = con.map(v => v[0]), cq = con.map(v => v[1]);
    let q = Array.from({ length: n }, (_, i) => con.length ? interp(i * 10, cd, cq) : 0);
    q = q.map((_, i) => { let s = 0; for (let j = i - 6; j <= i + 6; j++) s += q[min(n - 1, max(0, j))]; return s / 13; });
    T.su = [0]; T.giu = [0];
    for (let i = 1; i < n; i++) { const v = q[i] - q[i - 1]; T.su.push(T.su[i - 1] + max(0, v)); T.giu.push(T.giu[i - 1] + max(0, -v)); }
    return T;
  }
  function interp(x, xp, fp) {
    let a = 0, b = xp.length - 1;
    if (x <= xp[0]) return fp[0];
    if (x >= xp[b]) return fp[b];
    while (b - a > 1) { const m = (a + b) >> 1; xp[m] <= x ? a = m : b = m; }
    const d = xp[b] - xp[a];
    return d > 0 ? fp[a] + (fp[b] - fp[a]) * (x - xp[a]) / d : fp[a];
  }
  const aTempo = (T, t) => interp(t, T.t, T.d);
  const punto = (T, d) => [interp(d, T.d, T.x), interp(d, T.d, T.y)];
  const gradi = (T, x, y) => [T.la0 + y / R * 180 / Math.PI, T.lo0 + x / (R * T.c0) * 180 / Math.PI];
  const metri = (T, la, lo) => [rad(lo - T.lo0) * R * T.c0, rad(la - T.la0) * R];
  // punti da mostrare: esclusi quelli vicini a partenza e arrivo
  function visibili(T, raggio) {
    const n = T.x.length - 1;
    return T.x.map((x, i) => !raggio || (hypot(x - T.x[0], T.y[i] - T.y[0]) > raggio && hypot(x - T.x[n], T.y[i] - T.y[n]) > raggio) ? 1 : 0);
  }
  function limita(T, vis, d) {
    if (interp(d, T.d, vis) >= 1) return d;
    let m = null;
    T.d.forEach((v, i) => { if (vis[i] && (m === null || abs(v - d) < abs(m - d))) m = v; });
    return m;
  }

  // ---------- tessere
  const mercX = (lo, z) => (lo + 180) / 360 * 2 ** z;
  const mercY = (la, z) => (1 - Math.asinh(tan(rad(la))) / Math.PI) / 2 * 2 ** z;
  const invLat = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
  const invLon = (x, z) => x / 2 ** z * 360 - 180;

  // immagine della tessera su canvas; se il dettaglio manca ingrandisce quella superiore
  async function tessera(url, memoria, z, x, y, liscia) {
    const k = `${z}/${x}/${y}`;
    if (!memoria.has(k)) memoria.set(k, (async () => {
      const c = document.createElement("canvas"); c.width = c.height = 256;
      const ctx = c.getContext("2d", { willReadFrequently: !liscia });
      let errore;
      for (let prova = 0; prova < 3; prova++) {
        let r;
        try { r = await fetch(url(z, x, y), { mode: "cors" }); }
        catch (e) { errore = e; await new Promise(ok => setTimeout(ok, 700 * (prova + 1))); continue; }
        if (r.status === 404 || r.status === 403) { errore = null; break; }
        if (!r.ok) { errore = new Error("HTTP " + r.status); await new Promise(ok => setTimeout(ok, 700 * (prova + 1))); continue; }
        const im = await createImageBitmap(await r.blob(), liscia ? {} : { colorSpaceConversion: "none", premultiplyAlpha: "none" });
        ctx.drawImage(im, 0, 0, 256, 256); im.close();
        return c;
      }
      if (errore || z <= 5) throw new Error("mappa non raggiungibile, controlla la connessione");
      const q = await tessera(url, memoria, z - 1, x >> 1, y >> 1, liscia);
      ctx.imageSmoothingEnabled = liscia;
      ctx.drawImage(q, (x & 1) * 128, (y & 1) * 128, 128, 128, 0, 0, 256, 256);
      return c;
    })());
    try { return await memoria.get(k); } catch (e) { memoria.delete(k); throw e; }
  }
  async function aGruppi(lista, fn, n = 10) {
    let i = 0;
    await Promise.all(Array.from({ length: n }, async () => { while (i < lista.length) await fn(lista[i++]); }));
  }

  // quote: `quota` è sincrona e annota le tessere mancanti; `conQuote` le scarica e ripete il calcolo
  const memQ = new Map(), quote = new Map(); let mancano = new Set();
  function valore(z, X, Y) {
    const x = floor(X / 256), y = floor(Y / 256), k = `${z}/${x}/${y}`, a = quote.get(k);
    if (!a) { mancano.add(k); return 0; }
    return a[(Y - y * 256) * 256 + X - x * 256];
  }
  function quota(la, lo, z) {
    z = min(z, ZOOM_QUOTE);
    const px = mercX(lo, z) * 256 - .5, py = mercY(la, z) * 256 - .5, j = floor(px), i = floor(py), a = px - j, b = py - i;
    return max(0, valore(z, j, i) * (1 - a) * (1 - b) + valore(z, j + 1, i) * a * (1 - b) + valore(z, j, i + 1) * (1 - a) * b + valore(z, j + 1, i + 1) * a * b);
  }
  async function conQuote(fn, controlla) {
    for (;;) {
      mancano = new Set();
      const r = fn();
      if (!mancano.size) return r;
      await aGruppi([...mancano], async k => {
        controlla();
        const [z, x, y] = k.split("/").map(Number), c = await tessera(URL_QUOTE, memQ, z, x, y, false);
        const p = c.getContext("2d").getImageData(0, 0, 256, 256).data, a = new Float32Array(65536);
        for (let i = 0; i < 65536; i++) a[i] = p[i * 4] * 256 + p[i * 4 + 1] + p[i * 4 + 2] / 256 - 32768;
        quote.set(k, a);
        memQ.delete(k);
      });
    }
  }

  // ---------- movimento della camera
  const dolce = x => { x = min(1, max(0, x)); return x * x * x * (x * (6 * x - 15) + 10); };
  function gauss(a, s) {
    const k = floor(3 * s) + 1, w = []; let tot = 0;
    for (let i = -k; i <= k; i++) { const v = Math.exp(-.5 * (i / s) ** 2); w.push(v); tot += v; }
    return a.map((_, i) => { let v = 0; for (let j = -k; j <= k; j++) v += w[j + k] * a[min(a.length - 1, max(0, i + j))]; return v / tot; });
  }
  const estremi = a => { let lo = Infinity, hi = -Infinity; for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; } return [lo, hi]; };

  function regia(T, da, a, n, fps, w, h, ril) {
    const u = Array.from({ length: n }, (_, i) => i / (n - 1));
    const d = u.map(v => da + (a - da) * dolce((v - .1) / .8)), testa = d.map(v => punto(T, v));
    const P = Array.from({ length: 400 }, (_, i) => punto(T, da + (a - da) * i / 399));
    let vx = P[399][0] - P[0][0], vy = P[399][1] - P[0][1];
    const [x0, x1] = estremi(P.map(p => p[0])), [y0, y1] = estremi(P.map(p => p[1]));
    if (hypot(vx, vy) < .35 * max(x1 - x0, y1 - y0, 1)) {       // giro ad anello: guarda lungo l'asse più lungo
      const mx = P.reduce((s, p) => s + p[0], 0) / 400, my = P.reduce((s, p) => s + p[1], 0) / 400;
      let xx = 0, yy = 0, xy = 0;
      for (const p of P) { xx += (p[0] - mx) ** 2; yy += (p[1] - my) ** 2; xy += (p[0] - mx) * (p[1] - my); }
      const an = Math.atan2(2 * xy, xx - yy) / 2; vx = cos(an); vy = sin(an);
    }
    const b0 = Math.atan2(vy, vx) + rad(w > h ? 55 : 12), dx = cos(b0), dy = sin(b0);
    const [l0, l1] = estremi(P.map(p => p[0] * dx + p[1] * dy)), [t0, t1] = estremi(P.map(p => p[1] * dx - p[0] * dy));
    const tv = tan(rad(FOV / 2)), th = tv * w / h;
    const lontano = max((t1 - t0) / 2 / th / .72, (l1 - l0) * .75 / 2 / tv / .62, VICINO * 1.35);
    const onda = u.map(v => dolce(v / .42) * dolce((1 - v) / .42));
    const dist = onda.map(o => VICINO * (lontano / VICINO) ** o);
    const cl = (l0 + l1) / 2, ct = (t0 + t1) / 2, cx = cl * dx - ct * dy, cy = cl * dy + ct * dx;
    const apre = dist.map(v => .85 * (v - VICINO) / (lontano - VICINO)), s = fps * .12;
    const mx = gauss(testa.map((p, i) => p[0] + (cx - p[0]) * apre[i]), s), my = gauss(testa.map((p, i) => p[1] + (cy - p[1]) * apre[i]), s);
    const q = (x, y, z) => quota(...gradi(T, x, y), z) * ril;
    const mz = gauss(mx.map((x, i) => q(x, my[i], 13)), s * 2), b = u.map(v => b0 + rad(16) * (.5 - v));
    let alza = onda.map((o, i) => {                              // se un rilievo copre la vista, la camera si alza
      let e = rad(34 + 14 * o);
      for (; e < rad(80); e += rad(3)) {
        let coperto = false;
        for (let k = 0; k < 26 && !coperto; k++) {
          const f = dist[i] * (.12 + .88 * k / 25);
          coperto = mz[i] + f * sin(e) < q(mx[i] - f * cos(e) * cos(b[i]), my[i] - f * cos(e) * sin(b[i]), 13) + 25;
        }
        if (!coperto) break;
      }
      return e;
    });
    const k = max(1, floor(fps * .25));
    alza = gauss(alza.map((_, i) => max(...alza.slice(max(0, i - k), i + k + 1))), k / 2);
    return { d, lontano,
      mira: mx.map((x, i) => [x, my[i], mz[i]]),
      cam: mx.map((x, i) => [x - dist[i] * cos(alza[i]) * cos(b[i]), my[i] - dist[i] * cos(alza[i]) * sin(b[i]), mz[i] + dist[i] * sin(alza[i])]),
      testa: testa.map(p => [p[0], p[1], q(p[0], p[1], 14) + 4]) };
  }

  // tessere più dettagliate dove la camera passa vicino, più grandi in lontananza
  function scegli(T, reg, w, h, ril, nebbia, zmax) {
    const n = reg.cam.length, V = [];
    const uni = v => { const l = hypot(...v); return v.map(c => c / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    for (let i = 0; i < 28; i++) {
      const k = round(i * (n - 1) / 27), c = reg.cam[k], f = uni(reg.mira[k].map((v, j) => v - c[j]));
      const r = uni([f[1], -f[0], 0]);
      V.push({ c, f, r, u: [r[1] * f[2], -r[0] * f[2], r[0] * f[1] - r[1] * f[0]] });
    }
    const tv = tan(rad(FOV / 2)), th = tv * w / h, foc = h / 2 / tv;
    const peso = (z, x, y) => {
      const la = invLat(y + .5, z), lo = invLon(x + .5, z), [cx, cy] = metri(T, la, lo);
      const lato = 2 * Math.PI * R * cos(rad(la)) / 2 ** z, r = lato * .85, cz = quota(la, lo, min(z, 12)) * ril;
      let vicino = Infinity;
      for (const s of V) {
        const v = [cx - s.c[0], cy - s.c[1], cz - s.c[2]], p = dot(v, s.f), q = max(p, 0), dd = hypot(...v);
        if (p > -r && dd - r < nebbia && abs(dot(v, s.r)) < q * th * 1.1 + r * 1.3 && abs(dot(v, s.u)) < q * tv * 1.1 + r * 1.3) vicino = min(vicino, dd);
      }
      return vicino === Infinity ? 0 : lato / max(vicino - lato * .6, lato * .12, 60) * foc;
    };
    const z0 = max(6, min(13, floor(Math.log2(2 * Math.PI * R * T.c0 / (nebbia / 2)))));
    const lim = j => { const [a, b] = estremi([...reg.cam, ...reg.mira].map(p => p[j])); return [a - nebbia, b + nebbia]; };
    const [x0, x1] = lim(0), [y0, y1] = lim(1), [laN, loO] = gradi(T, x0, y1), [laS, loE] = gradi(T, x1, y0);
    const coda = [], finite = [];
    const metti = (z, x, y) => { const p = peso(z, x, y); if (p) coda.push([p, z, x, y]); };
    for (let x = floor(mercX(loO, z0)); x <= floor(mercX(loE, z0)); x++) for (let y = floor(mercY(laN, z0)); y <= floor(mercY(laS, z0)); y++) metti(z0, x, y);
    while (coda.length && coda.length + finite.length < MAX_TILE) {
      let m = 0; for (let i = 1; i < coda.length; i++) if (coda[i][0] > coda[m][0]) m = i;
      const [p, z, x, y] = coda.splice(m, 1)[0];
      if (p < 640 || z >= zmax) { finite.push([z, x, y]); continue; }
      for (const a of [0, 1]) for (const b of [0, 1]) metti(z + 1, 2 * x + a, 2 * y + b);
    }
    return finite.concat(coda.map(c => c.slice(1)));
  }

  // ---------- geometria: griglia comune con un bordo verso il basso che chiude le fessure
  const comune = (() => {
    const m = G + 1, idx = [], giro = [], uv = [];
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const k = j * m + i; idx.push(k, k + m, k + 1, k + 1, k + m, k + m + 1); }
    for (let i = 0; i < m; i++) giro.push(i);
    for (let j = 1; j < m; j++) giro.push(j * m + G);
    for (let i = G - 1; i >= 0; i--) giro.push(G * m + i);
    for (let j = G - 1; j > 0; j--) giro.push(j * m);
    giro.forEach((g, a) => { const b = (a + 1) % giro.length; idx.push(g, giro[b], m * m + a, giro[b], m * m + b, m * m + a); });
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) uv.push(i / G, 1 - j / G);
    for (const k of giro) uv.push(uv[k * 2], uv[k * 2 + 1]);
    return { idx, giro, uv: new Float32Array(uv) };
  })();
  function geometria(T, [z, x, y], ril, colore) {
    const n = G + 3, H = new Float32Array(n * n), m = G + 1, tot = m * m + comune.giro.length;
    const las = [], los = [];
    for (let i = 0; i < n; i++) { las.push(invLat(y + (i - 1) / G, z)); los.push(invLon(x + (i - 1) / G, z)); }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) H[j * n + i] = quota(las[j], los[i], max(z + 1, 11));
    const lato = metri(T, 0, los[n - 2])[0] - metri(T, 0, los[1])[0], k2 = ril * G / 2 / lato;
    const pos = new Float32Array(tot * 3), nor = new Float32Array(tot * 3), col = colore && new Float32Array(tot * 3);
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const k = (j * m + i) * 3, h = (j + 1) * n + i + 1, [X, Y] = metri(T, las[j + 1], los[i + 1]);
      pos.set([X, H[h] * ril, -Y], k);
      const gx = -(H[h + 1] - H[h - 1]) * k2, gz = -(H[h + n] - H[h - n]) * k2, l = hypot(gx, 1, gz);
      nor.set([gx / l, 1 / l, gz / l], k);
      if (col) col.set(colScala(colore.scala, (H[h] - colore.lo) / max(1, colore.hi - colore.lo)), k);
    }
    comune.giro.forEach((g, a) => {
      const k = (m * m + a) * 3;
      for (let c = 0; c < 3; c++) { pos[k + c] = pos[g * 3 + c]; nor[k + c] = nor[g * 3 + c]; if (col) col[k + c] = col[g * 3 + c]; }
      pos[k + 1] -= lato * .08 + 5;
    });
    return { pos, nor, col };
  }

  // linea di spessore costante in pixel, avvicinata alla camera per non affondare nel terreno
  function nastro(L, w, h, colore, opacita, px, profondita, da) {
    const n = L.d.length, A = { position: [], dir: [], lato: [], dist: [], vis: [] }, idx = [];
    for (let i = 0; i < n; i++) {
      const a = L.p[max(0, i - 1)], b = L.p[min(n - 1, i + 1)];
      for (const l of [-1, 1]) {
        A.position.push(...L.p[i]); A.dir.push(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        A.lato.push(l); A.dist.push(L.d[i]); A.vis.push(L.v[i]);
      }
      if (i < n - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setIndex(idx);
    for (const k in A) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(A[k]), k === "position" || k === "dir" ? 3 : 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: profondita, side: THREE.DoubleSide,
      uniforms: { col: { value: new THREE.Color(colore) }, op: { value: opacita }, px: { value: px * min(w, h) / 1080 },
        ris: { value: new THREE.Vector2(w, h) }, da: { value: da ?? -1e9 }, a: { value: 1e9 } },
      vertexShader: `attribute vec3 dir; attribute float lato, dist, vis; uniform float px; uniform vec2 ris;
        varying float vL, vD, vV;
        void main(){ vL=lato; vD=dist; vV=vis;
          vec3 q = position + (cameraPosition-position)*.03;
          vec4 c = projectionMatrix*viewMatrix*vec4(q,1.);
          vec4 e = projectionMatrix*viewMatrix*vec4(q+normalize(dir+vec3(1e-5))*2.,1.);
          vec2 t = (e.xy/e.w-c.xy/c.w)*ris; t = t/max(length(t),1e-6);
          c.xy += vec2(-t.y,t.x)*lato*px/ris*c.w; gl_Position=c; }`,
      fragmentShader: `uniform vec3 col; uniform float op, da, a; varying float vL, vD, vV;
        void main(){ if(vV<.99||vD<da||vD>a) discard;
          gl_FragColor=vec4(col, op*smoothstep(1.,.72,abs(vL))); }`,
    });
    const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.mobile = da !== undefined;
    return o;
  }

  // ---------- pittore: un solo contesto WebGL per tutto il video
  function crea(w, h) {
    const R3 = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    R3.setPixelRatio(1); R3.setSize(w, h, false);
    const memSat = new Map();

    // o: { T, vis, da, a, durata, fps, tema, satellite, rilievo, logo, fermoA, fermoB, controlla }
    // restituisce { n, disegna(ctx, k), chiudi() }
    async function tratto(o, onProg = () => {}) {
      const { T, da, a, tema, satellite, rilievo: ril, controlla } = o, n = max(8, round(o.durata * o.fps)), sc = min(w, h) / 1080;
      const reg = await conQuote(() => regia(T, da, a, n, o.fps, w, h, ril), controlla);
      const nebbia = max(9000, reg.lontano * 5);
      const tess = await conQuote(() => scegli(T, reg, w, h, ril, nebbia, satellite ? ZOOM_SAT : ZOOM_TEMA), controlla);
      onProg(.1);
      let colore = null;
      if (!satellite) {
        const c = await conQuote(() => estremi(Array.from({ length: 300 }, (_, i) => quota(...gradi(T, ...punto(T, T.tot * i / 299)), 12))), controlla);
        colore = { lo: max(0, c[0] - 200), hi: c[1] + 400, scala: tema.terreno };
      }
      const geo = await conQuote(() => tess.map(k => geometria(T, k, ril, colore)), controlla);
      let fatte = 0;
      const img = new Map();
      if (satellite) await aGruppi(tess, async k => { controlla(); img.set(k, await tessera(URL_SAT, memSat, ...k, true)); onProg(.1 + .9 * ++fatte / tess.length); });

      const scena = new THREE.Scene(), cielo = satellite ? "#b9d3e6" : tema.sfondo;
      scena.background = new THREE.Color(cielo); scena.fog = new THREE.Fog(cielo, nebbia * .4, nebbia);
      const cam = new THREE.PerspectiveCamera(FOV, w / h, 10, nebbia * 1.6);
      scena.add(new THREE.HemisphereLight(0xffffff, satellite ? 0x9a9a9a : 0x203040, satellite ? .72 : .75));
      const sole = new THREE.DirectionalLight(0xffffff, satellite ? .42 : .85); sole.position.set(-1, 1.2, -.6); scena.add(sole);
      tess.forEach((k, i) => {
        const g = new THREE.BufferGeometry(), m = { side: THREE.DoubleSide };
        g.setIndex(comune.idx);
        g.setAttribute("position", new THREE.BufferAttribute(geo[i].pos, 3)); g.setAttribute("normal", new THREE.BufferAttribute(geo[i].nor, 3));
        if (satellite) {
          g.setAttribute("uv", new THREE.BufferAttribute(comune.uv, 2));
          m.map = new THREE.CanvasTexture(img.get(k)); m.map.anisotropy = 8;
        } else { g.setAttribute("color", new THREE.BufferAttribute(geo[i].col, 3)); m.vertexColors = true; }
        scena.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial(m)));
      });
      const d = [], passo = max((a - da) / 6000, 8);
      for (let v = 0; v < T.tot; v += v >= da - 40 && v < a ? passo : 40) d.push(v);
      d.push(da, a, T.tot); d.sort((x, y) => x - y);
      const L = await conQuote(() => ({ d, v: d.map(v => interp(v, T.d, o.vis)),
        p: d.map(v => { const [x, y] = punto(T, v); return [x, quota(...gradi(T, x, y), 14) * ril + 4, -y]; }) }), controlla);
      const nastri = [nastro(L, w, h, 0xffffff, .38, 5, true), nastro(L, w, h, 0x04141b, .55, 17, true, da),
        nastro(L, w, h, tema.accento, .3, 10, false, da), nastro(L, w, h, tema.accento, 1, 10, true, da)];
      nastri.forEach((x, i) => { x.renderOrder = 5 + i; scena.add(x); });

      const { num, logoAlto } = Disegno, sfuma = round(.4 * o.fps), ass = p => [p[0], p[2], -p[1]];
      const salto = (v, arr) => arr[min(arr.length - 1, max(0, round(v / 10)))];
      const attr = (satellite ? "Immagini © Esri, Maxar, Earthstar Geographics · " : "") + "Quote: Mapzen / AWS Terrain Tiles";
      function ferma(ctx, im, alfa, z) { ctx.globalAlpha = alfa; ctx.drawImage(im, (w - w * z) / 2, (h - h * z) / 2, w * z, h * z); ctx.globalAlpha = 1; }

      function disegna(ctx, k) {
        cam.position.set(...ass(reg.cam[k])); cam.lookAt(...ass(reg.mira[k]));
        const dk = reg.d[k];
        for (const x of nastri) if (x.mobile) x.material.uniforms.a.value = dk;
        R3.render(scena, cam);
        ctx.save(); ctx.globalAlpha = 1; ctx.drawImage(R3.domElement, 0, 0);
        const p = new THREE.Vector3(...ass(reg.testa[k])).project(cam);
        if (p.z < 1) {
          const x = (p.x + 1) / 2 * w, y = (1 - p.y) / 2 * h;
          ctx.fillStyle = tema.accento;
          ctx.beginPath(); ctx.arc(x, y, 30 * sc, 0, 7); ctx.globalAlpha = .3; ctx.fill(); ctx.globalAlpha = 1;
          ctx.beginPath(); ctx.arc(x, y, 15 * sc, 0, 7); ctx.fill(); ctx.lineWidth = 5 * sc; ctx.strokeStyle = "#fff"; ctx.stroke();
        }
        // numeri e logo lontani dai bordi, dove i social mettono i loro pulsanti
        const x = w * .075, y = h * (h > w ? .17 : .1), km = max(0, dk - da);
        logoAlto(ctx, o.logo, w - x, y, 120 * sc);
        ctx.textBaseline = "top"; ctx.textAlign = "left"; ctx.shadowColor = "rgba(0,0,0,.65)"; ctx.shadowBlur = 16 * sc; ctx.fillStyle = "#fff";
        ctx.font = `700 ${92 * sc}px "${tema.fontTitoli}", monospace`;
        ctx.fillText(a - da < 1000 ? `${round(km)} m` : `${num(km / 1000, 1)} km`, x, y);
        ctx.font = `400 ${42 * sc}px "${tema.fontTesto}", monospace`;
        ctx.fillText(`↑ ${num(round(salto(dk, T.su) - salto(da, T.su)))} m   ↓ ${num(round(salto(dk, T.giu) - salto(da, T.giu)))} m`, x, y + 112 * sc);
        ctx.font = `400 ${19 * sc}px sans-serif`; ctx.textBaseline = "bottom"; ctx.textAlign = "right"; ctx.shadowColor = "rgba(0,0,0,.9)"; ctx.shadowBlur = 6 * sc;
        ctx.fillText(attr, w - 18 * sc, h - 14 * sc);
        ctx.shadowBlur = 0;
        const f = n - 1 - k;
        if (o.fermoA && k < sfuma) ferma(ctx, o.fermoA, 1 - dolce(k / sfuma), 1 + .22 * (k / sfuma) ** 2);
        if (o.fermoB && f < sfuma) ferma(ctx, o.fermoB, 1 - dolce(f / sfuma), 1 + .22 * (f / sfuma) ** 2);
        ctx.restore();
      }
      function chiudi() { scena.traverse(x => { if (x.geometry) x.geometry.dispose(); if (x.material) { if (x.material.map) x.material.map.dispose(); x.material.dispose(); } }); }
      return { n, disegna, chiudi };
    }
    return { tratto, chiudi() { R3.dispose(); R3.forceContextLoss(); } };
  }

  return { traccia, aTempo, visibili, limita, crea };
})();
