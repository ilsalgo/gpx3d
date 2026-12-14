#!/usr/bin/env python3
"""
gpx3d.py - Disegna in 3D una traccia GPX e salva un HTML interattivo.

Dipendenze:  pip install plotly numpy
Per --terreno servono anche:  pip install requests pillow

Esempi:
  python3 gpx3d.py giro.gpx
  python3 gpx3d.py giro.gpx --colore pendenza --rilievo 4
  python3 gpx3d.py giro.gpx --tema terra           # stile caldo (default: ciano)
  python3 gpx3d.py giro.gpx --terreno            # aggiunge il terreno vero (tile Terrarium AWS)
  python3 gpx3d.py giro.gpx -o giro.html --no-apri
  python3 gpx3d.py                  # modalità interattiva (anche: gpx3d.py -i)
"""
import argparse, glob, math, webbrowser, io, os, sys
import xml.etree.ElementTree as ET
from datetime import datetime
import numpy as np
import plotly.graph_objects as go
from plotly.subplots import make_subplots

R_TERRA = 6371000.0
PASSO_M = 25.0          # ricampionamento ogni 25 m
# Temi della pagina: per aggiungerne uno copia un blocco e cambia i colori.
TEMI = {
    "ciano": dict(                       # freddo, invernale
        descrizione="ciano · blu petrolio con testi a gradiente ciano",
        sfondo="#06141c", pannello="#0b2230", griglia="#123545",
        testo="#d7f5fb", tenue="#7fa9b8",
        gradiente=["#a5f3fc", "#22d3ee", "#0ea5e9", "#6366f1"],
        accento="#22d3ee",
        alone="rgba(34,211,238,.14)",
        riempimento=["rgba(14,165,233,0)", "rgba(34,211,238,.25)", "rgba(165,243,252,.55)"],
        scala_quota=[[0, "#1e3a8a"], [.3, "#0ea5e9"], [.6, "#22d3ee"], [.85, "#a5f3fc"], [1, "#f0abfc"]],
        font_titoli="Space Grotesk", font_testo="Inter",
    ),
    "terra": dict(                       # caldo, colori del sentiero
        descrizione="terra · verde bosco con testi a gradiente sabbia-arancio",
        sfondo="#16241f", pannello="#1d2e28", griglia="#2a3a33",
        testo="#f1ebe0", tenue="#b9c4bd",
        gradiente=["#f6e7c8", "#f3b562", "#e0702b", "#c2410c"],
        accento="#e0702b",
        alone="rgba(224,112,43,.13)",
        riempimento=["rgba(224,112,43,0)", "rgba(224,112,43,.22)", "rgba(243,181,98,.5)"],
        scala_quota=[[0, "#2f7d6d"], [.35, "#9cc25a"], [.65, "#e8c14a"], [1, "#d8572a"]],
        font_titoli="Barlow Condensed", font_testo="Barlow",
    ),
}
TEMA = dict(TEMI["ciano"])     # tema attivo, cambiato da usa_tema()


def usa_tema(nome):
    TEMA.clear()
    TEMA.update(TEMI[nome])
    SCALE["quota"] = TEMA["scala_quota"]


SCALE = {
    "quota":    TEMI["ciano"]["scala_quota"],
    "pendenza": [[0, "#2b6cb0"], [.45, "#9fb7c9"], [.5, "#e6dccb"], [.75, "#f0a43a"], [1, "#c0262d"]],
    "fc":       [[0, "#4c8fd6"], [.4, "#7cc47a"], [.7, "#f2b33d"], [1, "#d7263d"]],
}


# ---------------------------------------------------------------- lettura GPX
def leggi_gpx(path):
    root = ET.parse(path).getroot()
    lat, lon, ele, t, hr = [], [], [], [], []
    for el in root.iter():
        if not el.tag.endswith("trkpt"):
            continue
        lat.append(float(el.get("lat")))
        lon.append(float(el.get("lon")))
        e = tm = h = None
        for c in el.iter():
            tag = c.tag.split("}")[-1]
            if tag == "ele": e = float(c.text)
            elif tag == "time": tm = datetime.fromisoformat(c.text.replace("Z", "+00:00")).timestamp()
            elif tag == "hr": h = float(c.text)
        ele.append(e if e is not None else np.nan)
        t.append(tm if tm is not None else np.nan)
        hr.append(h if h is not None else np.nan)
    nome = next((n.text for n in root.iter() if n.tag.endswith("name") and n.text), os.path.basename(path))
    if not lat:
        raise SystemExit("Nessun <trkpt> trovato nel file.")
    return nome, *(np.array(a, float) for a in (lat, lon, ele, t, hr))


