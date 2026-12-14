// temi.js — stessi temi dello script Python (dizionario TEMI in python/gpx3d.py)
const TEMI = {
  ciano: {
    nome: "Ciano", sfondo: "#06141c", pannello: "#0b2230", griglia: "#123545",
    testo: "#d7f5fb", tenue: "#7fa9b8",
    gradiente: ["#a5f3fc", "#22d3ee", "#0ea5e9", "#6366f1"],
    accento: "#22d3ee", alone: "rgba(34,211,238,.14)",
    riempimento: ["rgba(14,165,233,0)", "rgba(34,211,238,.25)", "rgba(165,243,252,.55)"],
    scalaQuota: [[0, "#1e3a8a"], [.3, "#0ea5e9"], [.6, "#22d3ee"], [.85, "#a5f3fc"], [1, "#f0abfc"]],
    terreno: [[0, "#0a1f2a"], [.5, "#173847"], [1, "#4d7a88"]],
    fontTitoli: "Space Grotesk", fontTesto: "Inter",
  },
  terra: {
    nome: "Terra", sfondo: "#16241f", pannello: "#1d2e28", griglia: "#2a3a33",
    testo: "#f1ebe0", tenue: "#b9c4bd",
    gradiente: ["#f6e7c8", "#f3b562", "#e0702b", "#c2410c"],
    accento: "#e0702b", alone: "rgba(224,112,43,.13)",
    riempimento: ["rgba(224,112,43,0)", "rgba(224,112,43,.22)", "rgba(243,181,98,.5)"],
    scalaQuota: [[0, "#2f7d6d"], [.35, "#9cc25a"], [.65, "#e8c14a"], [1, "#d8572a"]],
    terreno: [[0, "#1d2b23"], [.5, "#3b4839"], [1, "#857b66"]],
    fontTitoli: "Barlow Condensed", fontTesto: "Barlow",
  },
};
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
