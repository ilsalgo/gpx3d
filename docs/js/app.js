// app.js — collega pannello, vista 3D, profilo ed esportazioni
{
  const $ = id => document.getElementById(id);
  const { num, hms, gradiente, profilo } = Disegno;
  const S = {                         // stato della pagina
    dati: null, terreno: null, titolo: "", tema: TEMI.ciano, nomeTema: "ciano", colore: "quota",
    ex: 2.5, usaTerreno: true, foto: [], segni: [], note: "", logo: null, figure: [], dataTesto: "",
    mostraData: true, mostraSalite: true,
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

  // ---------- tema
  function applicaTema() {
    const T = S.tema, st = document.documentElement.style;
    const set = (k, v) => st.setProperty(k, v);
    set("--bg", T.sfondo); set("--pan", T.pannello); set("--line", T.griglia); set("--ink", T.testo);
    set("--mut", T.tenue); set("--acc", T.accento); set("--alone", T.alone);
    set("--grad", `linear-gradient(100deg,${T.gradiente.join(",")})`);
    set("--ft", `"${T.fontTitoli}"`); set("--fb", `"${T.fontTesto}"`);
  }
  applicaTema();

  // ---------- caricamento GPX
  async function apriGpx(file) {
    if (!file) return;
    try {
      const g = GPX.leggi(await file.text(), file.name);
      S.dati = GPX.elabora(g);
      S.titolo = g.nome; $("titolo").value = g.nome;
      S.dataTesto = g.inizio ? new Date(g.inizio * 1000).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
        + " · partenza alle " + new Date(g.inizio * 1000).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }) : "";
      S.terreno = null;
      for (const f of S.foto) f.pos = Foto.posiziona(f, S.dati);   // nuova traccia: riposiziona le foto
      riordinaFoto();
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
    if (gpx) apriGpx(gpx); else if (imgs.length && S.dati) aggiungiFoto(imgs);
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
  function ferma() { if (anim) cancelAnimationFrame(anim); anim = null; $("play").textContent = "▶ Riproduci"; }
  $("play").addEventListener("click", () => {
    if (anim) return ferma();
    const r = S.dati.r; let i = Scena.indice >= r.N - 1 ? 0 : Scena.indice, ultimo = performance.now();
    $("play").textContent = "❚❚ Pausa";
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
  segmenti("seg-tema", v => { S.nomeTema = v; S.tema = TEMI[v]; applicaTema(); aggiorna(); });
  segmenti("seg-colore", v => { S.colore = v; aggiorna(); });
  $("rilievo").addEventListener("input", e => { S.ex = +e.target.value; $("rilievo-v").textContent = "×" + num(S.ex, 1).replace(",0", ""); });
  $("rilievo").addEventListener("change", () => aggiorna());
  $("terreno").addEventListener("change", e => { S.usaTerreno = e.target.checked; aggiorna(true); });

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
    S.segni = S.foto.filter(f => f.pos.idx !== null).map(f => ({ idx: f.pos.idx, n: f.n }));
    for (const f of S.foto) {
      const p = f.pos, r = S.dati.r;
      f.didascalia = p.idx === null ? p.motivo.charAt(0).toUpperCase() + p.motivo.slice(1)
        : `km ${num(r.d[p.idx], 1)} · ${num(r.z[p.idx])} m` + (p.modo === "ora" ? " · posizione stimata dall'ora" : "");
    }
    Scena.segnaposti(S.segni);
    $("galleria").replaceChildren(...S.foto.map(f => {
      const fig = document.createElement("figure");
      fig.className = "miniatura" + (f.pos.idx === null ? " senza" : "");
      const im = document.createElement("img"); im.src = f.url; im.alt = `Foto ${f.n}`;
      const nn = document.createElement("span"); nn.className = "num"; nn.textContent = f.n;
      const x = document.createElement("button"); x.className = "togli"; x.textContent = "×"; x.setAttribute("aria-label", `Togli la foto ${f.n}`);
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

  window.gpx3d = { S, apriGpx };      // utile per il debug dalla console
}