def smussa(a, k):
    if k < 1: return a
    return np.convolve(np.pad(a, k, mode="edge"), np.ones(2 * k + 1) / (2 * k + 1), "valid")


def prepara(lat, lon, ele, t, hr):
    ele = np.where(np.isnan(ele), np.nanmean(ele), ele)
    la0 = math.radians(lat.mean())
    x = np.radians(lon - lon.mean()) * R_TERRA * math.cos(la0)
    y = np.radians(lat - lat.mean()) * R_TERRA
    d = np.r_[0, np.cumsum(np.hypot(np.diff(x), np.diff(y)))]
    es = smussa(ele, 15)
    stats = dict(
        km=d[-1] / 1000,
        dplus=np.clip(np.diff(es), 0, None).sum(),
        dminus=-np.clip(np.diff(es), None, 0).sum(),
        emin=ele.min(), emax=ele.max(),
        durata=(np.nanmax(t) - np.nanmin(t)) if np.isfinite(t).any() else None,
        fc_media=np.nanmean(hr) if np.isfinite(hr).any() else None,
        fc_max=np.nanmax(hr) if np.isfinite(hr).any() else None,
    )
    g = np.r_[np.arange(0, d[-1], PASSO_M), d[-1]]
    hr_f = np.where(np.isnan(hr), np.nanmean(hr) if np.isfinite(hr).any() else 0, hr)
    r = dict(
        d=g / 1000,
        x=np.interp(g, d, x), y=np.interp(g, d, y), z=np.interp(g, d, es),
        lat=np.interp(g, d, lat), lon=np.interp(g, d, lon),
        hr=np.interp(g, d, hr_f),
        t=np.interp(g, d, np.nan_to_num(t - np.nanmin(t))) if np.isfinite(t).any() else np.zeros_like(g),
    )
    r["slope"] = smussa(np.gradient(r["z"], g) * 100, 2)
    return r, stats, (lat.mean(), lon.mean())


def trova_salite(d, z, minimo=150, tolleranza=40):
    salite, lo, hi = [], 0, 0
    for i in range(1, len(z)):
        if z[i] > z[hi]: hi = i
        if z[hi] - z[i] > tolleranza or i == len(z) - 1:
            if z[hi] - z[lo] >= minimo: salite.append((lo, hi))
            lo = hi = i
        if z[i] < z[lo] and hi == lo: lo = hi = i
    return salite


