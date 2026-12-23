#!/usr/bin/env python3
"""
transizioni.py - Transizioni animate su mappa 3D tra gli spezzoni video di un'uscita.

Colloca ogni clip sulla traccia GPX in base all'orario e, tra una clip e la
successiva, crea un MP4 in cui la mappa 3D percorre il tratto fatto nel frattempo.

Dipendenze:  pip install numpy pillow requests playwright
             playwright install chromium
             ffmpeg (sudo apt install ffmpeg)

Esempi:
  python3 transizioni.py giro.gpx clip/ --controlla       # mostra solo dove cade ogni clip
  python3 transizioni.py giro.gpx clip/ --anteprima       # prova veloce a bassa risoluzione
  python3 transizioni.py giro.gpx clip/ --monta           # transizioni + video finale unito
  python3 transizioni.py giro.gpx a.mp4 b.mp4 --scarto -4 # orologio della camera avanti di 4 s
  python3 transizioni.py giro.gpx clip/ --mappa tema --tema terra
"""
import argparse, base64, heapq, io, json, math, os, re, shutil, subprocess, sys, tempfile, time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo
import numpy as np

QUI = Path(__file__).resolve().parent
DOCS = QUI.parent / "docs"
CACHE = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / "gpx3d"
R = 6371000.0
FOV = 45.0
MAX_TILE = 420                 # tessere di mappa per transizione
ZOOM_MAX, ZOOM_QUOTE = 17, 14
VICINO = 480.0                 # distanza della camera (m) a inizio e fine transizione
FORMATI = {"verticale": (1080, 1920), "orizzontale": (1920, 1080), "quadrato": (1080, 1080), "4:5": (1080, 1350)}
VIDEO = {".mp4", ".mov", ".m4v", ".mkv"}
URL_QUOTE = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
URL_SAT = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
TEMI = {                       # gli stessi colori di gpx3d.py
    "ciano": dict(sfondo="#06141c", accento="#22d3ee", terreno=[(0, "#0a1f2a"), (.5, "#173847"), (1, "#4d7a88")]),
    "terra": dict(sfondo="#16241f", accento="#e0702b", terreno=[(0, "#1d2b23"), (.5, "#3b4839"), (1, "#857b66")]),
}


def esci(msg):
    raise SystemExit("Errore: " + msg)


# ---------------------------------------------------------------- traccia
def leggi_gpx(path):
    try:
        root = ET.parse(path).getroot()
    except (OSError, ET.ParseError) as e:
        esci(f"non riesco a leggere {path}: {e}")
    righe = []
    for p in root.iter():
        if p.tag.split("}")[-1] != "trkpt":
            continue
        ele = tm = None
        for c in p:
            tag = c.tag.split("}")[-1]
            if tag == "ele" and c.text: ele = float(c.text)
            elif tag == "time" and c.text:
                d = datetime.fromisoformat(c.text.strip().replace("Z", "+00:00"))
                tm = (d if d.tzinfo else d.replace(tzinfo=timezone.utc)).timestamp()
        if tm is not None:
            righe.append((tm, float(p.get("lat")), float(p.get("lon")), np.nan if ele is None else ele))
    if len(righe) < 2:
        esci("il GPX non contiene punti con l'orario. Da Strava usa «Esporta GPX» sulla tua attività.")
    a = np.array(sorted(righe, key=lambda r: r[0]))
    a = a[np.r_[True, np.diff(a[:, 0]) > 0]]
    t, lat, lon, ele = a.T
    if np.isnan(ele).any():
        ok = ~np.isnan(ele)
        ele = np.interp(t, t[ok], ele[ok]) if ok.any() else np.zeros_like(t)
    return Traccia(t, lat, lon, ele)


def smussa(a, k):
    if k < 1: return a
    return np.convolve(np.pad(a, k, mode="edge"), np.ones(2 * k + 1) / (2 * k + 1), "valid")


