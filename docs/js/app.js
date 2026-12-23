// app.js — collega pannello, vista 3D, profilo ed esportazioni
{
  const $ = id => document.getElementById(id);
  const { num, hms, gradiente, profilo } = Disegno;
  const S = {                         // stato della pagina
    dati: null, terreno: null, titolo: "", tema: null, seme: SEMI.ciano[1], luce: "auto", daFoto: [], colore: "quota",
    ex: 2.5, usaTerreno: true, foto: [], segni: [], note: "", logo: null, figure: [], dataTesto: "",
    mostraData: true, mostraSalite: true,
    modo: "resoconto", traccia: null, clip: [], formato: "9:16", satellite: true, scarto: 0, durata: 2.8, privacy: 200,
  };

  // ---------- metriche a scelta: [id, etichetta nel pannello, attiva di default, calcolo]
  // il calcolo restituisce [valore, unità, etichetta] oppure null se il GPX non ha il dato
  const METRICHE = [
    ["km", "Distanza", true, st => [num(st.km, 1), "km", "distanza"]],
    ["dplus", "Dislivello +", true, st => [num(st.dplus), "m", "dislivello +", "D+"]],
    ["dmeno", "Dislivello −", false, st => [num(st.dmeno), "m", "dislivello −", "D−"]],
    ["emax", "Quota massima", true, st => [num(st.emax), "m", "quota massima", "max"]],
    ["emin", "Quota minima", false, st => [num(st.emin), "m", "quota minima", "min"]],
    ["pmax", "Pendenza massima", false, st => [num(st.pmax, 1), "%", "pendenza massima", "pend. max"]],
    ["durata", "Tempo totale", true, st => st.durata ? [hms(st.durata), "h", "tempo totale"] : null],
    ["media", "Velocità media", true, st => st.durata ? [num(st.km / (st.durata / 3600), 1), "km/h", "velocità media", "media"] : null],
    ["fcmedia", "FC media", true, st => st.fcMedia ? [num(st.fcMedia), "bpm", "FC media", "FC"] : null],
    ["fcmax", "FC massima", false, st => st.fcMax ? [num(st.fcMax), "bpm", "FC massima", "FC max"] : null],
    ["data", "Data e ora", true, null],
    ["salite", "Salite", true, null],
  ];
  let scelte;
  try { scelte = new Set(JSON.parse(localStorage.getItem("gpx3d-metriche"))); } catch (e) { scelte = null; }
  if (!scelte || !scelte.size) scelte = new Set(METRICHE.filter(m => m[2]).map(m => m[0]));

  function elencoMetriche() {
    const st = S.dati && S.dati.stats;
    $("metriche").replaceChildren(...METRICHE.map(([id, etichetta, , calc]) => {
      const l = document.createElement("label"), c = document.createElement("input");
      c.type = "checkbox"; c.value = id; c.checked = scelte.has(id);
      if (st) c.disabled = id === "data" ? !S.dataTesto : id === "salite" ? !S.dati.salite.length : !calc(st);
      l.append(c, etichetta); return l;
    }));
  }
  $("metriche").addEventListener("change", e => {
    e.target.checked ? scelte.add(e.target.value) : scelte.delete(e.target.value);
    try { localStorage.setItem("gpx3d-metriche", JSON.stringify([...scelte])); } catch (err) { /* ok anche senza */ }
    testata();
  });
  elencoMetriche();

  // logo impresso su vista, resoconto e GIF (per cambiarlo basta sostituire docs/logo.png)
  { const im = new Image(); im.onload = () => { S.logo = im; }; im.src = "logo.png"; }

  Scena.init($("vista3d"));

  // ---------- colori dinamici
  const icona = n => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), u = document.createElementNS(s.namespaceURI, "use"); s.setAttribute("class", "ic"); s.setAttribute("aria-hidden", "true"); u.setAttribute("href", "#i-" + n); s.append(u); return s; };
  const notte = matchMedia("(prefers-color-scheme: dark)");
  try {
    const v = JSON.parse(localStorage.getItem("gpx3d-colori"));
    if (/^#[0-9a-f]{6}$/i.test(v.seme)) S.seme = v.seme;
    if (["auto", "chiaro", "scuro"].includes(v.luce)) S.luce = v.luce;
    if (!Object.values(SEMI).some(x => x[1] === S.seme)) S.daFoto = [S.seme];
  } catch (e) { /* prima visita */ }
  function applicaTema() {
    const scuro = S.luce === "auto" ? notte.matches : S.luce === "scuro", st = document.documentElement.style;
    S.tema = creaTema(S.seme, scuro);
    for (const k in S.tema.m) st.setProperty("--" + k.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), S.tema.m[k]);
    st.colorScheme = scuro ? "dark" : "light";
    document.querySelector("meta[name=theme-color]").content = S.tema.m.surface;
    for (const b of $("seg-luce").children) b.setAttribute("aria-pressed", b.dataset.v === S.luce);
    campioni();
    try { localStorage.setItem("gpx3d-colori", JSON.stringify({ seme: S.seme, luce: S.luce })); } catch (e) { /* ok anche senza */ }
  }
  function campioni() {
    const voci = [...S.daFoto.map((c, i) => [`Dalla foto ${i + 1}`, c]), ...Object.values(SEMI)];
    $("campioni").replaceChildren(...voci.map(([nome, seme]) => {
      const b = document.createElement("button"), m = creaTema(seme, S.tema.scuro).m, i = document.createElement("i");
      b.title = nome; b.setAttribute("aria-label", nome); b.setAttribute("aria-pressed", seme === S.seme);
      i.style.background = `conic-gradient(${m.tertiary} 0 25%, ${m.secondaryContainer} 0 50%, ${m.primary} 0)`; i.style.rotate = "90deg"; b.append(i);
      b.addEventListener("click", () => { S.seme = seme; cambiaColori(); $("campioni").children[voci.findIndex(v => v[1] === seme)].focus(); });
      return b;
    }));
  }
  function cambiaColori() { applicaTema(); if (S.dati) aggiorna(); }
  applicaTema();
  notte.addEventListener("change", () => { if (S.luce === "auto" && !lavoro) cambiaColori(); });
  $("file-colori").addEventListener("change", async e => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    try {
      S.daFoto = await coloriDaFoto(f); S.seme = S.daFoto[0]; cambiaColori();
      $("colori-stato").textContent = "Colori presi dalla foto: prova anche gli altri campioni.";
    } catch (err) { $("colori-stato").textContent = "Non riesco a leggere questa immagine: prova con un JPG o un PNG."; }
  });

  // parte piena dei cursori
  const riempi = i => i.style.setProperty("--p", (i.value - i.min) / (i.max - i.min));
  document.querySelectorAll("input[type=range]").forEach(riempi);
  document.addEventListener("input", e => e.target.type === "range" && riempi(e.target));

  // ---------- caricamento GPX
  async function apriGpx(file) {
    if (!file || lavoro) return;                      // niente cambi mentre si crea un video
    try {
      const g = GPX.leggi(await file.text(), file.name);
      S.dati = GPX.elabora(g);
      S.traccia = Mappa.traccia(g);
      S.titolo = g.nome; $("titolo").value = g.nome;
      S.dataTesto = g.inizio ? new Date(g.inizio * 1000).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
        + " · partenza alle " + new Date(g.inizio * 1000).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }) : "";
      S.terreno = null;
      for (const f of S.foto) f.pos = Foto.posiziona(f, S.dati);   // nuova traccia: riposiziona le foto
      riordinaFoto(); togliRisultato(); aggiornaClip();
      $("vuoto").hidden = true; $("contenuto").hidden = false; $("opzioni").disabled = false;
      S.dati.stats.pmax = Math.max(...S.dati.r.slope);
      elencoMetriche();
      testata();
      await aggiorna(true);
    } catch (e) {
      alert("Non riesco a leggere il file: " + e.message);
    }
  }
  $("file-gpx").addEventListener("change", e => apriGpx(e.target.files[0]));
  for (const ev of ["dragover", "dragenter"]) document.addEventListener(ev, e => { e.preventDefault(); document.querySelector("main").classList.add("sopra"); $("vuoto").classList.add("sopra"); });
  for (const ev of ["dragleave", "drop"]) document.addEventListener(ev, e => { e.preventDefault(); document.querySelector("main").classList.remove("sopra"); $("vuoto").classList.remove("sopra"); });
  document.addEventListener("drop", e => {
    const f = [...e.dataTransfer.files];
    const gpx = f.find(x => /\.gpx$/i.test(x.name)), img = f.find(x => x.type.startsWith("image/"));
    const imgs = f.filter(x => x.type.startsWith("image/"));
    const video = f.filter(x => x.type.startsWith("video/") || /\.(mp4|mov|m4v)$/i.test(x.name));
    if (video.length) { scegliModo("video"); (async () => { if (gpx) await apriGpx(gpx); if (S.dati) aggiungiClip(video); })(); }
    else if (gpx) apriGpx(gpx); else if (imgs.length && S.dati) { scegliModo("resoconto"); aggiungiFoto(imgs); }
  });

  // ---------- intestazione
  function testata() {
    const st = S.dati.stats;
    S.figure = METRICHE.filter(([id, , , calc]) => calc && scelte.has(id)).map(m => m[3](st)).filter(Boolean);
    S.mostraData = scelte.has("data") && !!S.dataTesto;
    S.mostraSalite = scelte.has("salite");
    $("h-titolo").textContent = S.titolo;
    $("h-data").textContent = S.dataTesto; $("h-data").hidden = !S.mostraData;
    $("figs").hidden = !S.figure.length;
    $("salite").hidden = !S.mostraSalite;
    $("figs").replaceChildren(...S.figure.map(([v, u, l]) => {
      const d = document.createElement("div"); d.className = "fig";
      const b = document.createElement("b"); b.textContent = v;
      const sm = document.createElement("small"); sm.textContent = u; b.append(sm);
      const sp = document.createElement("span"); sp.textContent = l;
      d.append(b, sp); return d;
    }));
    $("salite").replaceChildren(...S.dati.salite.map((c, i) => {
      const d = document.createElement("div"); d.className = "salita";
      d.innerHTML = "<span></span><b></b><span></span>";
      d.children[0].textContent = `Salita ${i + 1} · km ${num(c.da, 1)} → ${num(c.a, 1)}`;
      d.children[1].textContent = `+${num(c.dplus)} m`;
      d.children[2].textContent = `${num(c.pend, 1)}% medio, fino a ${num(c.top)} m`;
      return d;
    }));
    $("seg-colore").querySelector('[data-v="fc"]').disabled = !st.fcMedia;
  }

  // ---------- vista 3D (con terreno se richiesto)
  async function aggiorna(reinquadra = false) {
    if (!S.dati) return;
    const stato = $("terreno-stato");
    if (S.usaTerreno && !S.terreno) {
      velo("Scarico il terreno…");
      stato.textContent = "scarico le quote…";
      try {
        S.terreno = await Terreno.carica(S.dati.r, S.dati.centro, 1500, p => velo(`Scarico il terreno… ${Math.round(p * 100)}%`));
        stato.textContent = `quote da AWS Terrain Tiles (zoom ${S.terreno.zoom})`;
      } catch (e) {
        S.usaTerreno = false; $("terreno").checked = false;
        stato.textContent = "terreno non disponibile: mostro la tenda (" + e.message + ")";
      }
      velo(null);
    } else if (!S.usaTerreno) stato.textContent = "";
    Scena.imposta({ r: S.dati.r, terreno: S.usaTerreno ? S.terreno : null, tema: S.tema, colore: S.colore, ex: S.ex }, reinquadra);
    legenda(); disegnaProfilo(); hud();
  }

  function velo(testo) { $("velo").hidden = !testo; if (testo) $("velo").textContent = testo; }

  function legenda() {
    const col = S.colore === "quota" ? S.tema.scalaQuota : SCALE_FISSE[S.colore];
    $("leg-grad").style.background = `linear-gradient(90deg,${col.map(([p, c]) => `${c} ${p * 100}%`).join(",")})`;
    const r = S.dati.r;
    const lo = S.colore === "pendenza" ? "−12%" : S.colore === "fc" ? num(Math.min(...r.hr)) + " bpm" : num(Math.min(...r.z)) + " m";
    const hi = S.colore === "pendenza" ? "+12%" : S.colore === "fc" ? num(Math.max(...r.hr)) + " bpm" : num(Math.max(...r.z)) + " m";
    $("leg-lo").textContent = lo; $("leg-hi").textContent = hi;
  }

  function hud() {
    const r = S.dati.r, i = Scena.indice;
    $("hud").innerHTML = "";
    const b = document.createElement("b"); b.textContent = `${num(r.d[i], 1)} km`;
    $("hud").append(b, ` · ${num(r.z[i])} m · ${r.slope[i] > 0 ? "+" : ""}${num(r.slope[i], 1)}%` +
      (S.dati.stats.fcMedia ? ` · ${num(r.hr[i])} bpm` : "") + (S.dati.stats.durata ? ` · ${hms(r.t[i])}` : ""));
  }

  // ---------- profilo (canvas)
  const pc = $("profilo");
  let conv = null;
  function disegnaProfilo() {
    const dpr = Math.min(devicePixelRatio, 2), w = pc.clientWidth, h = pc.clientHeight;
    pc.width = w * dpr; pc.height = h * dpr;
    const ctx = pc.getContext("2d"); ctx.scale(dpr, dpr);
    conv = profilo(ctx, 0, 0, w, h, S.dati.r, S.tema, { cursore: Scena.indice, fs: 12, segni: S.segni });
  }
  new ResizeObserver(() => S.dati && disegnaProfilo()).observe(pc);
  function suProfilo(e) {
    if (!conv) return;
    const km = conv.daX(e.clientX - pc.getBoundingClientRect().left), r = S.dati.r;
    ferma();
    Scena.vaiA(Math.round(Math.max(0, Math.min(1, km / r.d[r.N - 1])) * (r.N - 1)));
    disegnaProfilo(); hud();
  }
  pc.addEventListener("pointermove", suProfilo); pc.addEventListener("pointerdown", suProfilo);

  // ---------- riproduzione
  let anim = null;
  function statoPlay(ic, testo) { const e = document.createElement("span"); e.textContent = testo; $("play").replaceChildren(icona(ic), e); }
  function ferma() { if (anim) cancelAnimationFrame(anim); anim = null; statoPlay("play_arrow", "Riproduci"); }
  $("play").addEventListener("click", () => {
    if (anim) return ferma();
    const r = S.dati.r; let i = Scena.indice >= r.N - 1 ? 0 : Scena.indice, ultimo = performance.now();
    statoPlay("pause", "Pausa");
    const passo = t => {
      i += (t - ultimo) * r.N / 12000; ultimo = t;     // circa 12 secondi per tutto il giro
      if (i >= r.N - 1) { Scena.vaiA(r.N - 1); disegnaProfilo(); hud(); return ferma(); }
      Scena.vaiA(i); disegnaProfilo(); hud();
      anim = requestAnimationFrame(passo);
    };
    anim = requestAnimationFrame(passo);
  });
  $("reinquadra").addEventListener("click", () => Scena.inquadra());

  // ---------- pannello
  $("titolo").addEventListener("input", e => { S.titolo = e.target.value.trim() || "Senza titolo"; $("h-titolo").textContent = S.titolo; });
  function segmenti(id, cb) {
    $(id).addEventListener("click", e => {
      const b = e.target.closest("button"); if (!b || b.disabled) return;
      for (const x of $(id).children) x.setAttribute("aria-pressed", x === b);
      cb(b.dataset.v);
    });
  }
  segmenti("seg-luce", v => { S.luce = v; cambiaColori(); });
  segmenti("seg-colore", v => { S.colore = v; aggiorna(); });
  $("rilievo").addEventListener("input", e => { S.ex = +e.target.value; $("rilievo-v").textContent = "×" + num(S.ex, 1).replace(",0", ""); });
  $("rilievo").addEventListener("change", () => aggiorna());
  $("terreno").addEventListener("change", e => { S.usaTerreno = e.target.checked; aggiorna(true); });

  // segnaposto sul tracciato e sul profilo: le foto nel resoconto, le clip nel video
  function segni() {
    S.segni = S.modo === "video" ? S.clip.filter(c => c.ok).map(c => ({ idx: indiceKm((c.d0 + c.d1) / 2000), n: c.n }))
      : S.foto.filter(f => f.pos.idx !== null).map(f => ({ idx: f.pos.idx, n: f.n }));
    Scena.segnaposti(S.segni);
  }
  function indiceKm(km) { const d = S.dati.r.d; let i = 0; while (i < d.length - 1 && d[i + 1] <= km) i++; return i; }

  // ---------- foto: fino a Foto.MAX, numerate nell'ordine in cui si incontrano lungo il percorso
  async function aggiungiFoto(files) {
    const scarti = [];
    for (const file of files) {
      if (S.foto.length >= Foto.MAX) { scarti.push(`${file.name}: massimo ${Foto.MAX} foto`); continue; }
      try {
        const f = await Foto.leggi(file);
        f.pos = Foto.posiziona(f, S.dati);
        S.foto.push(f);
      } catch (e) { scarti.push(`${file.name}: ${e.message}`); }
    }
    $("file-foto").value = "";
    riordinaFoto();
    $("foto-stato").textContent = testoStatoFoto() + (scarti.length ? " Non aggiunte: " + scarti.join("; ") + "." : "");
  }
  function testoStatoFoto() {
    const n = S.foto.length, sul = S.foto.filter(f => f.pos.idx !== null).length;
    if (!n) return `Fino a ${Foto.MAX} foto. Se hanno la posizione GPS (o l'ora dello scatto) compaiono numerate sul tracciato.`;
    return `${n} di ${Foto.MAX} foto, ${sul} sul tracciato.`;
  }
  function riordinaFoto() {
    S.foto.sort((a, b) => (a.pos.idx ?? 1e9) - (b.pos.idx ?? 1e9));
    S.foto.forEach((f, i) => f.n = i + 1);
    for (const f of S.foto) {
      const p = f.pos, r = S.dati.r;
      f.didascalia = p.idx === null ? p.motivo.charAt(0).toUpperCase() + p.motivo.slice(1)
        : `km ${num(r.d[p.idx], 1)} · ${num(r.z[p.idx])} m` + (p.modo === "ora" ? " · posizione stimata dall'ora" : "");
    }
    segni();
    $("galleria").replaceChildren(...S.foto.map(f => {
      const fig = document.createElement("figure");
      fig.className = "miniatura" + (f.pos.idx === null ? " senza" : "");
      const im = document.createElement("img"); im.src = f.url; im.alt = `Foto ${f.n}`;
      const nn = document.createElement("span"); nn.className = "num"; nn.textContent = f.n;
      const x = document.createElement("button"); x.className = "togli"; x.append(icona("close")); x.setAttribute("aria-label", `Togli la foto ${f.n}`);
      x.addEventListener("click", e => { e.stopPropagation(); S.foto.splice(S.foto.indexOf(f), 1); URL.revokeObjectURL(f.url); riordinaFoto(); $("foto-stato").textContent = testoStatoFoto(); });
      const cap = document.createElement("figcaption"); cap.textContent = f.didascalia;
      fig.append(im, nn, x, cap);
      if (f.pos.idx !== null) fig.addEventListener("click", () => { ferma(); Scena.vaiA(f.pos.idx); disegnaProfilo(); hud(); });
      return fig;
    }));
    $("galleria").hidden = !S.foto.length;
    $("togli-foto").hidden = !S.foto.length;
    $("btn-foto").classList.toggle("pieno", S.foto.length >= Foto.MAX);
    extra();
  }
  $("file-foto").addEventListener("change", e => e.target.files.length && aggiungiFoto([...e.target.files]));
  $("togli-foto").addEventListener("click", () => { S.foto.forEach(f => URL.revokeObjectURL(f.url)); S.foto = []; riordinaFoto(); $("foto-stato").textContent = testoStatoFoto(); });
  $("note").addEventListener("input", e => { S.note = e.target.value.trim(); $("riq-note").textContent = S.note; $("riq-note").hidden = !S.note; extra(); });
  function extra() { $("extra").hidden = !S.foto.length && !S.note; if (S.dati) disegnaProfilo(); }

  // ---------- esportazioni
  function progresso(p, testo) {
    const el = $("progresso"); el.hidden = p === null;
    if (p !== null) { el.querySelector("i").style.width = (p * 100) + "%"; el.querySelector("span").textContent = testo; }
  }
  async function esegui(btn, testo, fn) {
    if (!S.dati) return;
    ferma();
    const pulsanti = document.querySelectorAll(".esporta button");
    pulsanti.forEach(b => b.disabled = true);
    progresso(0.05, testo);
    try {
      await Promise.all(["400 16px", "700 16px"].map(f => document.fonts.load(`${f} "${S.tema.fontTesto}"`)));
      await document.fonts.ready;
      await fn((p, t) => progresso(p, t || testo));
      progresso(1, "Fatto: file scaricato");
      setTimeout(() => progresso(null), 2500);
    } catch (e) {
      progresso(1, "Errore: " + e.message);
    } finally {
      pulsanti.forEach(b => b.disabled = false);
      disegnaProfilo(); hud();
    }
  }
  $("esp-vista").addEventListener("click", () => esegui(null, "Creo il JPG della vista…", () => Esporta.vista(S)));
  $("esp-resoconto").addEventListener("click", () => esegui(null, "Creo il resoconto…", () => Esporta.resoconto(S)));
  $("esp-gif").addEventListener("click", () => esegui(null, "Preparo i fotogrammi…", p => Esporta.gif(S, p)));

  // ---------- video: clip collocate sulla traccia e unite con animazioni sulla mappa
  let lavoro = null, urlVideo = null;                 // lavoro = AbortController del video in corso
  function scegliModo(v) {
    if (lavoro) return;
    S.modo = v; document.body.dataset.modo = v;
    for (const b of $("seg-modo").children) b.setAttribute("aria-pressed", b.dataset.v === v);
    if (S.dati) { segni(); disegnaProfilo(); }
  }
  segmenti("seg-modo", scegliModo);
  segmenti("seg-formato", v => { S.formato = v; });
  segmenti("seg-mappa", v => { S.satellite = v === "satellite"; });
  $("durata").addEventListener("input", e => { S.durata = +e.target.value; $("durata-v").textContent = num(S.durata, 1) + " s"; });
  $("privacy").addEventListener("input", e => { S.privacy = +e.target.value; $("privacy-v").textContent = S.privacy ? num(S.privacy) + " m" : "no"; });
  $("privacy").addEventListener("change", () => aggiornaClip());
  $("scarto").addEventListener("change", e => { S.scarto = Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : 0; aggiornaClip(); });
  $("file-clip").addEventListener("change", async e => { const f = [...e.target.files]; e.target.value = ""; if (f.length) await aggiungiClip(f); });

  // messaggio sempre visibile in fondo allo schermo
  function avviso(testo, errore = false) {
    $("avviso").hidden = !testo; $("avviso").classList.toggle("errore", errore); $("avviso-testo").textContent = testo || "";
  }
  $("avviso-chiudi").addEventListener("click", () => avviso(""));

  let leggo = false;
  async function aggiungiClip(files) {
    if (leggo || lavoro) return;
    if (!Video.supportato()) { avviso("Questo browser non può creare video. Usa Chrome o Edge aggiornati e apri la pagina da localhost o in HTTPS.", true); return; }
    leggo = true; $("btn-clip").classList.add("pieno"); $("crea-video").disabled = true;
    const scarti = []; let doppie = 0;
    for (const [i, f] of files.entries()) {
      $("clip-stato").textContent = `Leggo la clip ${i + 1} di ${files.length}…`; avviso($("clip-stato").textContent + " " + f.name);
      if (S.clip.some(c => c.nome === f.name && c.file.size === f.size)) { doppie++; continue; }
      try { S.clip.push(await Video.leggi(f)); } catch (e) { scarti.push(`${f.name}: ${e.message}`); }
    }
    leggo = false; $("btn-clip").classList.remove("pieno");
    aggiornaClip();
    const nuove = files.length - scarti.length - doppie, fuori = S.clip.filter(c => !c.ok).length;
    const righe = [];
    if (scarti.length) righe.push("Non aggiunte:\n" + scarti.join("\n"));
    if (doppie) righe.push(`Già presenti: ${doppie}.`);
    if (nuove) righe.push(`Clip aggiunte: ${nuove}.`);
    if (fuori) righe.push(`Fuori dall'orario del giro: ${fuori}. Correggi l'inizio della ripresa nell'elenco.`);
    if (!scarti.length && S.clip.length - fuori < 2) righe.push("Per creare il video servono almeno due clip sul percorso.");
    avviso(righe.join("\n"), scarti.length > 0 || fuori > 0);
    if (nuove) document.querySelector(".officina").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const due = v => String(v).padStart(2, "0");
  const perCampo = t => { const d = new Date(t * 1000); return `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}T${due(d.getHours())}:${due(d.getMinutes())}:${due(d.getSeconds())}`; };
  function crea(tag, classe, testo) { const e = document.createElement(tag); if (classe) e.className = classe; if (testo !== undefined) e.textContent = testo; return e; }
  function campo(etichetta, tipo, attr, valore, cambia) {
    const l = crea("label", "", etichetta), i = crea("input"); i.type = tipo; Object.assign(i, attr); i.value = valore;
    i.addEventListener("change", () => { cambia(i); aggiornaClip(); }); l.append(i); return l;
  }

  function aggiornaClip() {
    if (!S.dati) return;
    const T = S.traccia, el = $("elenco-clip");
    if (!T) { $("clip-stato").textContent = "Questo GPX non ha gli orari: senza non posso collocare le clip. Esporta il GPX originale dell'attività."; $("btn-clip").classList.add("pieno"); $("crea-video").disabled = true; el.replaceChildren(); return; }
    if (!leggo) $("btn-clip").classList.remove("pieno");
    Video.colloca(S.clip, T, S.scarto);
    S.clip.forEach((c, i) => c.n = i + 1);
    let lista = [], errore = "";
    try { lista = Video.tratti(S.clip, T, S.privacy).lista; } catch (e) { errore = e.message; }
    let v = -1;
    const righe = [];
    for (const c of S.clip) {
      if (c.ok) {
        const s = lista[v++];
        if (v > 0) righe.push(crea("li", "tratto", s ? `Animazione sulla mappa: ${num((s.a - s.da) / 1000, 1)} km` : "Clip vicine: si passa senza animazione"));
      }
      const li = crea("li", c.ok ? "" : "senza"), mini = crea("div", "mini"), im = crea("img"); im.src = c.mini; im.alt = "";
      mini.append(im, crea("span", "num", c.n));
      const info = crea("div"); info.append(crea("b", "", c.nome));
      info.append(c.ok ? crea("span", "dove", `km ${num(c.d0 / 1000, 1)} · ${new Date((c.t + c.da) * 1000).toLocaleTimeString("it-IT")} · ${num(c.a - c.da, 1)} s`) : crea("span", "fuori", "Esclusa: " + c.motivo));
      const campi = crea("div", "campi");
      const parte = crea("span");
      campi.append(campo("Inizio ripresa", "datetime-local", { step: 1 }, perCampo(c.t ?? T.t[0]), i => { const t = new Date(i.value).getTime() / 1000; c.manuale = Number.isFinite(t) ? t : null; }), parte);
      parte.append(
        campo("Usa da (s)", "number", { min: 0, step: .5 }, +c.da.toFixed(1), i => { c.da = Math.min(Math.max(0, i.valueAsNumber || 0), Math.max(0, c.a - .5)); }),
        campo("a (s)", "number", { min: 0, step: .5 }, +c.a.toFixed(1), i => { c.a = Math.max(Math.min(c.durata, i.valueAsNumber || c.durata), Math.min(c.durata, c.da + .5)); }));
      const x = crea("button", "togli"); x.append(icona("close")); x.setAttribute("aria-label", "Togli " + c.nome);
      x.addEventListener("click", () => { c.chiudi(); S.clip.splice(S.clip.indexOf(c), 1); aggiornaClip(); });
      li.append(mini, info, x, campi); righe.push(li);
    }
    el.replaceChildren(...righe);
    const buone = S.clip.filter(c => c.ok).length;
    $("clip-stato").textContent = (errore ? errore.charAt(0).toUpperCase() + errore.slice(1) + "." : !S.clip.length ? "Usa i file originali della camera: l'orario serve a trovare il punto del percorso."
      : `${buone} di ${S.clip.length} clip sul percorso.` + (buone < 2 ? " Ne servono almeno due." : ""));
    $("crea-video").disabled = buone < 2 || !!errore || !!lavoro || leggo;
    segni(); disegnaProfilo();
  }

  function progressoVideo(p, testo) {
    const e = $("progresso-video"); e.hidden = p === null;
    if (p !== null) { e.querySelector("i").style.width = p * 100 + "%"; e.querySelector("span").textContent = testo; }
  }
  function togliRisultato() {
    if (urlVideo) URL.revokeObjectURL(urlVideo);
    urlVideo = null; $("video-finale").removeAttribute("src"); $("risultato").hidden = true;
  }
  const uscendo = e => { e.preventDefault(); };
  $("annulla-video").addEventListener("click", () => lavoro && lavoro.abort());
  $("crea-video").addEventListener("click", async () => {
    if (lavoro) return;
    ferma(); togliRisultato();
    lavoro = new AbortController(); addEventListener("beforeunload", uscendo);
    const bloccati = [...document.querySelectorAll(".pannello button, .pannello input, #elenco-clip input, #elenco-clip button")].filter(b => b.id !== "annulla-video" && !b.disabled);
    bloccati.forEach(b => b.disabled = true);
    Scena.pausa(true); $("annulla-video").hidden = false; progressoVideo(0, "Preparo…");
    try {
      await Promise.all(["400 42px", "700 92px"].map(f => document.fonts.load(`${f} "${S.tema.fontTesto}"`)));
      const r = await Video.crea({ clip: S.clip, T: S.traccia, formato: S.formato, durata: S.durata, satellite: S.satellite, rilievo: 1.3, privacy: S.privacy, tema: { ...creaTema(S.seme, true), accento: creaTema(S.seme, true).vivo }, logo: S.logo },
        progressoVideo, lavoro.signal);
      urlVideo = URL.createObjectURL(r.blob);
      $("video-finale").src = urlVideo; $("scarica-video").href = urlVideo; $("scarica-video").download = Esporta.nomeFile(S.titolo, `_${S.formato.replace(":", "x")}.mp4`);
      $("video-info").textContent = `${num(r.durata, 1)} secondi · ${S.formato} · ${num(r.blob.size / 1e6, 1)} MB` + (r.codec === "avc" ? "" : ` · formato ${r.codec.toUpperCase()}: alcuni social potrebbero non accettarlo`);
      $("risultato").hidden = false; $("risultato").scrollIntoView({ block: "center" });
      progressoVideo(1, "Video pronto"); setTimeout(() => lavoro || progressoVideo(null), 2500);
    } catch (e) {
      progressoVideo(0, e.message === Video.ANNULLATO ? "Annullato" : "Errore: " + e.message);
      if (e.message !== Video.ANNULLATO) avviso("Video non creato: " + e.message, true);
      console.error(e);
    } finally {
      lavoro = null; Scena.pausa(false); removeEventListener("beforeunload", uscendo);
      bloccati.forEach(b => b.disabled = false); $("annulla-video").hidden = true;
    }
  });

  window.gpx3d = { S, apriGpx };      // utile per il debug dalla console
}