# ---------------------------------------------------------------- terreno (opzionale)
def scarica_terreno(r, centro, zoom=12, margine_m=1500, griglia=160):
    """Scarica le tile Terrarium (AWS Open Data, gratuite, senza chiave) e
    restituisce una griglia X, Y (metri locali) e Z (quota in metri)."""
    import requests
    from PIL import Image

    la0, lo0 = centro
    cosla = math.cos(math.radians(la0))
    xmin, xmax = r["x"].min() - margine_m, r["x"].max() + margine_m
    ymin, ymax = r["y"].min() - margine_m, r["y"].max() + margine_m
    to_lat = lambda y: la0 + math.degrees(y / R_TERRA)
    to_lon = lambda x: lo0 + math.degrees(x / (R_TERRA * cosla))
    n = 2 ** zoom
    tx = lambda lo: (lo + 180) / 360 * n
    ty = lambda la: (1 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2 * n
    x0, x1 = int(tx(to_lon(xmin))), int(tx(to_lon(xmax)))
    y0, y1 = int(ty(to_lat(ymax))), int(ty(to_lat(ymin)))
    print(f"Scarico {(x1 - x0 + 1) * (y1 - y0 + 1)} tile del terreno (zoom {zoom})...")
    mosaico = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256), np.float32)
    s = requests.Session()
    for X in range(x0, x1 + 1):
        for Y in range(y0, y1 + 1):
            url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{zoom}/{X}/{Y}.png"
            resp = s.get(url, timeout=30)
            resp.raise_for_status()
            a = np.asarray(Image.open(io.BytesIO(resp.content)).convert("RGB"), np.float32)
            h = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
            mosaico[(Y - y0) * 256:(Y - y0 + 1) * 256, (X - x0) * 256:(X - x0 + 1) * 256] = h

    def campiona(xm, ym):
        """quota del DEM nei punti (metri locali), interpolazione bilineare"""
        px = (np.array([tx(to_lon(v)) for v in np.ravel(xm)]) - x0) * 256
        py = (np.array([ty(to_lat(v)) for v in np.ravel(ym)]) - y0) * 256
        px = np.clip(px, 0, mosaico.shape[1] - 1.001); py = np.clip(py, 0, mosaico.shape[0] - 1.001)
        i, j = py.astype(int), px.astype(int); fy, fx = py - i, px - j
        v = (mosaico[i, j] * (1 - fx) * (1 - fy) + mosaico[i, j + 1] * fx * (1 - fy)
             + mosaico[i + 1, j] * (1 - fx) * fy + mosaico[i + 1, j + 1] * fx * fy)
        return v.reshape(np.shape(xm))

    span = max(xmax - xmin, ymax - ymin)
    nx = int(griglia * (xmax - xmin) / span); ny = int(griglia * (ymax - ymin) / span)
    GX, GY = np.meshgrid(np.linspace(xmin, xmax, nx), np.linspace(ymin, ymax, ny))
    return GX, GY, campiona(GX, GY), campiona


# ---------------------------------------------------------------- figura
def hms(s):
    s = int(round(s)); return f"{s // 3600}:{s % 3600 // 60:02d}"


