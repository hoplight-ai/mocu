#!/usr/bin/env node
// leak:check — a banned-string gate that keeps personal data out of this public repo.
//
// This repo is a scrubbed public mirror of a private working repo. The scrub removed real
// names, phone numbers, addresses, booking references and credentials; this gate exists so
// they cannot come back in a future commit. It fails (exit 1) on:
//
//   1. Generic PII shapes: phone-number formats, tel:/sms: links outside the reserved
//      fictional 555-01XX range, personal email addresses, street-address shapes.
//   2. Credential shapes: JWTs, cloud/API key prefixes, private key blocks.
//   3. A hashed banned-token list. The tokens are the specific names, numbers and booking
//      codes that were scrubbed out of the original. They are stored as salted sha256
//      prefixes precisely so this file does not itself republish them. A hit prints the
//      matching word as found in YOUR file, so the failure is actionable.
//
// Run:  node scripts/leak-check.mjs        (scans the repo root this script lives under)

import { readdirSync, readFileSync } from "node:fs";
import { join, extname, dirname, relative } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

export const TOKEN_HASHES = new Set(["4d40da75a0d1a3756a79b6b9","0035a2e65d6ab1db2e655f3b","de2a79d31cc10c2a72a713bd","871ca5afd348620cce9a3be7","193a577e1171c313878051c5","2b87c3bd4596533da000579b","0c2c38d6ccbd0f4b238da3f9","0e4f0c489a0299dc4e953e02","784db4c735d60f50f4739578","b4d82595aee4542c07fda4d7","a79a0a8db437906d13e4bdbb","a51cd1acdafd2c0d2dc97f4e","97297790ac38af8666fd7b60","6f8e2ee7cbe96ca5fb366a2c","3bb540b1692b18c9a054944e","3cd5a8db8958af07e30361c6","aea0bf8e822c86afde7ff837","ff6803b1fb872013c1a8f1ba","6a888e3bc8211b9cad565f0b","48b006a0b7416524ed4c222c","097147655f2b4d5152d7e878","b5c0cb5ddead98ada87124da","35a6a5dcbc648ab7bbb888ab","6288501f6a4892b52b204d68","fa0820d5d15767f8f7c11724","cd762515ee5f2ad394942b23","c2aba57e911d4cb84adf6afd","f9910508eea7c74fa4adb875"]);
export const PAIR_HASHES = new Set(["30f8323bbca7c3d2feec77cb","65fceaa36dc513f423777498"]);
export const DIGIT_HASHES = new Set(["9a11fe0d556624de0b56e741","6d417a2734438f6babb20139","904bd9d5130a26c2dce14a0a","92c83fc82bb210843814fc32","a3c1d38da556a3930280c92d","1a90878151e5221614c23838","846649828476a0b12a2db90d","e03dffb0630193f8d5081d99","7f060781071461c5511ddd2e","d2c77ca1b2ad653c88321920","81134f27fe868fa1be9f71e9","ce0d3ad30b906728f96ce671","e06824d77511e2f35b75483e","b7d7c8e28a4e10a4b4431c7d","1dfd009e93dcae52e3774636","5fd2dd322fdaba8189d41f06"]);

const hash = (s) => createHash("sha256").update("pub1:" + s).digest("hex").slice(0, 24);

// The fictional placeholder phone range this template uses on purpose.
const FICTIONAL = (digits) => /^(\+?1)?55501\d{2}$/.test(digits) || digits.includes("55501");

