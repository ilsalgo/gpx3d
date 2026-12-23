// temi.js — colori dinamici in stile Material You: da un solo colore di partenza nasce tutta la tavolozza
// (lo script Python conserva i suoi due temi fissi)
const SEMI = { ciano: ["Ciano", "#22d3ee"], terra: ["Terra", "#e0702b"], bosco: ["Bosco", "#4c9a3b"], viola: ["Viola", "#7c5cff"], rosa: ["Rosa", "#d8467f"] };
const RUOLI = ["primary", "onPrimary", "primaryContainer", "onPrimaryContainer", "secondaryContainer", "onSecondaryContainer", "tertiary", "tertiaryContainer", "onTertiaryContainer",
  "surface", "surfaceContainerLow", "surfaceContainer", "surfaceContainerHigh", "surfaceContainerHighest", "onSurface", "onSurfaceVariant", "outline", "outlineVariant",
  "inverseSurface", "inverseOnSurface", "inversePrimary", "errorContainer", "onErrorContainer"];

function creaTema(seme, scuro) {
  const base = MCU.Hct.fromInt(MCU.argbFromHex(seme)), s = new MCU.SchemeTonalSpot(base, scuro, 0);
  const m = {};
  for (const k of RUOLI) m[k] = MCU.hexFromArgb(MCU.MaterialDynamicColors[k].getArgb(s));
  // tracciato e terreno: stessa tinta, ma più satura per staccare dal rilievo
  const viva = MCU.TonalPalette.fromHueAndChroma(base.hue, 72), terza = MCU.TonalPalette.fromHueAndChroma(s.tertiaryPalette.hue, 60);
  const suolo = MCU.TonalPalette.fromHueAndChroma(base.hue, scuro ? 16 : 12);
  const v = t => MCU.hexFromArgb(viva.tone(t)), z = t => MCU.hexFromArgb(terza.tone(t)), g = t => MCU.hexFromArgb(suolo.tone(t));
  const rgba = (h, a) => `rgba(${hex2rgb(h).join(",")},${a})`;
  return {
    seme, scuro, m, sfondo: m.surface, vista: m.surfaceContainer, pannello: m.surfaceContainerHigh, griglia: m.outlineVariant, testo: m.onSurface, tenue: m.onSurfaceVariant,
    gradiente: [m.primary, m.primary, m.primary, m.tertiary], accento: m.primary, suAccento: m.onPrimary, vivo: v(scuro ? 80 : 45),
    alone: rgba(m.primary, .08), riempimento: [rgba(m.primary, .04), rgba(m.primary, .2), rgba(m.primary, .42)],
    scalaQuota: scuro ? [[0, v(48)], [.4, v(66)], [.75, v(85)], [1, z(86)]] : [[0, v(58)], [.4, v(44)], [.75, v(30)], [1, z(34)]],
    terreno: scuro ? [[0, g(14)], [.5, g(26)], [1, g(52)]] : [[0, g(66)], [.5, g(58)], [1, g(48)]],
    fontTitoli: "Google Sans Flex", fontTesto: "Google Sans Flex",
  };
}

// colori più adatti contenuti in una foto (lo stesso metodo che Android usa con lo sfondo)
async function coloriDaFoto(file) {
  const im = await createImageBitmap(file), k = Math.min(1, 128 / Math.max(im.width, im.height));
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
  const ctx = c.getContext("2d"); ctx.drawImage(im, 0, 0, c.width, c.height); im.close();
  const d = ctx.getImageData(0, 0, c.width, c.height).data, px = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 250) px.push((255 << 24 | d[i] << 16 | d[i + 1] << 8 | d[i + 2]) >>> 0);
  return MCU.Score.score(MCU.QuantizerCelebi.quantize(px, 128), { desired: 4 }).map(v => MCU.hexFromArgb(v));
}
const SCALE_FISSE = {
  pendenza: [[0, "#2b6cb0"], [.45, "#9fb7c9"], [.5, "#e6dccb"], [.75, "#f0a43a"], [1, "#c0262d"]],
  fc: [[0, "#4c8fd6"], [.4, "#7cc47a"], [.7, "#f2b33d"], [1, "#d7263d"]],
};

function hex2rgb(h) { const v = parseInt(h.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; }
function colScala(scala, t) {
  t = Math.max(0, Math.min(1, t));
  for (let i = 1; i < scala.length; i++) if (t <= scala[i][0]) {
    const [p0, c0] = scala[i - 1], [p1, c1] = scala[i], f = (t - p0) / (p1 - p0 || 1);
    const a = hex2rgb(c0), b = hex2rgb(c1);
    return a.map((v, k) => (v + (b[k] - v) * f) / 255);
  }
  return hex2rgb(scala[scala.length - 1][1]).map(v => v / 255);
}