def costruisci(nome, r, stats, colore, rilievo, terreno=None, fotogrammi=150):
    N = len(r["x"])
    z = r["z"].copy()
    base = 0.0
    if terreno is not None:
        GX, GY, GZ, campiona = terreno
        z = campiona(r["x"], r["y"]) + 8      # traccia appoggiata sul DEM, 8 m sopra
        base = float(GZ.min())
    zmin = min(base, z.min()) if terreno is not None else 0.0
    Z = lambda v: (v - zmin) * rilievo
    km = lambda v: v / 1000

    if colore == "quota":
        val, cmin, cmax, titolo = r["z"], r["z"].min(), r["z"].max(), "quota (m)"
    elif colore == "pendenza":
        val, cmin, cmax, titolo = r["slope"], -12, 12, "pendenza (%)"
    else:
        val, cmin, cmax, titolo = r["hr"], np.percentile(r["hr"], 2), r["hr"].max(), "FC (bpm)"
    scala = SCALE[colore]

    fig = make_subplots(rows=2, cols=1, row_heights=[0.72, 0.28], vertical_spacing=0.06,
                        specs=[[{"type": "scene"}], [{"type": "xy"}]])

    hover = [f"{d:.1f} km · {q:.0f} m<br>pendenza {p:+.1f}% · {h:.0f} bpm · {hms(tt)}"
             for d, q, p, h, tt in zip(r["d"], r["z"], r["slope"], r["hr"], r["t"])]

    if terreno is not None:
        fig.add_trace(go.Surface(
            x=km(GX), y=km(GY), z=Z(GZ), surfacecolor=GZ,
            colorscale=[[0, "#2c3b33"], [.5, "#55604f"], [1, "#a59d8c"]],
            showscale=False, opacity=1, hoverinfo="skip",
            lighting=dict(ambient=.55, diffuse=.8, roughness=.9, specular=.05),
            contours=dict(z=dict(show=True, color="#1d2621", width=1,
                                 start=0, end=float(Z(GZ.max())), size=100 * rilievo))),
            row=1, col=1)
    else:
        # "tenda" dalla traccia fino a terra, colorata come la traccia
        xs = np.repeat(km(r["x"]), 2); ys = np.repeat(km(r["y"]), 2)
        zs = np.empty(2 * N); zs[0::2] = Z(z); zs[1::2] = 0
        iv = np.repeat(val, 2)
        a = np.arange(N - 1) * 2
        fig.add_trace(go.Mesh3d(
            x=xs, y=ys, z=zs, intensity=iv, colorscale=scala, cmin=cmin, cmax=cmax,
            i=np.r_[a, a + 1], j=np.r_[a + 1, a + 3], k=np.r_[a + 2, a + 2],
            opacity=0.55, showscale=False, hoverinfo="skip", flatshading=True),
            row=1, col=1)
        fig.add_trace(go.Scatter3d(x=km(r["x"]), y=km(r["y"]), z=np.zeros(N), mode="lines",
                                   line=dict(color="#020a0e", width=2), hoverinfo="skip"), row=1, col=1)

    fig.add_trace(go.Scatter3d(
        x=km(r["x"]), y=km(r["y"]), z=Z(z), mode="lines",
        line=dict(color=val, colorscale=scala, cmin=cmin, cmax=cmax, width=7,
                  colorbar=dict(title=dict(text=titolo, font=dict(color=TEMA["tenue"])), len=0.5, y=0.75,
                               thickness=10, outlinewidth=0, tickfont=dict(color=TEMA["tenue"]))),
        text=hover, hovertemplate="%{text}<extra></extra>"), row=1, col=1)
    fig.add_trace(go.Scatter3d(x=[km(r["x"][0])], y=[km(r["y"][0])], z=[Z(z[0])], mode="markers",
                               marker=dict(size=5, color="white"), hoverinfo="skip"), row=1, col=1)

    # profilo altimetrico
    profilo = dict(x=r["d"], y=r["z"], mode="lines", fill="tozeroy",
                   line=dict(color=TEMA["accento"], width=2.5),
                   text=hover, hovertemplate="%{text}<extra></extra>")
    try:   # riempimento sfumato (plotly >= 5.20)
        tr = go.Scatter(**profilo, fillgradient=dict(type="vertical", colorscale=[
            [0, TEMA["riempimento"][0]], [0.6, TEMA["riempimento"][1]], [1, TEMA["riempimento"][2]]]))
    except ValueError:
        tr = go.Scatter(**profilo, fillcolor=TEMA["riempimento"][1])
    fig.add_trace(tr, row=2, col=1)

    # marker mobili (3D + profilo) per la riproduzione
    fig.add_trace(go.Scatter3d(x=[km(r["x"][0])], y=[km(r["y"][0])], z=[Z(z[0])], mode="markers",
                               marker=dict(size=7, color=TEMA["accento"], line=dict(color="white", width=2)),
                               hoverinfo="skip"), row=1, col=1)
    i3d = len(fig.data) - 1
    fig.add_trace(go.Scatter(x=[r["d"][0]], y=[r["z"][0]], mode="markers",
                             marker=dict(size=11, color=TEMA["accento"], line=dict(color="white", width=2)),
                             hoverinfo="skip"), row=2, col=1)
    i2d = len(fig.data) - 1

    idx = np.linspace(0, N - 1, fotogrammi).astype(int)
    fig.frames = [go.Frame(name=str(k), traces=[i3d, i2d], data=[
        go.Scatter3d(x=[km(r["x"][i])], y=[km(r["y"][i])], z=[Z(z[i])]),
        go.Scatter(x=[r["d"][i]], y=[r["z"][i]])]) for k, i in enumerate(idx)]

    # statistiche per l'intestazione HTML: (valore, unità, etichetta)
    figure = [(f"{stats['km']:.1f}", "km", "distanza"),
              (f"{stats['dplus']:.0f}", "m", "dislivello +"),
              (f"{stats['emax']:.0f}", "m", "quota massima")]
    if stats["durata"]:
        figure += [(hms(stats["durata"]), "h", "tempo totale"),
                   (f"{stats['km'] / (stats['durata'] / 3600):.1f}", "km/h", "media")]
    if stats["fc_media"]:
        figure.append((f"{stats['fc_media']:.0f}", "bpm", f"FC media · max {stats['fc_max']:.0f}"))
    salite = [dict(n=n + 1, da=r["d"][s], a=r["d"][e], dplus=r["z"][e] - r["z"][s],
                   pend=(r["z"][e] - r["z"][s]) / ((r["d"][e] - r["d"][s]) * 10), top=r["z"][e])
              for n, (s, e) in enumerate(trova_salite(r["d"], r["z"]))]
    info = dict(nome=nome, figure=figure, salite=salite)

    span = max(np.ptp(r["x"]), np.ptp(r["y"])) / 1000
    fig.update_layout(
        template="plotly_dark", paper_bgcolor=TEMA["sfondo"], plot_bgcolor=TEMA["sfondo"],
        font=dict(family=f"{TEMA['font_testo']}, system-ui, sans-serif", color=TEMA["tenue"]),
        hoverlabel=dict(bgcolor=TEMA["pannello"], bordercolor=TEMA["accento"],
                        font=dict(color=TEMA["testo"])),
        showlegend=False, height=880, margin=dict(l=10, r=10, t=10, b=40),
        scene=dict(
            xaxis=dict(title="", showbackground=False, gridcolor=TEMA["griglia"], showticklabels=False),
            yaxis=dict(title="", showbackground=False, gridcolor=TEMA["griglia"], showticklabels=False),
            zaxis=dict(title="", showbackground=False, gridcolor=TEMA["griglia"], showticklabels=False),
            aspectmode="manual",
            aspectratio=dict(x=np.ptp(r["x"]) / 1000 / span, y=np.ptp(r["y"]) / 1000 / span,
                             z=max(0.15, Z(z).max() / 1000 / span)),
            camera=dict(eye=dict(x=-0.9, y=-1.3, z=0.9))),
        xaxis=dict(title="km", gridcolor=TEMA["griglia"], zeroline=False),
        yaxis=dict(title="m", gridcolor=TEMA["griglia"], zeroline=False),
        updatemenus=[dict(type="buttons", showactive=False, x=0.02, y=0.30, xanchor="left", direction="left",
                          bgcolor=TEMA["pannello"], bordercolor=TEMA["accento"],
                          font=dict(color=TEMA["gradiente"][0]),
                          buttons=[dict(label="▶ Riproduci", method="animate",
                                        args=[None, dict(frame=dict(duration=60, redraw=True),
                                                         transition=dict(duration=0), fromcurrent=True)]),
                                   dict(label="❚❚ Pausa", method="animate",
                                        args=[[None], dict(mode="immediate", frame=dict(duration=0))])])],
        sliders=[dict(x=0.25, y=0.31, len=0.73, currentvalue=dict(visible=False), tickcolor=TEMA["sfondo"],
                      bgcolor=TEMA["griglia"], activebgcolor=TEMA["accento"], bordercolor=TEMA["sfondo"],
                      font=dict(color=TEMA["sfondo"]),
                      steps=[dict(label="", method="animate", args=[[str(k)], dict(mode="immediate",
                              frame=dict(duration=0, redraw=True))]) for k in range(len(idx))])],
    )
    return fig, info


