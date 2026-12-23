// disegno.js — profilo altimetrico, logo e funzioni di disegno su canvas 2D (usate da pagina ed esportazioni)
const Disegno = (() => {
  const num = (v, d = 0) => v.toLocaleString("it-IT", { minimumFractionDigits: d, maximumFractionDigits: d });
  const hms = s => `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, "0")}`;

  function gradiente(ctx, x0, y0, x1, y1, colori) {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    colori.forEach((c, i) => g.addColorStop(i / (colori.length - 1), c));
    return g;
  }

  function rettangoloTondo(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  // profilo altimetrico nel rettangolo (x, y, w, h); restituisce le funzioni di conversione
  function profilo(ctx, x, y, w, h, r, tema, { cursore = null, fs = 12, segni = [] } = {}) {
    const pad = { l: fs * 3.4, r: 8, t: 8, b: fs * 2 };
    let zmax = 0; for (const z of r.z) if (z > zmax) zmax = z;
    const top = Math.max(200, Math.ceil(zmax / 200) * 200), dmax = r.d[r.N - 1];
    const X = d => x + pad.l + d / dmax * (w - pad.l - pad.r);
    const Y = z => y + pad.t + (1 - z / top) * (h - pad.t - pad.b);
    ctx.save();
    ctx.font = `${fs}px "${tema.fontTesto}", system-ui, sans-serif`;
    ctx.fillStyle = tema.tenue; ctx.strokeStyle = tema.griglia; ctx.lineWidth = 1;
    const passoZ = top > 1600 ? 500 : 200;
    ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (let z = 0; z <= top; z += passoZ) {
      ctx.beginPath(); ctx.moveTo(X(0), Y(z)); ctx.lineTo(X(dmax), Y(z)); ctx.stroke();
      ctx.fillText(z, X(0) - 6, Y(z));
    }
    const passoKm = [5, 10, 20, 50, 100].find(p => dmax / p <= (w < 500 ? 5 : 9)) || 200;
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    for (let k = 0; k <= dmax; k += passoKm) ctx.fillText(k + " km", X(k), Y(0) + fs * 0.5);
    // area
    ctx.beginPath(); ctx.moveTo(X(0), Y(0));
    const passo = Math.max(1, Math.floor(r.N / w));
    for (let i = 0; i < r.N; i += passo) ctx.lineTo(X(r.d[i]), Y(r.z[i]));
    ctx.lineTo(X(dmax), Y(r.z[r.N - 1])); ctx.lineTo(X(dmax), Y(0)); ctx.closePath();
    ctx.fillStyle = gradiente(ctx, 0, Y(0), 0, Y(top), tema.riempimento); ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < r.N; i += passo) { const px = X(r.d[i]), py = Y(r.z[i]); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.lineTo(X(dmax), Y(r.z[r.N - 1]));
    ctx.strokeStyle = gradiente(ctx, X(0), 0, X(dmax), 0, tema.gradiente.slice(1)); ctx.lineWidth = fs / 5; ctx.stroke();
    // segnaposto delle foto: numero in un cerchio, appena sopra la linea
    for (const { idx, n } of segni) {
      const sx = X(r.d[idx]), sy = Y(r.z[idx]), rr = fs * 0.85, cy = Math.max(y + rr + 1, sy - rr * 2.2);
      ctx.strokeStyle = tema.testo; ctx.lineWidth = 1; ctx.globalAlpha = .7;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx, cy + rr); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(sx, cy, rr, 0, 7); ctx.fillStyle = tema.accento; ctx.fill();
      ctx.lineWidth = fs / 6; ctx.strokeStyle = "#fff"; ctx.stroke();
      ctx.fillStyle = tema.suAccento; ctx.font = `700 ${fs}px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(n, sx, cy + fs * 0.05);
    }
    if (cursore !== null) {
      const cx = X(r.d[cursore]), cy = Y(r.z[cursore]);
      ctx.strokeStyle = tema.testo; ctx.globalAlpha = .6; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx, Y(top)); ctx.lineTo(cx, Y(0)); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.fillStyle = tema.accento; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy, fs * 0.45, 0, 7); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
    return { X, daX: px => (px - x - pad.l) / (w - pad.l - pad.r) * dmax };
  }

  // logo: piccolo, semitrasparente, sopra al contenuto (non sul bordo, così non si taglia via)
  function logo(ctx, img, cx, cy, altezza, alpha = 0.85) {
    if (!img) return;
    const w = altezza * img.naturalWidth / img.naturalHeight;
    ctx.save(); ctx.globalAlpha = alpha;
    ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = altezza * 0.25;
    ctx.drawImage(img, cx - w / 2, cy - altezza / 2, w, altezza);
    ctx.restore();
  }

  // logo ancorato all'angolo in alto a destra (destra, alto = bordo del riquadro)
  function logoAlto(ctx, img, destra, alto, altezza, alpha = 0.9) {
    if (!img) return 0;
    const w = altezza * img.naturalWidth / img.naturalHeight;
    logo(ctx, img, destra - w / 2, alto + altezza / 2, altezza, alpha);
    return altezza;
  }

  // testo con a capo automatico; restituisce l'altezza usata
  function testoACapo(ctx, testo, x, y, maxW, lh, maxRighe = 99) {
    const righe = [];
    for (const par of String(testo).split("\n")) {
      let riga = "";
      for (const p of par.split(/\s+/)) {
        const prova = riga ? riga + " " + p : p;
        if (ctx.measureText(prova).width > maxW && riga) { righe.push(riga); riga = p; } else riga = prova;
      }
      righe.push(riga);
    }
    const usate = righe.slice(0, maxRighe);
    if (righe.length > maxRighe) usate[maxRighe - 1] = usate[maxRighe - 1].replace(/\s*\S*$/, "…");
    usate.forEach((r, i) => ctx.fillText(r, x, y + i * lh));
    return usate.length * lh;
  }

  return { num, hms, gradiente, rettangoloTondo, profilo, logo, logoAlto, testoACapo };
})();