class Traccia:
    def __init__(s, t, lat, lon, ele):
        s.t, s.lat, s.lon = t, lat, lon
        s.la0, s.lo0 = float(lat.mean()), float(lon.mean())
        s.x, s.y = s.metri(lat, lon)
        s.d = np.r_[0, np.cumsum(np.hypot(np.diff(s.x), np.diff(s.y)))]
        # quota smussata a passo costante di 10 m, per dislivelli realistici
        s.g = np.arange(0, s.d[-1] + 10, 10.0)
        q = smussa(np.interp(s.g, s.d, ele), 6)
        dq = np.diff(q, prepend=q[0])
        s.su, s.giu = np.cumsum(np.clip(dq, 0, None)), np.cumsum(np.clip(-dq, 0, None))

    def metri(s, lat, lon):
        return (np.radians(np.asarray(lon) - s.lo0) * R * math.cos(math.radians(s.la0)),
                np.radians(np.asarray(lat) - s.la0) * R)

    def gradi(s, x, y):
        return (s.la0 + np.degrees(np.asarray(y) / R),
                s.lo0 + np.degrees(np.asarray(x) / (R * math.cos(math.radians(s.la0)))))

    def a_distanza(s, d):
        return np.interp(d, s.d, s.x), np.interp(d, s.d, s.y)

    def nascondi(s, raggio):
        """Punti visibili: esclude quelli entro `raggio` metri da partenza e arrivo."""
        vis = np.ones(len(s.t), bool)
        if raggio > 0:
            for i in (0, -1):
                vis &= np.hypot(s.x - s.x[i], s.y - s.y[i]) > raggio
        if not vis.any():
            esci("la zona di privacy copre tutta la traccia: riducila con --privacy")
        return vis


# ---------------------------------------------------------------- clip
def esegui(cmd, **k):
    p = subprocess.run([str(c) for c in cmd], capture_output=True, **k)
    if p.returncode:
        esci(f"{cmd[0]} non riuscito:\n" + p.stderr.decode(errors="replace")[-1500:])
    return p.stdout


def leggi_clip(path, fuso):
    info = json.loads(esegui(["ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", path]))
    if not any(s["codec_type"] == "video" for s in info["streams"]):
        esci(f"{path.name} non contiene video")
    c = dict(path=path, durata=float(info["format"]["duration"]),
             audio=any(s["codec_type"] == "audio" for s in info["streams"]), orari={})
    m = re.search(r"(20\d{6})_(\d{6})", path.name)          # VID_20261220_103105_00_012.mp4: ora locale
    if m:
        try:
            c["orari"]["nome del file"] = datetime.strptime(m[1] + m[2], "%Y%m%d%H%M%S").replace(tzinfo=fuso).timestamp()
        except ValueError:
            pass
    ct = info["format"].get("tags", {}).get("creation_time") or next(
        (s["tags"]["creation_time"] for s in info["streams"] if "creation_time" in s.get("tags", {})), None)
    if ct:
        d = datetime.fromisoformat(ct.replace("Z", "+00:00"))
        if d.year > 2000:
            c["orari"]["metadati (UTC)"] = (d if d.tzinfo else d.replace(tzinfo=timezone.utc)).timestamp()
            c["orari"]["metadati (ora locale)"] = d.replace(tzinfo=fuso).timestamp()
    return c


def assegna_orari(clip, tr, scarto, manuali, fuso, fonte=None):
    """Sceglie per tutte le clip la fonte dell'orario che ne colloca di più sulla traccia."""
    dentro = lambda t, dur: t + scarto + dur > tr.t[0] and t + scarto < tr.t[-1]
    fonti = ["nome del file", "metadati (UTC)", "metadati (ora locale)"]
    if fonte is None:
        fonte = max(fonti, key=lambda f: sum(f in c["orari"] and dentro(c["orari"][f], c["durata"]) for c in clip))
    for c in clip:
        if c["path"].name in manuali:
            d = datetime.fromisoformat(manuali[c["path"].name])
            c["t0"], c["fonte"] = (d if d.tzinfo else d.replace(tzinfo=fuso)).timestamp(), "manuale"
        else:
            f = fonte if fonte in c["orari"] else next(iter(c["orari"]), None)
            c["t0"], c["fonte"] = (c["orari"][f] + scarto, f) if f else (None, "assente")
        c["ok"] = c["t0"] is not None and c["t0"] + c["durata"] > tr.t[0] and c["t0"] < tr.t[-1]
        if c["ok"]:
            c["d0"], c["d1"] = np.interp([c["t0"], c["t0"] + c["durata"]], tr.t, tr.d)
    return sorted(clip, key=lambda c: (c["t0"] is None, c["t0"] or 0))