# ---------------------------------------------------------------- pagina HTML
def scrivi_html(fig, info, out):
    """Intestazione su misura (testi a gradiente) + grafico Plotly sotto."""
    from html import escape
    T = TEMA
    grad = ", ".join(T["gradiente"])
    fig_html = fig.to_html(full_html=False, include_plotlyjs="cdn", auto_play=False,
                           config=dict(displaylogo=False, scrollZoom=True))
    figure = "".join(
        f'<div class="fig"><b>{escape(v)}<small>{escape(u)}</small></b><span>{escape(l)}</span></div>'
        for v, u, l in info["figure"])
    salite = "".join(
        f'<div class="salita"><span>Salita {c["n"]} · km {c["da"]:.1f} → {c["a"]:.1f}</span>'
        f'<b>+{c["dplus"]:.0f} m</b><span>{c["pend"]:.1f}% medio, fino a {c["top"]:.0f} m</span></div>'
        for c in info["salite"])
    font_url = "&".join(f"family={f.replace(' ', '+')}:wght@400;500;700"
                        for f in dict.fromkeys([T["font_titoli"], T["font_testo"]]))
    pagina = f"""<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(info['nome'])} · gpx3d</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?{font_url}&display=swap" rel="stylesheet">
<style>
:root{{--bg:{T['sfondo']};--pan:{T['pannello']};--ink:{T['testo']};--mut:{T['tenue']};
  --line:{T['griglia']};--grad:linear-gradient(100deg,{grad})}}
*{{box-sizing:border-box}}
body{{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 "{T['font_testo']}",system-ui,sans-serif}}
header{{padding:28px clamp(16px,4vw,40px) 8px;
  background:radial-gradient(1200px 320px at 0 0,{T['alone']},transparent 70%)}}
.marchio{{font:500 13px/1 "{T['font_titoli']}",sans-serif;letter-spacing:.04em;color:var(--mut)}}
.marchio i{{display:inline-block;width:18px;height:3px;border-radius:2px;background:var(--grad);
  vertical-align:middle;margin-right:8px}}
h1,.fig b{{background:var(--grad);-webkit-background-clip:text;background-clip:text;color:transparent}}
h1{{font:700 clamp(30px,5vw,50px)/1.05 "{T['font_titoli']}",sans-serif;margin:10px 0 18px}}
.figs{{display:flex;flex-wrap:wrap;gap:10px 30px;padding:14px 0;
  border-top:1px solid var(--line);border-bottom:1px solid var(--line)}}
.fig b{{display:block;font:700 30px/1.1 "{T['font_titoli']}",sans-serif}}
.fig small{{font-size:15px;margin-left:3px;-webkit-text-fill-color:var(--mut)}}
.fig span,.salita span{{font-size:13px;color:var(--mut)}}
.salite{{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}}
.salita{{position:relative;background:var(--pan);border:1px solid var(--line);border-radius:8px;
  padding:10px 14px 10px 18px;display:grid;gap:2px;overflow:hidden}}
.salita::before{{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--grad)}}
.salita b{{font:700 22px/1.1 "{T['font_titoli']}",sans-serif;color:var(--ink)}}
main{{padding:0 clamp(4px,2vw,24px)}}
footer{{padding:4px clamp(16px,4vw,40px) 24px;font-size:12px;color:var(--mut)}}
</style></head><body>
<header>
 <div class="marchio"><i></i>gpx3d</div>
 <h1>{escape(info['nome'])}</h1>
 <div class="figs">{figure}</div>
 <div class="salite">{salite}</div>
</header>
<main>{fig_html}</main>
<footer>Trascina per ruotare · rotella per lo zoom · tasto destro per spostare</footer>
</body></html>"""
    with open(out, "w", encoding="utf-8") as f:
        f.write(pagina)


