#!/usr/bin/env node
// The gate for a repo with no build step. What it catches is the failure this app actually
// has: a hand-edit that breaks the inline <script>, which ships a page that loads and renders
// nothing. Node standard library only, deliberately — nothing to install, nothing to rot.

import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
function check(name, ok, detail) {
  if (ok) { passed++; console.log(`PASS  ${name}`); }
  else { failed++; console.log(`FAIL  ${name}\n      ${detail || ""}`); }
}

const ASSETS = [
  "mocu-sitter-app.html", "mocu-sw.js", "api/mocu-log.js", "mocu-manifest.json",
  "mocu-icon-180.png", "mocu-icon-192.png", "mocu-icon-512.png", "mocu-card-1200x630.png",
  "supabase/migrations/0001_mocu_log.sql", "scripts/leak-check.mjs",
  "figures/01-pen-anatomy.jpg", "figures/02-needle-parts.jpg", "figures/03-fig-a-attach.jpg",
  "figures/04-fig-c-dial-2.jpg", "figures/05-fig-d-caps.jpg", "figures/06-fig-e-safety-test.jpg",
  "figures/07-fig-f-dose-window.jpg", "figures/08-fig-g-insert.jpg", "figures/09-fig-h-10sec.jpg",
];
for (const a of ASSETS) check(`asset present: ${a}`, existsSync(join(ROOT, a)));

function parses(name, code, ext) {
  const dir = mkdtempSync(join(tmpdir(), "mocu-ci-"));
  const f = join(dir, "check" + ext);
  writeFileSync(f, code);
  const r = spawnSync("node", ["--check", f], { encoding: "utf8" });
  rmSync(dir, { recursive: true, force: true });
  check(`js parses: ${name}`, r.status === 0, (r.stderr || "").split("\n")[0]);
}

const html = readFileSync(join(ROOT, "mocu-sitter-app.html"), "utf8");
const m = html.match(/<script>([\s\S]*)<\/script>/);
check("page has an inline <script>", !!m);
if (m) parses("mocu-sitter-app.html inline script", m[1], ".js");
parses("mocu-sw.js", readFileSync(join(ROOT, "mocu-sw.js"), "utf8"), ".js");
// the API route is an ES module
{
  const dir = mkdtempSync(join(tmpdir(), "mocu-ci-"));
  const f = join(dir, "check.mjs");
  writeFileSync(f, readFileSync(join(ROOT, "api", "mocu-log.js"), "utf8"));
  const r = spawnSync("node", ["--check", f], { encoding: "utf8" });
  rmSync(dir, { recursive: true, force: true });
  check("js parses: api/mocu-log.js", r.status === 0, (r.stderr || "").split("\n")[0]);
}
// every figure the page references exists
for (const ref of html.match(/figures\/[\w.-]+\.jpg/g) || []) {
  check(`referenced figure exists: ${ref}`, existsSync(join(ROOT, ref)));
}
// the service worker precaches the page it falls back to
const sw = readFileSync(join(ROOT, "mocu-sw.js"), "utf8");
check("sw precaches the page", sw.includes("./mocu-sitter-app.html"));

// The home-screen icon is the assertion that earns its place here. It pointed at
// figures/01-pen-anatomy.jpg — a photograph of an insulin pen — which is a real file, so every
// "does the referenced file exist" check passed while the sitter's phone showed a syringe.
// Existence was never the question; what the file IS was.
const touch = html.match(/rel="apple-touch-icon" href="([^"]+)"/);
check("page declares a touch icon", !!touch);
if (touch) {
  check(`touch icon is a PNG icon, not a photograph: ${touch[1]}`,
        /^mocu-icon-\d+\.png$/.test(touch[1]),
        `apple-touch-icon points at ${touch[1]}. It must be one of the generated mocu-icon-*.png files; scripts/mocu-icons.mjs renders them.`);
  check(`touch icon exists: ${touch[1]}`, existsSync(join(ROOT, touch[1])));
}

// The delivery banner is the one thing on this page that claims something about the world
// outside the house, and nothing fetches it — the date and the tracking number are typed in.
// A banner that is switched on with a missing or malformed date does not error; it renders
// "Arriving soon" forever, or silently never goes amber, which is the same defect class as
// the insulin-pen icon: real values, real render, wrong thing on the sitter's phone.
const del = html.match(/var DELIVERY = (\{[\s\S]*?\n\});/);
check("page declares a DELIVERY block", !!del);
if (del) {
  let cfg = null;
  // Strip the trailing // comments without eating the // in https://.
  try { cfg = new Function("return " + del[1].replace(/(^|[^:])\/\/[^\n]*/g, "$1"))(); } catch {}
  check("the DELIVERY block parses", !!cfg);
  if (cfg && cfg.on) {
    check("delivery eta is an ISO date", /^\d{4}-\d{2}-\d{2}$/.test(cfg.eta || ""),
          `eta is ${JSON.stringify(cfg.eta)}; without YYYY-MM-DD the banner never goes late.`);
    check("delivery status is one the banner renders",
          ["in transit", "out for delivery", "delayed", "delivered"]
            .includes(String(cfg.status || "").toLowerCase()),
          `status is ${JSON.stringify(cfg.status)}`);
    check("a delivered banner carries the date it landed",
          String(cfg.status).toLowerCase() !== "delivered" ||
            /^\d{4}-\d{2}-\d{2}$/.test(cfg.deliveredOn || cfg.eta || ""),
          "status is 'delivered' with no deliveredOn and no eta, so it never clears.");
    if (cfg.tracking) {
      check("the tracking link is an absolute carrier URL",
            /^https:\/\//.test(cfg.trackingUrl || ""), String(cfg.trackingUrl));
    }
  }
}

// A relative og:image renders as a blank card in iMessage and reports no error anywhere.
const og = html.match(/property="og:image" content="([^"]+)"/);
check("page declares an og:image", !!og);
if (og) check("og:image is an absolute URL", /^https:\/\//.test(og[1]), og[1]);

// A manifest that 404s is worse than none: the browser offers to install the app and then
// installs it unnamed.
const mf = html.match(/rel="manifest" href="([^"]+)"/);
check("page links a manifest", !!mf);
if (mf) {
  const mfPath = join(ROOT, mf[1]);
  check(`the manifest it links exists: ${mf[1]}`, existsSync(mfPath));
  if (existsSync(mfPath)) {
    let j = null;
    try { j = JSON.parse(readFileSync(mfPath, "utf8")); } catch {}
    check("the manifest parses", !!j);
    if (j) {
      check("the manifest names the app", !!j.name && !!j.short_name);
      check("the manifest asks for a standalone launch", j.display === "standalone");
      check("the manifest carries 192 and 512 icons", (j.icons || []).length >= 2);
      for (const ic of j.icons || []) {
        check(`manifest icon ${ic.sizes} exists: ${ic.src}`, existsSync(join(ROOT, ic.src)));
      }
    }
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