def tabella(clip, tr, fuso):
    ora = lambda t: datetime.fromtimestamp(t, fuso).strftime("%d/%m %H:%M:%S")
    print(f"\nAttività: {ora(tr.t[0])} → {ora(tr.t[-1])}, {tr.d[-1] / 1000:.1f} km\n")
    larg = max(len(c["path"].name) for c in clip)
    for c in clip:
        n = c["path"].name.ljust(larg)
        if not c["ok"]:
            quando = ora(c["t0"]) if c["t0"] else "orario assente"
            print(f"  ✗ {n}  {quando}  FUORI DALL'ATTIVITÀ ({c['fonte']})")
        else:
            print(f"  ✓ {n}  {ora(c['t0'])}  km {c['d0'] / 1000:6.2f} → {c['d1'] / 1000:6.2f}  ({c['fonte']})")
        o = c["orari"]
        if "nome del file" in o and "metadati (UTC)" in o:
            s = o["metadati (UTC)"] - o["nome del file"]
            s -= round(s / 1800) * 1800                      # ignora il fuso, guarda solo i secondi
            if abs(s) > 2:
                print(f"      nota: nome del file e metadati differiscono di {abs(s):.0f} s")
    print()


# ---------------------------------------------------------------- tessere di mappa
class Tessere:
    def __init__(s, nome, url, est):
        s.nome, s.url, s.est, s.mem = nome, url, est, {}

    def scarica(s, z, x, y):
        """Byte della tessera, oppure None se il servizio non ce l'ha."""
        import requests
        f = CACHE / s.nome / str(z) / str(x) / f"{y}.{s.est}"
        if f.exists():
            return f.read_bytes() or None
        for prova in range(3):
            try:
                r = requests.get(s.url.format(z=z, x=x, y=y), timeout=20, headers={"User-Agent": "gpx3d-transizioni"})
                if r.status_code in (403, 404):
                    return None
                r.raise_for_status()
                f.parent.mkdir(parents=True, exist_ok=True)
                tmp = f.with_suffix(f".{os.getpid()}.tmp"); tmp.write_bytes(r.content); tmp.replace(f)
                return r.content
            except requests.RequestException as e:
                err = e; time.sleep(1 + prova)
        esci(f"mappa non raggiungibile ({s.nome}): {err}")

    def immagine(s, z, x, y):
        """Immagine 256x256; dove manca il dettaglio ingrandisce la tessera superiore."""
        from PIL import Image
        k = (z, x, y)
        if k not in s.mem:
            b = s.scarica(z, x, y)
            if b:
                s.mem[k] = Image.open(io.BytesIO(b)).convert("RGB")
            elif z <= 5:
                esci(f"il servizio {s.nome} non risponde con le mappe di questa zona")
            else:
                q = s.immagine(z - 1, x // 2, y // 2)
                a, b = (x % 2) * 128, (y % 2) * 128
                s.mem[k] = q.crop((a, b, a + 128, b + 128)).resize((256, 256), Image.BILINEAR if s.nome != "quote" else Image.NEAREST)
        return s.mem[k]


def merc(lat, lon, z):
    n = 2.0 ** z
    return (np.asarray(lon) + 180) / 360 * n, (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n


def merc_inv(tx, ty, z):
    n = 2.0 ** z
    return np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * np.asarray(ty) / n)))), np.asarray(tx) / n * 360 - 180


class Quote:
    def __init__(s, tess):
        s.tess, s.arr = tess, {}

    def _tile(s, z, x, y):
        k = (z, x, y)
        if k not in s.arr:
            a = np.asarray(s.tess.immagine(z, x, y), np.float32)
            s.arr[k] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        return s.arr[k]

    def __call__(s, lat, lon, z):
        z = min(z, ZOOM_QUOTE)
        tx, ty = merc(np.ravel(lat), np.ravel(lon), z)
        px, py = tx * 256 - .5, ty * 256 - .5
        j, i = np.floor(px).astype(int), np.floor(py).astype(int)
        a, b = px - j, py - i
        out = np.zeros(len(px))
        for dj, di, w in ((0, 0, (1-a)*(1-b)), (1, 0, a*(1-b)), (0, 1, (1-a)*b), (1, 1, a*b)):
            J, I = j + dj, i + di
            v, X, Y = np.empty(len(px)), J // 256, I // 256
            for x, y in set(zip(X.tolist(), Y.tolist())):
                m = (X == x) & (Y == y)
                v[m] = s._tile(z, x, y)[I[m] - y * 256, J[m] - x * 256]
            out += w * v
        return np.maximum(out, 0).reshape(np.shape(lat))     # il fondale marino resta a quota zero


# ---------------------------------------------------------------- movimento della camera
def dolce(x):
    x = np.clip(x, 0, 1)
    return x * x * x * (x * (6 * x - 15) + 10)