const REGEXES = [
  ["tel/sms link", /\b(?:tel|sms):\+?[\d,+]{7,}/gi, (m) => FICTIONAL(m.replace(/\D/g, ""))],
  ["phone(formatted)", /(?<![\d.\w-])(?:\+?1[-.\s])?(?:\(\d{3}\)\s?|\d{3}[-.])\d{3}[-.]\d{4}(?![\d\w-])/g, (m) => FICTIONAL(m.replace(/\D/g, ""))],
  ["phone(+34)", /\+34[\s.-]?\d{2,3}[\s.-]?\d{2,3}[\s.-]?\d{2,4}\b/g, () => false],
  ["email(personal)", /\b[A-Za-z0-9._%+-]+@(?!hoplight\.ai)(?!anthropic\.com)(?!example\.(?:com|org))(?!users\.noreply\.github\.com)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+\b/g, () => false],
  ["street-address", /\b\d{2,5}\s+(?:NE|NW|SE|SW)\s+\w+(?:\s\w+)?\s+(?:Ave|St|Blvd|Rd|Avenue|Street)\b/gi, () => false],
  ["key(JWT)", /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, () => false, true],
  ["key(supabase)", /\bsb(?:_secret_|p_)[A-Za-z0-9]{16,}/g, () => false, true],
  ["key(github)", /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}/g, () => false, true],
  ["key(aws)", /\bAKIA[0-9A-Z]{16}\b/g, () => false, true],
  ["key(slack)", /\bxox[baprs]-[A-Za-z0-9-]{10,}/g, () => false, true],
  ["key(anthropic/openai)", /\bsk-(?:ant-)?[A-Za-z0-9_-]{24,}/g, () => false, true],
  ["key(google)", /\bAIza[0-9A-Za-z_-]{35}\b/g, () => false, true],
  ["key(pem)", /-----BEGIN [A-Z ]*PRIVATE KEY-----/g, () => false, true],
];

const SKIP_DIRS = new Set([".git", "node_modules", ".next", "dist", "out"]);
const BINARY_EXT = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".woff", ".woff2", ".ttf",
  ".otf", ".zip", ".pdf", ".mp3", ".mp4",
]);
// Authorship is allowed; strip before token matching.
const ALLOWED = [/whit pendergast/gi];

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SELF = relative(ROOT, fileURLToPath(import.meta.url));

let hits = 0;
function record(label, where, snippet) {
  hits++;
  console.log(`LEAK ${label} ${where}${snippet !== undefined ? " :: " + snippet : ""}`);
}

function scanLine(rawLine, where) {
  for (const [label, re] of REGEXES.filter((r) => r[3])) {
    re.lastIndex = 0;
    if (re.test(rawLine)) record(label, where); // never print a key-shaped match
  }
  // Strip long base64 runs before the text scan (embedded audio/images).
  const line = rawLine.length > 2000 ? rawLine.replace(/[A-Za-z0-9+/=_-]{80,}/g, " ") : rawLine;
  let clean = line;
  for (const a of ALLOWED) clean = clean.replace(a, "");
  for (const [label, re, exempt, secret] of REGEXES) {
    if (secret) continue;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(clean))) {
      if (!exempt(m[0])) record(label, where, m[0]);
    }
  }
  const words = clean.toLowerCase().match(/[a-z0-9]{4,}/g) || [];
  for (let i = 0; i < words.length; i++) {
    if (TOKEN_HASHES.has(hash(words[i]))) record("banned-token", where, words[i]);
    if (i + 1 < words.length && PAIR_HASHES.has(hash(words[i] + " " + words[i + 1]))) {
      record("banned-token-pair", where, words[i] + " " + words[i + 1]);
    }
  }
  const digitRuns = clean.replace(/[\s().+-]/g, "").match(/\d{9,14}/g) || [];
  for (const run of digitRuns) {
    for (let len = 10; len <= 11; len++) {
      for (let i = 0; i + len <= run.length; i++) {
        if (DIGIT_HASHES.has(hash(run.slice(i, i + len)))) {
          record("banned-number", where, "digit run of length " + len);
        }
      }
    }
  }
}

function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      walk(join(dir, e.name));
    } else if (e.isFile()) {
      const p = join(dir, e.name);
      if (relative(ROOT, p) === SELF) continue; // the hash list is not a leak
      if (BINARY_EXT.has(extname(p).toLowerCase())) continue;
      let text;
      try { text = readFileSync(p, "utf8"); } catch { continue; }
      if (text.includes("\0")) continue;
      const rel = relative(ROOT, p);
      const lines = text.split("\n");
      for (let i = 0; i < lines.length; i++) scanLine(lines[i], `${rel}:${i + 1}`);
    }
  }
}

walk(ROOT);
if (hits) {
  console.log(`\nleak:check FAILED — ${hits} hit(s). Nothing personal ships from this repo.`);
  process.exit(1);
}
console.log("leak:check clean — 0 hits");
