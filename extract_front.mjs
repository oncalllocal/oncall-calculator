// Pulls the FRONT page out of the flyer's source (src/flyer.html, a copy of the flyer project's flyer.html)
// and turns it into a self-contained, style-scoped bundle for the calculator's "Print full flyer" button.
// The front renders inside a Shadow DOM, so the flyer's CSS and the app's CSS can't affect each other.
import { readFileSync, existsSync, copyFileSync } from "node:fs";

export function extractFront({ logoB64, qrSvg }) {
  // Keep the calculator in sync with the flyer project when it's next to us.
  if (existsSync("../flyer/flyer.html")) copyFileSync("../flyer/flyer.html", "src/flyer.html");
  const src = readFileSync("src/flyer.html", "utf8");
  let css = src.slice(src.indexOf("<style>") + 7, src.indexOf("</style>\n</head>"));
  const a = src.indexOf('<section class="page front">'), b = src.indexOf('<section class="page back">');
  if (a < 0 || b < 0 || !css) throw new Error("flyer.html: front page or styles not found");
  let html = src.slice(a, b).replace(/<!--[\s\S]*?-->/g, "").trim();

  css = css
    .replace(/@font-face\s*\{[^}]*\}/g, "")                  // fonts come from the app page (same families, Google Fonts)
    .replace(/:root\s*\{/g, ":host {")                       // CSS variables live on the shadow host
    .replace(/body\.mode-print\s*\{[^}]*\}/g, "")            // office (printer-friendly) mode only
    .replace(/body\.mode-office/g, ".mode-office")
    .replace(/html,\s*body\s*\{/g, ".flyer-root {")
    .replace(/(^|\n)body\s*\{/g, "$1.flyer-root {");
  if (/\bbody\b/.test(css.replace(/\/\*[\s\S]*?\*\//g, ""))) throw new Error("flyer CSS still references body after scoping");

  const qrData = "data:image/svg+xml;base64," + Buffer.from(qrSvg).toString("base64");
  html = html
    .replaceAll('src="assets/oncall-local-logo.png"', `src="data:image/png;base64,${logoB64}"`)
    .replaceAll('src="assets/qr-audit.svg"', `src="${qrData}"`);
  if (/src="assets\//.test(html)) throw new Error("flyer front references an asset that wasn't inlined");
  return { css, html };
}