def gauss(a, s):
    k = int(3 * s) + 1
    w = np.exp(-.5 * (np.arange(-k, k + 1) / s) ** 2); w /= w.sum()
    return np.convolve(np.pad(a, k, mode="edge"), w, "valid")


def regia(tr, quote, da, a, n, fps, w, h, rilievo):
    """Posizione di camera, mira e punto per ogni fotogramma (metri locali, z già esagerata)."""
    u = np.linspace(0, 1, n)
    d = da + (a - da) * dolce((u - .1) / .8)
    hx, hy = tr.a_distanza(d)
    px, py = tr.a_distanza(np.linspace(da, a, 400))
    # direzione di vista: lungo lo spostamento; per i giri ad anello lungo l'asse più lungo
    vx, vy = px[-1] - px[0], py[-1] - py[0]
    ampiezza = max(np.ptp(px), np.ptp(py), 1)
    if math.hypot(vx, vy) < .35 * ampiezza:
        _, _, v = np.linalg.svd(np.c_[px - px.mean(), py - py.mean()], full_matrices=False)
        vx, vy = v[0]
    b0 = math.atan2(vy, vx) + (math.radians(55) if w > h else math.radians(12))
    dirx, diry = math.cos(b0), math.sin(b0)
    lungo, largo = px * dirx + py * diry, -px * diry + py * dirx
    tv = math.tan(math.radians(FOV / 2)); th = tv * w / h
    lontano = max(np.ptp(largo) / 2 / th / .72, np.ptp(lungo) * .75 / 2 / tv / .62, VICINO * 1.35)
    onda = dolce(u / .42) * dolce((1 - u) / .42)
    dist = np.exp(np.log(VICINO) + (math.log(lontano) - math.log(VICINO)) * onda)
    cl, ct = (lungo.max() + lungo.min()) / 2, (largo.max() + largo.min()) / 2
    cx, cy = cl * dirx - ct * diry, cl * diry + ct * dirx
    s = fps * .12
    apre = .85 * (dist - VICINO) / (lontano - VICINO)         # si stacca dal punto solo quando l'inquadratura è larga
    mx, my = gauss(hx + (cx - hx) * apre, s), gauss(hy + (cy - hy) * apre, s)
    b = b0 + math.radians(16) * (.5 - u)
    q = lambda x, y, z: quote(*tr.gradi(x, y), z) * rilievo
    mz = gauss(q(mx, my, 13), s * 2)
    alza = np.radians(34 + 14 * onda)
    # se un rilievo copre la vista, la camera si alza
    f = np.linspace(.12, 1, 26)
    for _ in range(18):
        X = mx[:, None] - np.outer(dist * np.cos(alza) * np.cos(b), f)
        Y = my[:, None] - np.outer(dist * np.cos(alza) * np.sin(b), f)
        Z = mz[:, None] + np.outer(dist * np.sin(alza), f)
        coperto = (Z < q(X, Y, 13) + 25).any(1) & (alza < math.radians(80))
        if not coperto.any(): break
        alza[coperto] += math.radians(3)
    k = max(1, int(fps * .25))
    alza = gauss(np.pad(alza, k, mode="edge")[np.arange(n)[:, None] + np.arange(2 * k + 1)].max(1), k / 2)
    cam = np.c_[mx - dist * np.cos(alza) * np.cos(b), my - dist * np.cos(alza) * np.sin(b), mz + dist * np.sin(alza)]
    return dict(d=d, cam=cam, mira=np.c_[mx, my, mz], testa=np.c_[hx, hy, q(hx, hy, 14) + 4], lontano=lontano)


