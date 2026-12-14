// terreno.js — quote del terreno dalle tile "Terrarium" (AWS Open Data, gratuite, senza chiave)
const Terreno = (() => {
  const URL = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
  const R = 6371000, MAX_TILE = 16;

  function caricaImg(src) {
    return new Promise((ok, ko) => {
      const im = new Image();
      im.crossOrigin = "anonymous";
      const timer = setTimeout(() => ko(new Error("tempo scaduto")), 15000);
      im.onload = () => { clearTimeout(timer); ok(im); };
      im.onerror = () => { clearTimeout(timer); ko(new Error("tile non disponibile")); };
      im.src = src;
    });
  }

  // r: traccia elaborata (x, y in metri locali), centro: [lat, lon]
  async function carica(r, centro, margine = 1500, onProg = () => {}) {
    const [la0, lo0] = centro, cos0 = Math.cos(la0 * Math.PI / 180);
    let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
    for (let i = 0; i < r.N; i++) {
      xmin = Math.min(xmin, r.x[i]); xmax = Math.max(xmax, r.x[i]);
      ymin = Math.min(ymin, r.y[i]); ymax = Math.max(ymax, r.y[i]);
    }
    xmin -= margine; xmax += margine; ymin -= margine; ymax += margine;
    const toLat = y => la0 + y / R * 180 / Math.PI;
    const toLon = x => lo0 + x / (R * cos0) * 180 / Math.PI;
    const tx = (lo, n) => (lo + 180) / 360 * n;
    const ty = (la, n) => (1 - Math.asinh(Math.tan(la * Math.PI / 180)) / Math.PI) / 2 * n;

    // zoom più alto che resta sotto MAX_TILE tile
    let z = 13, x0, x1, y0, y1;
    for (; z >= 8; z--) {
      const n = 2 ** z;
      x0 = Math.floor(tx(toLon(xmin), n)); x1 = Math.floor(tx(toLon(xmax), n));
      y0 = Math.floor(ty(toLat(ymax), n)); y1 = Math.floor(ty(toLat(ymin), n));
      if ((x1 - x0 + 1) * (y1 - y0 + 1) <= MAX_TILE) break;
    }
    const n = 2 ** z, W = (x1 - x0 + 1) * 256, H = (y1 - y0 + 1) * 256;
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    const lavori = [];
    let fatte = 0, totali = (x1 - x0 + 1) * (y1 - y0 + 1);
    for (let X = x0; X <= x1; X++) for (let Y = y0; Y <= y1; Y++) {
      lavori.push(caricaImg(URL(z, X, Y)).then(im => {
        ctx.drawImage(im, (X - x0) * 256, (Y - y0) * 256);
        onProg(++fatte / totali);
      }));
    }
    await Promise.all(lavori);
    const px = ctx.getImageData(0, 0, W, H).data;
    const quote = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) quote[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;

    function campiona(x, y) {
      let fx = (tx(toLon(x), n) - x0) * 256, fy = (ty(toLat(y), n) - y0) * 256;
      fx = Math.min(W - 1.001, Math.max(0, fx)); fy = Math.min(H - 1.001, Math.max(0, fy));
      const i = fy | 0, j = fx | 0, a = fx - j, b = fy - i, k = i * W + j;
      return quote[k] * (1 - a) * (1 - b) + quote[k + 1] * a * (1 - b) + quote[k + W] * (1 - a) * b + quote[k + W + 1] * a * b;
    }

    // griglia regolare per la superficie
    const span = Math.max(xmax - xmin, ymax - ymin), lato = 200;
    const nx = Math.max(20, Math.round(lato * (xmax - xmin) / span));
    const ny = Math.max(20, Math.round(lato * (ymax - ymin) / span));
    const gz = new Float32Array(nx * ny);
    let zmin = Infinity, zmax = -Infinity;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const v = campiona(xmin + (xmax - xmin) * i / (nx - 1), ymin + (ymax - ymin) * j / (ny - 1));
      gz[j * nx + i] = v; if (v < zmin) zmin = v; if (v > zmax) zmax = v;
    }
    return { xmin, xmax, ymin, ymax, nx, ny, gz, zmin, zmax, campiona, zoom: z };
  }

  return { carica };
})();
