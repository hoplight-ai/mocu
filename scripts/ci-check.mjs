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
  "mocu-sitter-app.html", "mocu-sw.js", "api/mocu-log.js",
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

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