def scegli_tessere(tr, quote, reg, w, h, rilievo, nebbia, zmax):
    """Tessere più dettagliate dove la camera passa vicino, più grandi in lontananza."""
    passi = np.unique(np.linspace(0, len(reg["cam"]) - 1, 28).astype(int))
    C, M = reg["cam"][passi], reg["mira"][passi]
    F = M - C; F /= np.linalg.norm(F, axis=1)[:, None]
    D = np.cross(F, [0, 0, 1.]); D /= np.linalg.norm(D, axis=1)[:, None]
    U = np.cross(D, F)
    tv = math.tan(math.radians(FOV / 2)); th = tv * w / h
    foc = h / 2 / tv

    def peso(z, x, y):
        lat, lon = merc_inv(x + .5, y + .5, z)
        cx, cy = tr.metri(lat, lon)
        lato = 2 * math.pi * R * math.cos(math.radians(float(lat))) / 2 ** z
        c = np.array([cx, cy, float(quote(np.array([lat]), np.array([lon]), min(z, 12))[0]) * rilievo])
        v = c - C; r = lato * .85
        p = (v * F).sum(1)
        vis = (p > -r) & (abs((v * D).sum(1)) < np.maximum(p, 0) * th * 1.1 + r * 1.3) \
            & (abs((v * U).sum(1)) < np.maximum(p, 0) * tv * 1.1 + r * 1.3)
        dd = np.linalg.norm(v, axis=1)
        vis &= dd - r < nebbia
        if not vis.any(): return 0
        return lato / max(dd[vis].min() - lato * .6, lato * .12, 60) * foc

    z0 = max(6, min(13, int(math.log2(2 * math.pi * R * math.cos(math.radians(tr.la0)) / (nebbia / 2)))))
    lim = lambda i: (min(C[:, i].min(), M[:, i].min()) - nebbia, max(C[:, i].max(), M[:, i].max()) + nebbia)
    (x0, x1), (y0, y1) = lim(0), lim(1)
    la, lo = tr.gradi([x0, x1], [y1, y0])
    a, b = merc(la, lo, z0)
    coda = []
    for x in range(int(a[0]), int(a[1]) + 1):
        for y in range(int(b[0]), int(b[1]) + 1):
            p = peso(z0, x, y)
            if p: heapq.heappush(coda, (-p, z0, x, y))
    finite = []
    while coda and len(coda) + len(finite) < MAX_TILE:
        p, z, x, y = heapq.heappop(coda)
        if -p < 640 or z >= zmax:
            finite.append((z, x, y)); continue
        for dx in (0, 1):
            for dy in (0, 1):
                q = peso(z + 1, 2 * x + dx, 2 * y + dy)
                if q: heapq.heappush(coda, (-q, z + 1, 2 * x + dx, 2 * y + dy))
    return finite + [c[1:] for c in coda]


G = 24                                                       # celle per lato di ogni tessera


def griglia():
    """Indici e uv comuni: griglia (G+1)² più un bordo verso il basso che chiude le fessure."""
    m = G + 1; idx = []
    for j in range(G):
        for i in range(G):
            k = j * m + i; idx += [k, k + m, k + 1, k + 1, k + m, k + m + 1]
    giro = [i for i in range(m)] + [j * m + G for j in range(1, m)] + [G * m + i for i in range(G - 1, -1, -1)] + [j * m for j in range(G - 1, 0, -1)]
    for a in range(len(giro)):
        b = (a + 1) % len(giro)
        idx += [giro[a], giro[b], m * m + a, giro[b], m * m + b, m * m + a]
    j, i = np.divmod(np.arange(m * m), m)
    uv = np.c_[i / G, 1 - j / G]
    return idx, np.r_[uv, uv[giro]], giro


def rgb(c):
    return np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)]) / 255


def b64(a):
    return base64.b64encode(np.asarray(a, "<f4").tobytes()).decode()


def costruisci_tessera(k, tr, quote, sat, rilievo, giro, colori):
    z, x, y = k
    jj, ii = np.mgrid[-1:G + 2, -1:G + 2]
    lat, lon = merc_inv(x + ii / G, y + jj / G, z)
    X, Y = tr.metri(lat, lon)
    H = quote(lat, lon, max(z + 1, 11)); Z = H * rilievo
    lato = X[1, -2] - X[1, 1]
    dx = (Z[1:-1, 2:] - Z[1:-1, :-2]) / (2 * lato / G); dy = (Z[:-2, 1:-1] - Z[2:, 1:-1]) / (2 * lato / G)
    N = np.stack([-dx, np.ones_like(dx), dy], -1); N /= np.linalg.norm(N, axis=-1, keepdims=True)
    P = np.stack([X, Z, -Y], -1)[1:-1, 1:-1].reshape(-1, 3)
    N = N.reshape(-1, 3)
    bordo = P[giro].copy(); bordo[:, 1] -= lato * .08 + 5
    t = dict(pos=b64(np.r_[P, bordo]), nor=b64(np.r_[N, N[giro]]))
    if sat:
        b = io.BytesIO(); sat.immagine(z, x, y).save(b, "JPEG", quality=92)
        t["img"] = "data:image/jpeg;base64," + base64.b64encode(b.getvalue()).decode()
    else:
        qmin, qmax, scala = colori
        f = np.clip((H[1:-1, 1:-1].ravel() - qmin) / max(qmax - qmin, 1), 0, 1)
        col = np.stack([np.interp(f, [s[0] for s in scala], [rgb(s[1])[c] for s in scala]) for c in range(3)], -1)
        t["col"] = b64(np.r_[col, col[giro]])
    return t