# ---------------------------------------------------------------- modalità interattiva
def chiedi(domanda, default=None, valida=None):
    """Domanda con valore di default (Invio = default). Ripete finché la risposta non è valida."""
    suff = f" [{default}]" if default is not None else ""
    while True:
        try:
            r = input(f"{domanda}{suff}: ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\nAnnullato."); sys.exit(1)
        if not r and default is not None:
            r = str(default)
        if not r:
            continue
        if valida is None:
            return r
        try:
            return valida(r)
        except ValueError as e:
            print(f"  ✗ {e}")


def scegli(domanda, opzioni, default=1):
    """Menu numerato: opzioni è una lista di (valore, descrizione)."""
    print(f"\n{domanda}")
    for n, (_, desc) in enumerate(opzioni, 1):
        print(f"  {n}) {desc}")
    def v(r):
        if r.isdigit() and 1 <= int(r) <= len(opzioni):
            return opzioni[int(r) - 1][0]
        raise ValueError(f"scrivi un numero da 1 a {len(opzioni)}")
    return chiedi("Scelta", default, v)


def si_no(domanda, default=False):
    def v(r):
        r = r.lower()
        if r in ("s", "si", "sì", "y", "yes"): return True
        if r in ("n", "no"): return False
        raise ValueError("rispondi s oppure n")
    return chiedi(f"{domanda} (s/n)", "s" if default else "n", v)


