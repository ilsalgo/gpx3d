// video.js — legge le clip, le colloca sulla traccia in base all'orario e crea il video finale.
// Tutto nel browser (WebCodecs, tramite mediabunny): i video non vengono inviati a nessun server.
const Video = (() => {
  const FPS = 30, FORMATI = { "9:16": [1080, 1920], "16:9": [1920, 1080] }, MINIMO = 100, HZ = 48000;
  const ANNULLATO = "video annullato";
  let libreria = null;
  const carica = () => libreria || (libreria = import("mediabunny").catch(() => { libreria = null; throw new Error("non riesco a caricare la libreria video"); }));
  const supportato = () => "VideoEncoder" in window && "VideoDecoder" in window;
  // lascia respirare la pagina (setTimeout rallenta troppo quando la scheda è in secondo piano)
  const canale = new MessageChannel(), attese = [];
  canale.port1.onmessage = () => attese.shift()();
  const pausa = () => new Promise(ok => { attese.push(ok); canale.port2.postMessage(0); });

  // ora d'inizio scritta nell'intestazione MP4 (moov/mvhd), in secondi; null se manca
  async function oraMp4(file) {
    const leggi = async (a, n) => new DataView(await file.slice(a, a + n).arrayBuffer());
    async function cerca(tipo, a, fine) {
      while (a + 8 <= fine) {
        const v = await leggi(a, 16); if (v.byteLength < 8) return null;
        let n = v.getUint32(0), testa = 8;
        const t = String.fromCharCode(v.getUint8(4), v.getUint8(5), v.getUint8(6), v.getUint8(7));
        if (n === 1 && v.byteLength >= 16) { n = Number(v.getBigUint64(8)); testa = 16; } else if (n === 0) n = fine - a;
        if (n < testa) return null;
        if (t === tipo) return [a + testa, a + n];
        a += n;
      }
      return null;
    }
    try {
      const moov = await cerca("moov", 0, file.size), mvhd = moov && await cerca("mvhd", ...moov);
      if (!mvhd) return null;
      const v = await leggi(mvhd[0], 12), s = v.getUint8(0) === 1 ? Number(v.getBigUint64(4)) : v.getUint32(4);
      const t = s - 2082844800;                        // dal 1904 al 1970
      return t > 946684800 ? t : null;
    } catch (e) { return null; }
  }

  // orari possibili: nome del file (ora locale), metadati letti come UTC o come ora locale
  async function orari(file) {
    const o = {}, m = file.name.match(/(20\d\d)(\d\d)(\d\d)[_-](\d\d)(\d\d)(\d\d)/);
    if (m) { const d = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]); if (+m[2] <= 12 && +m[4] < 24) o.nome = d.getTime() / 1000; }
    const t = await oraMp4(file);
    if (t !== null) {
      o.utc = t;
      const d = new Date(t * 1000);
      o.locale = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()).getTime() / 1000;
    }
    return o;
  }

  // un decodificatore bloccato non dà errori: meglio smettere di aspettare
  const entro = (p, s, msg) => { let t; return Promise.race([p, new Promise((_, ko) => { t = setTimeout(() => ko(new Error(msg)), s * 1000); })]).finally(() => clearTimeout(t)); };

  async function leggi(file) {
    if (!file.size) throw new Error("il file è vuoto o non è ancora scaricato sul computer: copialo prima in una cartella locale");
    const mb = await carica();
    const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(file) });
    const chiudi = () => input.dispose && input.dispose();
    try {
      let video, audio, durata;
      try {
        await entro((async () => {
          video = await input.getPrimaryVideoTrack(); audio = await input.getPrimaryAudioTrack();
          durata = video && await video.computeDuration();
        })(), 60, "lettura");
      } catch (e) {
        console.error(e);
        throw new Error(e.message === "lettura" ? "la lettura non finisce: se è su Drive o su una scheda SD, copialo prima sul computer" : `formato non riconosciuto (${e.message})`);
      }
      if (!video) throw new Error("non contiene video");
      const tipo = `${(video.codec || "sconosciuto").toUpperCase()} ${video.displayWidth}×${video.displayHeight}`;
      if (!await video.canDecode()) throw new Error(`questo browser non legge video ${tipo}: va convertito in H.264`);
      if (audio && !await audio.canDecode()) audio = null;
      // prima il decodificatore predefinito, poi quello software (su alcuni Chromebook il primo si blocca)
      let mini, dec, guasto;
      for (dec of [undefined, { hardwareAcceleration: "prefer-software" }]) {
        try {
          const sink = new mb.CanvasSink(video, { width: 240, height: 240, fit: "cover", decoderOptions: dec });
          mini = await entro(sink.getCanvas(await video.getFirstTimestamp() + Math.min(durata / 2, .5)), 12, "tempo scaduto");
          if (mini) break;
        } catch (e) { console.error(e); guasto = e; }
      }
      if (!mini && guasto) throw new Error(`il browser non riesce a decodificare il video ${tipo} (${guasto.message})`);
      if (!mini) throw new Error("il file sembra incompleto: nessun fotogramma leggibile");
      return { file, nome: file.name, video, audio, durata, da: 0, a: durata, manuale: null, orari: await orari(file),
        mini: mini.canvas.toDataURL("image/jpeg", .8), dec, chiudi };
    } catch (e) { chiudi(); throw e; }
  }

  // sceglie per tutte le clip la fonte dell'orario che ne colloca di più, poi le ordina
  function colloca(clip, T, scarto) {
    const t0 = T.t[0], t1 = T.t[T.t.length - 1], dentro = (t, c) => t + c.durata > t0 && t < t1;
    let fonte = "nome", punti = -1;
    for (const f of ["nome", "utc", "locale"]) {
      const p = clip.filter(c => f in c.orari && dentro(c.orari[f] + scarto, c)).length;
      if (p > punti) { punti = p; fonte = f; }
    }
    for (const c of clip) {
      const o = c.orari, base = o[fonte] ?? o.nome ?? o.utc;
      c.t = c.manuale !== null ? c.manuale : base === undefined ? null : base + scarto;
      c.ok = c.t !== null && c.t + c.a > t0 && c.t + c.da < t1;
      if (c.ok) { c.d0 = Mappa.aTempo(T, c.t + c.da); c.d1 = Mappa.aTempo(T, c.t + c.a); }
      c.motivo = c.t === null ? "orario mancante: scrivilo qui sotto" : c.ok ? "" : "fuori dall'orario del giro";
    }
    clip.sort((a, b) => (a.t ?? 1e12) - (b.t ?? 1e12));
  }

  // tratti da animare tra le clip collocate; null dove le clip sono troppo vicine
  function tratti(clip, T, privacy) {
    const vis = Mappa.visibili(T, privacy);
    if (!vis.includes(1)) throw new Error("la zona nascosta copre tutta la traccia: riducila");
    const buone = clip.filter(c => c.ok);
    return { vis, buone, lista: buone.slice(1).map((B, i) => {
      const da = Mappa.limita(T, vis, buone[i].d1), a = Mappa.limita(T, vis, B.d0);
      return a - da >= MINIMO ? { da, a } : null;
    }) };
  }

  // o: { clip, T, scarto, formato, durata, satellite, rilievo, privacy, tema, logo }
  async function crea(o, onProg, segnale) {
    const controlla = () => { if (segnale.aborted) throw new Error(ANNULLATO); };
    const mb = await carica(), [w, h] = FORMATI[o.formato], { vis, buone, lista } = tratti(o.clip, o.T, o.privacy);
    if (buone.length < 2) throw new Error("servono almeno due clip girate durante il giro");
    const codec = await mb.getFirstEncodableVideoCodec(["avc", "vp9", "av1"], { width: w, height: h, bitrate: 12e6 });
    if (!codec) throw new Error("questo browser non riesce a creare video: prova con Chrome o Edge aggiornati");
    if (!await mb.canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: HZ, bitrate: 192000 })) (await import("mediabunny-aac")).registerAacEncoder();

    const tela = document.createElement("canvas"); tela.width = w; tela.height = h;
    const ctx = tela.getContext("2d", { alpha: false });
    const uscita = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target: new mb.BufferTarget() });
    const sv = new mb.CanvasSource(tela, { codec, bitrate: 12e6, keyFrameInterval: 2 });
    const sa = new mb.AudioBufferSource({ codec: "aac", bitrate: 192000 });
    uscita.addVideoTrack(sv, { frameRate: FPS }); uscita.addAudioTrack(sa);
    const pittore = lista.some(Boolean) ? Mappa.crea(w, h) : null;
    const quanti = c => Math.max(1, Math.round((c.a - c.da) * FPS)), nT = Math.round(o.durata * FPS);
    const totale = buone.reduce((s, c) => s + quanti(c), 0) + lista.filter(Boolean).length * nT;
    let k = 0;                                          // fotogrammi scritti
    const sinks = new Map(buone.map(c => [c, new mb.CanvasSink(c.video, { width: w, height: h, fit: "cover", poolSize: 3, decoderOptions: c.dec })]));
    const inizi = new Map(await Promise.all(buone.map(async c => [c, await c.video.getFirstTimestamp()])));

    async function scrivi(testo) {
      controlla();
      await sv.add(k / FPS, 1 / FPS); k++;
      if (k % 5 === 0) { onProg(k / totale, testo); await pausa(); }
    }
    async function fermo(c, t) {
      const f = await sinks.get(c).getCanvas(inizi.get(c) + t), q = document.createElement("canvas");
      q.width = w; q.height = h;
      if (f) q.getContext("2d").drawImage(f.canvas, 0, 0);
      return q;
    }
    // audio a blocchi di 10 s, portato a 48 kHz stereo e con attacco e stacco morbidi
    async function suono(c, n) {
      const durata = n / FPS, sink = c.audio && new mb.AudioBufferSink(c.audio), BL = 10, f = Math.min(.12, durata / 4);
      for (let da = 0; da < durata - 1e-6; da += BL) {
        controlla();
        const lung = Math.min(BL, durata - da), off = new OfflineAudioContext(2, Math.round(lung * HZ), HZ);
        if (sink) {
          const g = off.createGain(); g.connect(off.destination);
          const a = inizi.get(c) + c.da + da;
          if (da === 0) { g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(1, f); }
          if (da + lung >= durata - 1e-6) { const s = Math.max(da === 0 ? f : 0, lung - f); g.gain.setValueAtTime(1, s); g.gain.linearRampToValueAtTime(0, lung); }
          for await (const b of sink.buffers(a, a + lung)) {
            const s = off.createBufferSource(); s.buffer = b.buffer; s.connect(g);
            const q = b.timestamp - a; s.start(Math.max(0, q), Math.max(0, -q));
          }
        }
        await sa.add(await off.startRendering());
      }
    }

    try {
      await uscita.start();
      for (let i = 0; i < buone.length; i++) {
        const c = buone[i], n = quanti(c), t0 = inizi.get(c) + c.da, testo = `Clip ${i + 1} di ${buone.length}`;
        const tempi = Array.from({ length: n }, (_, j) => t0 + (j + .25) / FPS);
        for await (const f of sinks.get(c).canvasesAtTimestamps(tempi)) {
          if (f) ctx.drawImage(f.canvas, 0, 0);
          await scrivi(testo);
        }
        await suono(c, n);
        const seg = lista[i];
        if (!seg) continue;
        const B = buone[i + 1], nome = `Mappa ${i + 1} di ${lista.length}`;
        onProg(k / totale, nome + ": scarico le mappe");
        const m = await pittore.tratto({ T: o.T, vis, ...seg, durata: o.durata, fps: FPS, tema: o.tema, satellite: o.satellite, rilievo: o.rilievo, logo: o.logo,
          fermoA: await fermo(c, Math.max(c.da, c.a - 1.5 / FPS)), fermoB: await fermo(B, B.da + .25 / FPS), controlla },
          p => onProg(k / totale, `${nome}: scarico le mappe ${Math.round(p * 100)}%`));
        try { for (let j = 0; j < m.n; j++) { m.disegna(ctx, j); await scrivi(nome); } } finally { m.chiudi(); }
        await sa.add(new AudioBuffer({ length: Math.round(m.n / FPS * HZ), numberOfChannels: 2, sampleRate: HZ }));
      }
      onProg(1, "Chiudo il file…");
      await uscita.finalize();
      return { blob: new Blob([uscita.target.buffer], { type: "video/mp4" }), durata: k / FPS, codec };
    } catch (e) {
      if (uscita.state === "started") await uscita.cancel().catch(() => {});
      throw e;
    } finally { if (pittore) pittore.chiudi(); }
  }

  return { FORMATI, ANNULLATO, supportato, leggi, colloca, tratti, crea };
})();