# ---------------------------------------------------------------- disegno
def fermo(clip, ultimo, w, h, tmp):
    f = Path(tmp) / f"{'ultimo' if ultimo else 'primo'}.jpg"
    f.unlink(missing_ok=True)
    filtro = f"scale={w}:{h}:force_original_aspect_ratio=increase:flags=lanczos,crop={w}:{h}"
    prima = ["-sseof", "-1"] if ultimo and clip["durata"] > 1 else []
    fine = ["-update", "1"] if ultimo else ["-frames:v", "1"]
    esegui(["ffmpeg", "-y", "-v", "error", *prima, "-i", clip["path"], "-an", "-vf", filtro, "-q:v", "2", *fine, f])
    if not f.exists(): esci(f"non riesco a estrarre un fotogramma da {clip['path'].name}")
    return "data:image/jpeg;base64," + base64.b64encode(f.read_bytes()).decode()


def codifica(fps):
    return ["-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p", "-r", str(fps),
            "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
            "-video_track_timescale", "90000", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2"]


VF_JPEG = "scale=in_range=pc:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709,format=yuv420p,setsar=1"


def transizione(pagina, tr, vis, A, B, da, a, o, w, h, quote, sat, uscita, tmp):
    n = max(8, round(o.durata * o.fps))
    reg = regia(tr, quote, da, a, n, o.fps, w, h, o.rilievo)
    nebbia = max(9000, reg["lontano"] * 5)
    tess = scegli_tessere(tr, quote, reg, w, h, o.rilievo, nebbia, ZOOM_MAX if sat else 15)
    with ThreadPoolExecutor(8) as ex:
        if sat: list(ex.map(lambda k: sat.immagine(*k), tess))
    tema = TEMI[o.tema]
    idx, uv, giro = griglia()
    zz = quote(tr.lat[::max(1, len(tr.lat) // 300)], tr.lon[::max(1, len(tr.lon) // 300)], 12)
    colori = (max(0, zz.min() - 200), zz.max() + 400, tema["terreno"])
    tiles = [costruisci_tessera(k, tr, quote, sat, o.rilievo, giro, colori) for k in tess]
    # linea della traccia, infittita ogni 8 m vicino al tratto
    g = np.unique(np.r_[np.linspace(da, a, int(min(6000, max(50, (a - da) / 8)))), np.arange(0, tr.d[-1], 40), tr.d[-1]])
    lx, ly = tr.a_distanza(g)
    lz = quote(*tr.gradi(lx, ly), 14) * o.rilievo + 4
    lv = np.interp(g, tr.d, vis.astype(float))
    ass = lambda p: [round(float(v), 2) for v in (p[0], p[2], -p[1])]
    su = np.interp(reg["d"], tr.g, tr.su) - np.interp(da, tr.g, tr.su)
    giu = np.interp(reg["d"], tr.g, tr.giu) - np.interp(da, tr.g, tr.giu)
    quadri = [dict(cam=ass(reg["cam"][i]), mira=ass(reg["mira"][i]), testa=ass(reg["testa"][i]), d=float(reg["d"][i]),
                   km=max(0.0, float(reg["d"][i] - da)) / 1000, su=float(su[i]), giu=float(giu[i])) for i in range(n)]
    stato = dict(w=w, h=h, fov=FOV, scala=min(w, h) / 1080, satellite=bool(sat), nebbia=nebbia,
                 cielo="#b9d3e6" if sat else tema["sfondo"], accento=tema["accento"], indici=idx, uv=b64(uv), tile=tiles,
                 linea=dict(pos=b64(np.c_[lx, lz, -ly]), d=b64(g), vis=b64(lv)), da=da, quadri=quadri, kmTot=(a - da) / 1000,
                 testo=not o.senza_testo, attribuzione=("Immagini © Esri, Maxar, Earthstar Geographics · " if sat else "") + "Quote: Mapzen / AWS Terrain Tiles",
                 sfuma=0 if o.pulite else round(.4 * o.fps),
                 fermoA=None if o.pulite else fermo(A, True, w, h, tmp), fermoB=None if o.pulite else fermo(B, False, w, h, tmp))
    pagina.goto("about:blank")
    font = base64.b64encode((DOCS / "fonts/space-mono-latin-700-normal.woff2").read_bytes()).decode()
    font4 = base64.b64encode((DOCS / "fonts/space-mono-latin-400-normal.woff2").read_bytes()).decode()
    pagina.set_content((QUI / "transizioni.html").read_text("utf-8"))
    pagina.add_style_tag(content="".join(f'@font-face{{font-family:"Space Mono";font-weight:{p};src:url(data:font/woff2;base64,{f})}}'
                                         for p, f in ((700, font), (400, font4))))
    pagina.add_script_tag(path=str(DOCS / "vendor/three.min.js"))
    pagina.evaluate("s => prepara(s)", stato)
    ff = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", str(o.fps), "-i", "-",
                           "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-vf", VF_JPEG, "-shortest", *codifica(o.fps), str(uscita)],
                          stdin=subprocess.PIPE)
    try:
        for i in range(n):
            ff.stdin.write(base64.b64decode(pagina.evaluate("k => fotogramma(k)", i)))
            print(f"\r    fotogramma {i + 1}/{n}, {len(tess)} tessere ", end="", flush=True)
        ff.stdin.close()
    except BrokenPipeError:
        pass
    print()
    if ff.wait(): esci("ffmpeg non è riuscito a creare la transizione")


def apri_browser(p):
    arg = ["--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"]
    err = None
    for k in ({}, {"channel": "chrome"}, *({"executable_path": e} for e in map(shutil.which, ("chromium", "chromium-browser")) if e)):
        try:
            return p.chromium.launch(args=arg, **k)
        except Exception as e:
            err = err or e
    esci(f"nessun browser disponibile. Esegui: playwright install chromium\n({str(err).splitlines()[0]})")


def monta(pezzi, w, h, fps, uscita, tmp):
    """Unisce clip e transizioni, portando le clip allo stesso formato."""
    elenco = []
    for i, p in enumerate(pezzi):
        if isinstance(p, Path):
            elenco.append(p); continue
        f = Path(tmp) / f"pezzo{i:03}.mp4"
        dur = p["durata"]; sf = min(.12, dur / 4)
        audio = ["-map", "0:v:0", "-map", "0:a:0"] if p["audio"] else ["-map", "0:v:0", "-map", "1:a:0"]
        print("  preparo", p["path"].name)
        esegui(["ffmpeg", "-y", "-v", "error", "-i", p["path"], "-f", "lavfi", "-t", f"{dur:.3f}", "-i", "anullsrc=r=48000:cl=stereo", *audio,
                "-vf", f"scale={w}:{h}:force_original_aspect_ratio=increase:flags=lanczos:out_range=tv:out_color_matrix=bt709,crop={w}:{h},fps={fps},format=yuv420p,setsar=1",
                "-af", f"aresample=48000,apad,afade=t=in:d={sf:.3f},afade=t=out:st={dur - sf:.3f}:d={sf:.3f}", "-t", f"{dur:.3f}", *codifica(fps), f])
        elenco.append(f)
    lista = Path(tmp) / "lista.txt"
    lista.write_text("".join("file '%s'\n" % str(f.resolve()).replace("'", "'\\''") for f in elenco), "utf-8")
    esegui(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", lista, "-c:v", "copy",
            "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", uscita])


# ---------------------------------------------------------------- avvio
def argomenti(argv):
    ap = argparse.ArgumentParser(description="Transizioni su mappa 3D tra le clip di un'uscita.")
    ap.add_argument("gpx"); ap.add_argument("clip", nargs="+", help="file video oppure cartelle")
    ap.add_argument("-o", "--uscita", default="transizioni", help="cartella dei risultati (predefinita: transizioni)")
    ap.add_argument("--controlla", action="store_true", help="mostra dove cade ogni clip e si ferma")
    ap.add_argument("--anteprima", action="store_true", help="bassa risoluzione, 15 fps")
    ap.add_argument("--monta", action="store_true", help="crea anche il video finale unito")
    ap.add_argument("--pulite", action="store_true", help="transizioni senza dissolvenza dai video")
    ap.add_argument("--scarto", type=float, default=0, metavar="S", help="secondi da sommare all'orario delle clip (negativo se la camera è avanti)")
    ap.add_argument("--orario", action="append", default=[], metavar="FILE=DATA", help="orario d'inizio di una clip, es. a.mp4=2026-12-20T10:31:05")
    ap.add_argument("--fonte", choices=["nome", "utc", "locale"], help="forza da dove leggere l'orario")
    ap.add_argument("--fuso", help="es. Europe/Rome (predefinito: quello del computer)")
    ap.add_argument("--formato", choices=FORMATI, default="verticale")
    ap.add_argument("--durata", type=float, default=2.8, help="secondi di ogni transizione")
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--mappa", choices=["satellite", "tema"], default="satellite")
    ap.add_argument("--tema", choices=TEMI, default="ciano")
    ap.add_argument("--rilievo", type=float, default=1.3, help="esagerazione verticale")
    ap.add_argument("--privacy", type=float, default=200, metavar="M", help="metri nascosti intorno a partenza e arrivo (0 = niente)")
    ap.add_argument("--minimo", type=float, default=100, metavar="M", help="sotto questa distanza niente transizione")
    ap.add_argument("--senza-testo", action="store_true")
    o = ap.parse_args(argv)
    if not 1 <= o.durata <= 20: ap.error("--durata deve stare tra 1 e 20 secondi")
    if not 10 <= o.fps <= 60: ap.error("--fps deve stare tra 10 e 60")
    if o.rilievo <= 0: ap.error("--rilievo deve essere maggiore di zero")
    return o


def main(argv=None):
    o = argomenti(argv)
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"): esci("manca ffmpeg (sudo apt install ffmpeg)")
    try:
        fuso = ZoneInfo(o.fuso) if o.fuso else None
        if fuso is None:
            loc = os.path.realpath("/etc/localtime")
            fuso = ZoneInfo(loc.split("zoneinfo/")[1]) if "zoneinfo/" in loc else datetime.now().astimezone().tzinfo
    except Exception:
        esci(f"fuso orario non valido: {o.fuso}")
    file = []
    for c in map(Path, o.clip):
        if c.is_dir(): file += sorted(f for f in c.iterdir() if f.suffix.lower() in VIDEO and not f.name.startswith("."))
        elif c.exists(): file.append(c)
        else: esci(f"non trovo {c}")
    if not file: esci("nessun video trovato")
    manuali = {}
    for v in o.orario:
        nome, _, quando = v.rpartition("=")
        try: datetime.fromisoformat(quando)
        except ValueError: esci(f"--orario non valido: {v} (es. a.mp4=2026-12-20T10:31:05)")
        if nome not in {f.name for f in file}: esci(f"--orario: nessuna clip si chiama {nome}")
        manuali[nome] = quando
    tr = leggi_gpx(o.gpx)
    fonte = {"nome": "nome del file", "utc": "metadati (UTC)", "locale": "metadati (ora locale)"}.get(o.fonte)
    clip = assegna_orari([leggi_clip(f, fuso) for f in file], tr, o.scarto, manuali, fuso, fonte)
    tabella(clip, tr, fuso)
    if o.controlla: return
    clip = [c for c in clip if c["ok"]]
    if len(clip) < 2: esci("servono almeno due clip girate durante l'attività")

    w, h = FORMATI[o.formato]
    if o.anteprima: w, h, o.fps = w // 6 * 2, h // 6 * 2, 15
    cart = Path(o.uscita); cart.mkdir(parents=True, exist_ok=True)
    vis = tr.nascondi(o.privacy)
    dv = tr.d[vis]
    limita = lambda d: float(dv[np.abs(dv - d).argmin()]) if np.interp(d, tr.d, vis.astype(float)) < 1 else float(d)
    quote = Quote(Tessere("quote", URL_QUOTE, "png"))
    sat = Tessere("satellite", URL_SAT, "jpg") if o.mappa == "satellite" else None
    pezzi = [clip[0]]
    from playwright.sync_api import sync_playwright
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        br = apri_browser(p)
        try:
            pagina = br.new_page()
            pagina.set_default_timeout(300000)
            for i, (A, B) in enumerate(zip(clip, clip[1:]), 1):
                da, a = limita(A["d1"]), limita(B["d0"])
                nome = f"  {A['path'].name} → {B['path'].name}: "
                if a - da < o.minimo:
                    print(nome + f"{max(0, a - da):.0f} m, transizione saltata")
                else:
                    print(nome + f"{(a - da) / 1000:.2f} km")
                    f = cart / f"transizione_{i:02}.mp4"
                    transizione(pagina, tr, vis, A, B, da, a, o, w, h, quote, sat, f, tmp)
                    pezzi.append(f)
                pezzi.append(B)
        finally:
            br.close()
        if o.monta:
            f = cart / "video_finale.mp4"
            monta(pezzi, w, h, o.fps, f, tmp)
            print("  creato", f)
    print(f"\nFatto. Risultati in {cart}/")


if __name__ == "__main__":
    main()
