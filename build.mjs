// Build: injects the logo into the page, copies core.js for the browser, then bundles one paste-ready dist/worker.js.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { execSync } from "node:child_process";
import { extractFront } from "./extract_front.mjs";
const logo = readFileSync("src/logo.b64", "utf8").trim();
const page = readFileSync("src/page.src.html", "utf8");
if (!page.includes("{{LOGO}}") || !page.includes("{{QR}}")) throw new Error("logo/QR placeholder missing");
const qr = readFileSync("src/qr.svg", "utf8").trim().replace(/`/g, "");
if (!qr.startsWith("<svg")) throw new Error("qr.svg missing");
const front = extractFront({ logoB64: readFileSync("src/logo-full.png", { encoding: "base64" }), qrSvg: qr });
if (!page.includes("/*{{FRONT}}*/null")) throw new Error("front placeholder missing");
const frontJson = JSON.stringify(front).replace(/</g, "\\u003c");
writeFileSync("src/page.html", page.replaceAll("{{LOGO}}", logo).replace("{{QR}}", qr).replace("/*{{FRONT}}*/null", () => frontJson));
writeFileSync("src/core.js.txt", readFileSync("src/core.js", "utf8"));
if (/—/.test(page + readFileSync("src/worker.js", "utf8"))) throw new Error("em dash found in source");
mkdirSync("dist", { recursive: true });
// Version stamp shown at /api/health: the Git commit Cloudflare built (or "local") and the build time.
let sha = process.env.WORKERS_CI_COMMIT_SHA || "";
if (!sha) { try { sha = execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch {} }
const build = JSON.stringify((sha ? sha.slice(0, 7) : "local") + " " + new Date().toISOString().slice(0, 16) + "Z");
execSync(`npx esbuild src/worker.js --bundle --format=esm --target=es2022 --loader:.html=text --loader:.txt=text --define:__BUILD__='${build}' --outfile=dist/worker.js --log-level=warning`, { stdio: "inherit" });
const out = readFileSync("dist/worker.js", "utf8");
writeFileSync("dist/worker.js", "// OnCall Local Google Visibility Calculator. Paste this whole file into a Cloudflare Worker (see README).\n" + out);
console.log("dist/worker.js", (out.length / 1024).toFixed(0) + " KB");
