// scena.js — vista 3D con three.js
const Scena = (() => {
  let R3, scene, cam, ctl, canvas;
  let gruppo = null, cur, pin, stato = null, ci = 0, K = 1, Zf = v => v, zTraccia = null;

  function init(cv) {
    canvas = cv;
    R3 = new THREE.WebGLRenderer({ canvas: cv, antialias: true, preserveDrawingBuffer: true });
    R3.setPixelRatio(Math.min(devicePixelRatio, 2));
    scene = new THREE.Scene();
    cam = new THREE.PerspectiveCamera(40, 1, 0.5, 4000);
    ctl = new THREE.OrbitControls(cam, cv);
    ctl.enableDamping = true; ctl.maxPolarAngle = Math.PI * 0.49; ctl.minDistance = 20; ctl.maxDistance = 900;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x203040, 0.9));
    const dl = new THREE.DirectionalLight(0xffffff, 0.75); dl.position.set(-1, 1.4, 0.6); scene.add(dl);
    cur = new THREE.Mesh(new THREE.SphereGeometry(1.6, 24, 16), new THREE.MeshLambertMaterial({ color: 0xffffff }));
    pin = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 1, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    scene.add(cur, pin);
    new ResizeObserver(dimensiona).observe(cv);
    const loop = () => { ctl.update(); R3.render(scene, cam); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  function dimensiona() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    R3.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
  }

  function valori(r, colore, tema) {
    if (colore === "pendenza") return { v: i => (r.slope[i] + 12) / 24, scala: SCALE_FISSE.pendenza, lo: "−12%", hi: "+12%" };
    if (colore === "fc") {
      const s = [...r.hr].sort((a, b) => a - b), lo = s[Math.floor(s.length * 0.02)], hi = s[s.length - 1];
      return { v: i => (r.hr[i] - lo) / (hi - lo || 1), scala: SCALE_FISSE.fc, lo: Math.round(lo) + " bpm", hi: Math.round(hi) + " bpm" };
    }
    let lo = Infinity, hi = -Infinity;
    for (const z of r.z) { if (z < lo) lo = z; if (z > hi) hi = z; }
    return { v: i => (r.z[i] - lo) / (hi - lo || 1), scala: tema.scalaQuota, lo: Math.round(lo) + " m", hi: Math.round(hi) + " m" };
  }

  // s = { r, terreno, tema, colore, ex }
  function imposta(s, reinquadra) {
    stato = s;
    const { r, terreno: T, tema, ex } = s;
    if (gruppo) { scene.remove(gruppo); gruppo.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
    gruppo = new THREE.Group(); scene.add(gruppo);
    scene.background = new THREE.Color(tema.sfondo);
    scene.fog = new THREE.Fog(tema.sfondo, 500, 1100);

    let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
    for (let i = 0; i < r.N; i++) {
      xmin = Math.min(xmin, r.x[i]); xmax = Math.max(xmax, r.x[i]);
      ymin = Math.min(ymin, r.y[i]); ymax = Math.max(ymax, r.y[i]);
    }
    if (T) { xmin = T.xmin; xmax = T.xmax; ymin = T.ymin; ymax = T.ymax; }
    K = 200 / Math.max(xmax - xmin, ymax - ymin);
    const cx = (xmin + xmax) / 2, cy = (ymin + ymax) / 2;
    zTraccia = T ? Array.from(r.x, (x, i) => T.campiona(x, r.y[i]) + 6) : Array.from(r.z);
    const zBase = T ? T.zmin : 0;
    Zf = z => (z - zBase) * K * ex;
    const P = i => new THREE.Vector3((r.x[i] - cx) * K, Zf(zTraccia[i]), -(r.y[i] - cy) * K);
    s.P = P;
    const col = valori(r, s.colore, tema);
    s.legenda = col;

    if (T) {
      const g = new THREE.BufferGeometry(), { nx, ny, gz } = T;
      const pos = new Float32Array(nx * ny * 3), cl = new Float32Array(nx * ny * 3), idx = [];
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        const x = T.xmin + (T.xmax - T.xmin) * i / (nx - 1), y = T.ymin + (T.ymax - T.ymin) * j / (ny - 1);
        pos.set([(x - cx) * K, Zf(gz[k]), -(y - cy) * K], k * 3);
        cl.set(colScala(tema.terreno, (gz[k] - T.zmin) / (T.zmax - T.zmin || 1)), k * 3);
        if (i < nx - 1 && j < ny - 1) idx.push(k, k + 1, k + nx, k + 1, k + nx + 1, k + nx);
      }
      g.setIndex(idx);
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.BufferAttribute(cl, 3));
      g.computeVertexNormals();
      gruppo.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    } else {
      const grid = new THREE.GridHelper(260, 26, new THREE.Color(tema.griglia), new THREE.Color(tema.griglia));
      grid.position.y = -0.05; gruppo.add(grid);
      const g = new THREE.BufferGeometry(), pos = new Float32Array(r.N * 6), cl = new Float32Array(r.N * 6), idx = [];
      for (let i = 0; i < r.N; i++) {
        const p = P(i), c = colScala(col.scala, col.v(i));
        pos.set([p.x, p.y, p.z, p.x, 0, p.z], i * 6);
        cl.set([...c, c[0] * .3, c[1] * .3, c[2] * .3], i * 6);
        if (i < r.N - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      g.setIndex(idx);
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.BufferAttribute(cl, 3));
      gruppo.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: .55, depthWrite: false })));
    }

    // la traccia: tubo colorato
    const curva = new THREE.CatmullRomCurve3(Array.from({ length: r.N }, (_, i) => P(i)));
    const rad = 6, tg = new THREE.TubeGeometry(curva, r.N - 1, T ? 0.55 : 0.4, rad, false);
    const tc = new Float32Array(tg.attributes.position.count * 3);
    for (let i = 0; i < r.N; i++) {
      const c = colScala(col.scala, col.v(i));
      for (let k = 0; k <= rad; k++) tc.set(c, (i * (rad + 1) + k) * 3);
    }
    tg.setAttribute("color", new THREE.BufferAttribute(tc, 3));
    gruppo.add(new THREE.Mesh(tg, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x222222 })));
    const start = new THREE.Mesh(new THREE.SphereGeometry(1.2, 20, 14), new THREE.MeshLambertMaterial({ color: 0xffffff }));
    start.position.copy(P(0)); gruppo.add(start);

    cur.material.color.set(tema.accento); pin.material.color.set(tema.accento);
    if (reinquadra) inquadra();
    vaiA(Math.min(ci, r.N - 1));
  }

  function inquadra() { cam.position.set(-95, 125, 170); ctl.target.set(0, 5, 0); ctl.update(); }

  function vaiA(i) {
    if (!stato) return;
    ci = Math.max(0, Math.min(stato.r.N - 1, Math.round(i)));
    const p = stato.P(ci);
    cur.position.copy(p);
    pin.scale.y = Math.max(p.y, 0.01); pin.position.set(p.x, p.y / 2, p.z);
  }

  // rende la scena a una dimensione data e restituisce una copia su canvas 2D
  function istantanea(w, h, angolo = null) {
    const vecchio = { pos: cam.position.clone(), asp: cam.aspect, pr: R3.getPixelRatio() };
    // formati più stretti della vista (es. GIF quadrata): allontana la camera per non tagliare la traccia
    const allontana = Math.max(1, (vecchio.asp / (w / h)) ** 0.6);
    cam.position.sub(ctl.target).multiplyScalar(allontana).add(ctl.target);
    if (angolo !== null) {               // orbita attorno al centro (per la GIF)
      const t = ctl.target, dx = cam.position.x - t.x, dz = cam.position.z - t.z;
      const raggio = Math.hypot(dx, dz), a0 = Math.atan2(dz, dx);
      cam.position.set(t.x + raggio * Math.cos(a0 + angolo), cam.position.y, t.z + raggio * Math.sin(a0 + angolo));
      cam.lookAt(t);
    }
    R3.setPixelRatio(1); R3.setSize(w, h, false);
    cam.aspect = w / h; cam.updateProjectionMatrix();
    R3.render(scene, cam);
    const out = document.createElement("canvas"); out.width = w; out.height = h;
    out.getContext("2d").drawImage(R3.domElement, 0, 0);
    cam.position.copy(vecchio.pos); cam.lookAt(ctl.target);
    R3.setPixelRatio(vecchio.pr); dimensiona();
    return out;
  }

  return { init, imposta, vaiA, istantanea, inquadra, get indice() { return ci; } };
})();
