// esporta.js — JPG della vista, JPG del resoconto, GIF animata
const Esporta = (() => {
  const { num, hms, gradiente, rettangoloTondo, profilo, logo, logoAlto, testoACapo } = Disegno;

  function scarica(blob, nome) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  const jpg = (cv, nome) => new Promise(ok => cv.toBlob(b => { scarica(b, nome); ok(); }, "image/jpeg", 0.92));
  const nomeFile = (titolo, suff) =>
    (titolo || "traccia").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w-]+/g, "_").replace(/^_|_$/g, "").slice(0, 50) + suff;

  // JPG della sola vista 3D, con il logo in basso al centro (dentro l'immagine, non sul bordo)
  async function vista(S) {
    const w = 1920, h = 1080, cv = Scena.istantanea(w, h), ctx = cv.getContext("2d");
    intestazioneCompatta(ctx, S, w, 48, 64);
    logoAlto(ctx, S.logo, w - 48, 40, 96);
    await jpg(cv, nomeFile(S.titolo, "_3d.jpg"));
  }

  // titolo + numeri principali in alto a sinistra (per vista e GIF), senza finire sotto il logo
  function intestazioneCompatta(ctx, S, w, fs, x) {
    const T = S.tema, maxW = w - x - fs * 3.2;
    ctx.save();
    ctx.textBaseline = "top"; ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = fs * .3;
    ctx.font = `700 ${fs}px "${T.fontTitoli}", sans-serif`;
    ctx.fillStyle = gradiente(ctx, x, 0, x + Math.min(ctx.measureText(S.titolo).width, maxW), 0, T.gradiente);
    let y = x * .7;
    y += testoACapo(ctx, S.titolo, x, y, maxW, fs * 1.1, 2) + fs * .2;
    // numeri: tanti per riga quanti ne stanno, al massimo due righe
    const fs2 = fs * .45;
    ctx.font = `400 ${fs2}px "${T.fontTesto}", sans-serif`; ctx.fillStyle = T.testo;
    const voci = S.figure.map(f => `${f[0]} ${f[1]}${f[3] ? " " + f[3] : ""}`), righe = [""];
    for (const v of voci) {
      const prova = righe[righe.length - 1] ? righe[righe.length - 1] + "  ·  " + v : v;
      if (ctx.measureText(prova).width <= maxW) righe[righe.length - 1] = prova;
      else if (righe.length < 2) righe.push(v);
    }
    righe.forEach((r, i) => ctx.fillText(r, x, y + i * fs2 * 1.5));
    ctx.restore();
  }

  // resoconto completo in formato 4:5 (1080 × 1350 o più alto se serve)
  async function resoconto(S) {
    const T = S.tema, sal = S.mostraSalite ? S.dati.salite : [], W = 1080, M = 56, IW = W - 2 * M;
    const figs = S.figure, righeFig = Math.ceil(figs.length / 3), HF = righeFig ? righeFig * 80 + 16 : 0;
    const misura = document.createElement("canvas").getContext("2d");
    misura.font = `700 64px "${T.fontTitoli}", sans-serif`;
    const righeTitolo = Math.min(2, Math.ceil(misura.measureText(S.titolo).width / IW));
    const HX = schemaFascia(S, IW).h;                          // fascia foto + note
    const H3 = HX ? 500 : 600, HP = 210, HS = sal.length ? 96 : 0;   // con la fascia la vista si accorcia
    const H = Math.max(1350, M + 30 + righeTitolo * 70 + (S.mostraData ? 46 : 10) + HF + 16 + H3 + 24 + (HX ? HX + 24 : 0) + HP + (HS ? HS + 20 : 0) + 60 + M);
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = T.sfondo; ctx.fillRect(0, 0, W, H);
    const alone = ctx.createRadialGradient(0, 0, 0, 0, 0, 900);
    alone.addColorStop(0, T.alone); alone.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = alone; ctx.fillRect(0, 0, W, H);
    let y = M;
    ctx.textBaseline = "top";
    // marchio
    ctx.fillStyle = gradiente(ctx, M, 0, M + 24, 0, T.gradiente); ctx.fillRect(M, y + 7, 24, 4);
    ctx.font = `500 18px "${T.fontTitoli}", sans-serif`; ctx.fillStyle = T.tenue; ctx.fillText("gpx3d", M + 34, y);
    y += 36;
    // titolo
    ctx.font = `700 64px "${T.fontTitoli}", sans-serif`;
    ctx.fillStyle = gradiente(ctx, M, 0, W - M, 0, T.gradiente);
    y += testoACapo(ctx, S.titolo, M, y, IW, 70, 2) + 4;
    ctx.font = `400 22px "${T.fontTesto}", sans-serif`; ctx.fillStyle = T.tenue;
    if (S.mostraData) { ctx.fillText(S.dataTesto, M, y); y += 46; } else y += 10;
    // statistiche (3 × 2)
    ctx.strokeStyle = T.griglia; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(M, y); ctx.lineTo(W - M, y); ctx.stroke();
    const colW = IW / 3;
    figs.forEach((f, i) => {
      const fx = M + (i % 3) * colW, fy = y + 16 + Math.floor(i / 3) * 80;
      ctx.font = `700 40px "${T.fontTitoli}", sans-serif`;
      ctx.fillStyle = gradiente(ctx, fx, 0, fx + 200, 0, T.gradiente);
      ctx.fillText(f[0], fx, fy);
      const vw = ctx.measureText(f[0]).width;
      ctx.font = `500 20px "${T.fontTesto}", sans-serif`; ctx.fillStyle = T.tenue;
      ctx.fillText(f[1], fx + vw + 6, fy + 16);
      ctx.font = `400 17px "${T.fontTesto}", sans-serif`; ctx.fillText(f[2], fx, fy + 44);
    });
    y += HF;
    if (HF) { ctx.beginPath(); ctx.moveTo(M, y - 8); ctx.lineTo(W - M, y - 8); ctx.stroke(); }
    // vista 3D con logo
    y += 8;
    const img3d = Scena.istantanea(IW * 2, H3 * 2);
    ctx.save(); rettangoloTondo(ctx, M, y, IW, H3, 18); ctx.clip();
    ctx.drawImage(img3d, M, y, IW, H3);
    logoAlto(ctx, S.logo, M + IW - 18, y + 16, 66);
    ctx.restore();
    ctx.strokeStyle = T.griglia; rettangoloTondo(ctx, M, y, IW, H3, 18); ctx.stroke();
    y += H3 + 24;
    if (HX) { fascia(ctx, S, M, y, IW, HX); y += HX + 24; }
    // profilo
    profilo(ctx, M, y, IW, HP, S.dati.r, T, { fs: 17, segni: S.segni });
    y += HP + 20;
    // salite
    if (sal.length) {
      const n = Math.min(sal.length, 3), cw = (IW - (n - 1) * 14) / n;
      sal.slice(0, n).forEach((c, i) => {
        const x = M + i * (cw + 14);
        ctx.fillStyle = T.pannello; rettangoloTondo(ctx, x, y, cw, HS, 12); ctx.fill();
        ctx.save(); rettangoloTondo(ctx, x, y, cw, HS, 12); ctx.clip();
        ctx.fillStyle = gradiente(ctx, 0, y, 0, y + HS, T.gradiente); ctx.fillRect(x, y, 6, HS); ctx.restore();
        ctx.font = `400 16px "${T.fontTesto}", sans-serif`; ctx.fillStyle = T.tenue;
        ctx.fillText(`Salita ${i + 1} · km ${num(c.da, 1)} → ${num(c.a, 1)}`, x + 20, y + 12);
        ctx.font = `700 30px "${T.fontTitoli}", sans-serif`; ctx.fillStyle = T.testo;
        ctx.fillText(`+${num(c.dplus)} m`, x + 20, y + 34);
        ctx.font = `400 16px "${T.fontTesto}", sans-serif`; ctx.fillStyle = T.tenue;
        ctx.fillText(`${num(c.pend, 1)}% medio, fino a ${num(c.top)} m`, x + 20, y + 68);
      });
      y += HS + 20;
    }
    // piè di pagina
    ctx.font = `400 15px "${T.fontTesto}", sans-serif`; ctx.fillStyle = T.tenue; ctx.textBaseline = "middle";
    ctx.fillText("Creato con gpx3d", M, H - M / 2 - 10);
    await jpg(cv, nomeFile(S.titolo, "_resoconto.jpg"));
  }

  // fascia foto + note sotto la vista 3D (fuori dalla vista: non copre il tracciato)
  // disposizione della fascia: una riga fino a 3 foto, due righe da 4 a 6
  function schemaFascia(S, w) {
    const n = S.foto.length, gap = 14;
    if (!n) return { h: S.note ? 160 : 0, n, gap };
    const larga = n === 1 && !S.note;
    const spazio = S.note ? w * 0.62 : w, cols = n <= 3 ? n : 3, rows = Math.ceil(n / cols);
    const lato = larga ? 220 : Math.min(rows === 1 ? 220 : 150, (spazio - (cols - 1) * gap) / cols);
    return { n, gap, larga, cols, rows, lato, fw: larga ? w : lato, fh: larga ? 220 : lato,
             usata: larga ? w : cols * lato + (cols - 1) * gap, h: larga ? 220 : rows * lato + (rows - 1) * gap };
  }

  function fascia(ctx, S, x, y, w, h) {
    const T = S.tema, foto = S.foto, n = foto.length, L = schemaFascia(S, w);
    let usata = 0;
    if (n) {
      const { fw, fh, gap, cols } = L;
      foto.forEach((f, i) => {
        const fx = x + (i % cols) * (fw + gap), oy = y + Math.floor(i / cols) * (fh + gap);
        ctx.save(); rettangoloTondo(ctx, fx, oy, fw, fh, 12); ctx.clip();
        const im = f.img, r = Math.max(fw / im.naturalWidth, fh / im.naturalHeight);
        ctx.drawImage(im, fx + (fw - im.naturalWidth * r) / 2, oy + (fh - im.naturalHeight * r) / 2, im.naturalWidth * r, im.naturalHeight * r);
        // didascalia in basso
        const fsC = Math.max(12, Math.min(16, fw / 11));
        const sf = ctx.createLinearGradient(0, oy + fh - fsC * 2.6, 0, oy + fh);
        sf.addColorStop(0, "rgba(0,0,0,0)"); sf.addColorStop(1, "rgba(0,0,0,.75)");
        ctx.fillStyle = sf; ctx.fillRect(fx, oy + fh - fsC * 2.6, fw, fsC * 2.6);
        if (f.pos.idx !== null) {
          ctx.fillStyle = "#fff"; ctx.font = `500 ${fsC}px "${T.fontTesto}", sans-serif`; ctx.textBaseline = "bottom";
          const lungo = `km ${num(S.dati.r.d[f.pos.idx], 1)} · ${num(S.dati.r.z[f.pos.idx])} m`;
          ctx.fillText(ctx.measureText(lungo).width < fw - 20 ? lungo : `km ${num(S.dati.r.d[f.pos.idx], 1)}`, fx + 10, oy + fh - 8);
        }
        ctx.restore();
        ctx.strokeStyle = T.griglia; ctx.lineWidth = 1.5; rettangoloTondo(ctx, fx, oy, fw, fh, 12); ctx.stroke();
        // numero
        const rr = Math.max(13, Math.min(18, fw / 9)), cx = fx + rr + 8, cy = oy + rr + 8;
        ctx.beginPath(); ctx.arc(cx, cy, rr, 0, 7); ctx.fillStyle = f.pos.idx !== null ? T.accento : T.tenue; ctx.fill();
        ctx.lineWidth = 2.5; ctx.strokeStyle = "#fff"; ctx.stroke();
        ctx.fillStyle = "#06141c"; ctx.font = `700 ${rr * 1.1}px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(f.n, cx, cy + 1); ctx.textAlign = "left";
      });
      usata = L.usata;
    }
    if (S.note) {
      const bx = x + (usata ? usata + 16 : 0), bw = w - (usata ? usata + 16 : 0), pad = 20, fs = 21;
      ctx.fillStyle = T.pannello; rettangoloTondo(ctx, bx, y, bw, h, 14); ctx.fill();
      ctx.save(); rettangoloTondo(ctx, bx, y, bw, h, 14); ctx.clip();
      ctx.fillStyle = gradiente(ctx, 0, y, 0, y + h, T.gradiente); ctx.fillRect(bx, y, 6, h); ctx.restore();
      ctx.font = `400 ${fs}px "${T.fontTesto}", sans-serif`; ctx.fillStyle = T.testo; ctx.textBaseline = "top";
      testoACapo(ctx, S.note, bx + pad + 6, y + pad, bw - 2 * pad - 6, fs * 1.4, Math.floor((h - 2 * pad) / (fs * 1.4)));
    }
  }

  // GIF: la camera gira attorno alla traccia mentre il punto la percorre
  async function gif(S, onProg) {
    const w = 600, h = 600, fotogrammi = 72, r = S.dati.r, inizio = Scena.indice;
    const G = new GIF({ workers: 2, quality: 10, width: w, height: h, workerScript: "vendor/gif.worker.js", dither: false });
    const pausa = () => new Promise(ok => setTimeout(ok, 0));
    for (let f = 0; f < fotogrammi; f++) {
      if (f % 6 === 0) await pausa();       // lascia respirare la pagina e aggiorna la barra
        Scena.vaiA(Math.round(f / (fotogrammi - 1) * (r.N - 1)));
        const cv = Scena.istantanea(w, h, f / fotogrammi * Math.PI * 2 * 0.5);
        const ctx = cv.getContext("2d");
        intestazioneCompatta(ctx, S, w, 26, 26);
        logoAlto(ctx, S.logo, w - 18, 16, 52);
        G.addFrame(ctx, { copy: true, delay: f === fotogrammi - 1 ? 1500 : 80 });
      onProg(0.4 * f / fotogrammi, "Preparo i fotogrammi");
    }
    Scena.vaiA(inizio);
    await new Promise((ok, ko) => {
      G.on("progress", p => onProg(0.4 + 0.6 * p, "Creo la GIF"));
      G.on("finished", blob => { scarica(blob, nomeFile(S.titolo, ".gif")); ok(); });
      G.on("abort", () => ko(new Error("interrotta")));
      G.render();
    });
  }

  return { vista, resoconto, gif, nomeFile };
})();