def modo_interattivo():
    print("=== gpx3d · traccia GPX in 3D ===")

    # 1. file GPX: propone quelli nella cartella corrente
    trovati = sorted(glob.glob("*.gpx") + glob.glob("*.GPX"), key=os.path.getmtime, reverse=True)
    if trovati:
        opz = [(f, f) for f in trovati[:9]] + [(None, "altro file...")]
        gpx = scegli("Quale traccia?", opz, 1)
    else:
        gpx = None
    if gpx is None:
        def esiste(p):
            p = os.path.expanduser(p.strip().strip("'\""))
            if not os.path.isfile(p): raise ValueError("file non trovato")
            return p
        gpx = chiedi("Percorso del file GPX", valida=esiste)

    # 2. versione
    terreno = scegli("Che versione vuoi?", [
        (False, "Tenda colorata su griglia (veloce, non serve internet)"),
        (True,  "Traccia sul terreno vero (scarica le quote da AWS)"),
    ], 1)

    # 3. tema della pagina
    temi = list(TEMI)
    tema = scegli("Stile della pagina:", [(t, TEMI[t]["descrizione"]) for t in temi], 1)

    # 4. colore
    colore = scegli("Colora la traccia per:", [
        ("quota", "quota"), ("pendenza", "pendenza"), ("fc", "frequenza cardiaca"),
    ], 1)

    # 4. rilievo
    def num(r):
        try:
            x = float(r.replace(",", "."))
        except ValueError:
            raise ValueError("scrivi un numero, es. 3 o 2,5")
        if not 1 <= x <= 10: raise ValueError("valore tra 1 e 10")
        return x
    rilievo = chiedi("\nEsagerazione del rilievo (1 = reale)", 3, num)

    zoom = 12
    if terreno:
        zoom = scegli("Dettaglio del terreno:", [
            (11, "basso (poche tile, veloce)"), (12, "medio"), (13, "alto (più tile, più lento)"),
        ], 2)

    out_def = os.path.splitext(gpx)[0] + f"_3d_{tema}_{colore}{'_terreno' if terreno else ''}.html"
    out = chiedi("\nFile di uscita", out_def)
    apri = si_no("Aprire nel browser alla fine?", True)

    print(f"\n→ {os.path.basename(gpx)} · {'terreno' if terreno else 'tenda'} · "
          f"tema {tema} · colore {colore} · rilievo ×{rilievo:g}\n")
    return argparse.Namespace(gpx=gpx, output=out, colore=colore, rilievo=rilievo, tema=tema,
                              terreno=terreno, zoom=zoom, no_apri=not apri)


def main():
    ap = argparse.ArgumentParser(description="Traccia GPX in 3D (HTML interattivo)")
    ap.add_argument("gpx", nargs="?", help="file GPX (se manca parte la modalità interattiva)")
    ap.add_argument("-i", "--interattivo", action="store_true", help="chiede le opzioni una per una")
    ap.add_argument("-o", "--output", help="file HTML di uscita (default: <gpx>_3d.html)")
    ap.add_argument("--colore", choices=["quota", "pendenza", "fc"], default="quota")
    ap.add_argument("--tema", choices=list(TEMI), default="ciano", help="stile della pagina (default ciano)")
    ap.add_argument("--rilievo", type=float, default=3.0, help="esagerazione verticale (default 3)")
    ap.add_argument("--terreno", action="store_true", help="scarica e disegna il terreno vero")
    ap.add_argument("--zoom", type=int, default=12, help="dettaglio del terreno, 10-13 (default 12)")
    ap.add_argument("--no-apri", action="store_true", help="non aprire il browser alla fine")
    a = ap.parse_args()
    if a.interattivo or a.gpx is None:
        a = modo_interattivo()
    usa_tema(a.tema)

    nome, lat, lon, ele, t, hr = leggi_gpx(a.gpx)
    r, stats, centro = prepara(lat, lon, ele, t, hr)
    print(f"{nome}: {stats['km']:.1f} km, D+ {stats['dplus']:.0f} m, {len(lat)} punti")
    if a.colore == "fc" and not np.isfinite(hr).any():
        print("Nel GPX non c'è la frequenza cardiaca: coloro per quota.")
        a.colore = "quota"
    terreno = None
    if a.terreno:
        try:
            terreno = scarica_terreno(r, centro, a.zoom)
        except Exception as e:
            print(f"Non riesco a scaricare il terreno ({e}): faccio la versione con la tenda.")
    fig, info = costruisci(nome, r, stats, a.colore, a.rilievo, terreno)
    out = a.output or os.path.splitext(a.gpx)[0] + "_3d.html"
    scrivi_html(fig, info, out)
    print("Salvato:", out)
    if not a.no_apri:
        webbrowser.open("file://" + os.path.abspath(out))


if __name__ == "__main__":
    main()
