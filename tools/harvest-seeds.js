#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const SVC_DIR = path.join(__dirname, "vendor", "xuper");

function arg(name, fallback) {
  const i = process.argv.indexOf("--" + name);
  if (i === -1 || i + 1 >= process.argv.length) return fallback;
  return process.argv[i + 1];
}
function has(name) { return process.argv.indexOf("--" + name) !== -1; }

const OUT_FILE = path.resolve(arg("out", path.join(__dirname, "..", "dist", "seeds", "seeds.json")));
const POOL_FILE = path.resolve(arg("pool", OUT_FILE));
const CONCURRENCY = Math.max(1, parseInt(arg("concurrency", "10"), 10) || 10);
const TIMEOUT_MS = Math.max(5000, parseInt(arg("timeout-ms", "15000"), 10) || 15000);
const MIN_KEEP = Math.max(0, parseInt(arg("min-keep", "0"), 10) || 0);
const MAX = Math.max(1, parseInt(arg("max", "200"), 10) || 200);
const TTL_HOURS = Math.max(1, parseFloat(arg("ttl-hours", "8")) || 8);
const CHECK_ONLY = has("check-only");
const SOFT_FAIL = has("soft-fail");

const DEFAULT_SOURCES = [
  "https://raw.githubusercontent.com/germanjh/data-sync/seeds/seeds.json",
  "https://raw.githubusercontent.com/rsanjuan87/xutv/seeds/seeds.json",
  "https://raw.githubusercontent.com/marelizal/ztv-dist/seeds/seeds.json",
  "https://raw.githubusercontent.com/cristianco7/XUPER-HYDRA-PORT-WEBOS/seeds/seeds.json",
];

const extra = (process.env.ZTV_SEED_SOURCES || "").split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
const SOURCES = Array.from(new Set(DEFAULT_SOURCES.concat(extra)));

function log(msg) { console.log("[harvest] " + msg); }
function nowSec() { return Math.floor(Date.now() / 1000); }

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

function readPool(file) {
  const raw = readJson(file);
  const list = raw && raw.seeds ? raw.seeds : raw;
  return Array.isArray(list) ? list : [];
}

function usable(entry, at) {
  if (!entry || !entry.userId || !entry.userToken || !entry.sn) return false;
  if (typeof entry.exp === "number" && entry.exp > 0 && entry.exp - at < 600) return false;
  return true;
}

function fetchText(url, timeoutMs = 15000) {
  return new Promise((resolve) => {
    const mod = url.startsWith("https:") ? require("https") : require("http");
    const req = mod.get(url, { timeout: timeoutMs, headers: { "User-Agent": "ztv-seed-harvest/1" } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(fetchText(res.headers.location, timeoutMs));
      }
      let d = "";
      res.setEncoding("utf8");
      res.on("data", (c) => { d += c; if (d.length > 5_000_000) req.destroy(); });
      res.on("end", () => resolve(res.statusCode === 200 ? d : ""));
    });
    req.on("error", () => resolve(""));
    req.on("timeout", () => { try { req.destroy(); } catch {} resolve(""); });
  });
}

async function loadSources() {
  const out = [];
  for (const url of SOURCES) {
    const txt = await fetchText(url);
    if (!txt) { log("fuente vacía/error: " + url); continue; }
    try {
      const raw = JSON.parse(txt);
      const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.seeds) ? raw.seeds : []);
      const good = list.filter((s) => s && s.userId && s.userToken);
      log("fuente " + url + " -> " + good.length + " semillas");
      for (const s of good) out.push(s);
    } catch {
      log("fuente JSON inválido: " + url);
    }
  }
  return out;
}

function normalizeSeed(s) {
  const at = nowSec();
  return {
    sn: String(s.sn || "").toLowerCase(),
    userId: String(s.userId),
    userToken: String(s.userToken),
    mintedAt: s.mintedAt || at,
    exp: s.exp || (at + Math.round(TTL_HOURS * 3600)),
  };
}

function dedupe(list) {
  const bySn = new Map();
  for (const s of list) {
    const n = normalizeSeed(s);
    if (!n.sn || !n.userId || !n.userToken) continue;
    const prev = bySn.get(n.sn);
    if (!prev || (n.mintedAt || 0) >= (prev.mintedAt || 0)) bySn.set(n.sn, n);
  }
  return Array.from(bySn.values());
}

function validateOne(seed) {
  return new Promise((resolve) => {
    const code = `
const magis = require(${JSON.stringify(path.join(SVC_DIR, "magis.js"))});
const seed = ${JSON.stringify(seed)};
magis.session.ready = true;
magis.session.userId = seed.userId;
magis.session.userToken = seed.userToken;
magis.session.sn = seed.sn || '';
magis.session.snToken = '';
magis.session.usesSeed = true;
magis.session.seed = seed;
magis.session.at = Date.now();
magis.session.busy = false;
magis.session.lastError = '';
magis.ensureSession = (cb) => cb(null, magis.session);
magis.refreshSeeds = (cb) => cb && cb(null, false);
const timer = setTimeout(() => { console.log(JSON.stringify({status:'timeout'})); process.exit(0); }, ${Math.max(3000, TIMEOUT_MS - 1000)});
magis.home('movies', 1, (err, data) => {
  clearTimeout(timer);
  if (err) {
    const msg = String(err && (err.message || err));
    const code = (err && err.portalCode) || (msg.match(/portal\\d+|aaa\\d+/i)||[])[0] || null;
    console.log(JSON.stringify({status:'error', code, msg: msg.slice(0,140)}));
  } else {
    const items = (data && data.items) ? data.items.length : (Array.isArray(data) ? data.length : 0);
    console.log(JSON.stringify({status: items > 0 ? 'ok' : 'empty', items}));
  }
  process.exit(0);
});
`;
    const child = spawn(process.execPath, ["-e", code], {
      cwd: path.join(__dirname, ".."),
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, ZTV_SEEDS_USE_LOCAL: "1" },
    });
    let out = "";
    let errOut = "";
    const killer = setTimeout(() => { try { child.kill("SIGKILL"); } catch {} }, TIMEOUT_MS + 2000);
    child.stdout.on("data", (d) => { out += d.toString(); if (out.length > 20000) out = out.slice(-20000); });
    child.stderr.on("data", (d) => { errOut += d.toString(); if (errOut.length > 20000) errOut = errOut.slice(-20000); });
    child.on("close", () => {
      clearTimeout(killer);
      const combined = out + "\n" + errOut;
      const m = combined.match(/\{[^\n]*"status"[^\n]*\}/g);
      let last = null;
      if (m) { try { last = JSON.parse(m[m.length - 1]); } catch {} }
      if (!last) {
        const cm = combined.match(/portal\d+|aaa\d+/i);
        last = { status: "error", code: cm ? cm[0] : "unknown", msg: "no-json" };
      }
      resolve(last);
    });
  });
}

async function validateMany(seeds) {
  const results = new Array(seeds.length);
  let next = 0;
  let active = 0;
  let done = 0;
  async function worker() {
    while (true) {
      const i = next++;
      if (i >= seeds.length) return;
      const r = await validateOne(seeds[i]);
      results[i] = r;
      done++;
      if (r && r.status === "ok") active++;
      if (done % 10 === 0 || done === seeds.length) {
        log(`progreso ${done}/${seeds.length} activas=${active}`);
      }
    }
  }
  const workers = [];
  for (let i = 0; i < Math.min(CONCURRENCY, seeds.length); i++) workers.push(worker());
  await Promise.all(workers);
  return results;
}

function writePool(seeds) {
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify({ at: Date.now(), seeds }, null, 1) + "\n");
  log("pool escrito en " + OUT_FILE + " (" + seeds.length + " semillas)");
}

async function main() {
  const existing = readPool(POOL_FILE).map(normalizeSeed).filter(s => s.sn && s.userId && s.userToken);
  log("pool local: " + existing.length + " semillas (" + POOL_FILE + ")");

  const remote = await loadSources();
  const candidates = dedupe(existing.concat(remote));
  log("candidatas únicas (local+remotas): " + candidates.length);

  if (!candidates.length) {
    log("sin candidatas");
    if (SOFT_FAIL) process.exit(0);
    process.exit(1);
  }

  if (CHECK_ONLY) {
    // Only report; do not mutate.
    log("check-only: no se valida ni escribe");
    process.exit(0);
  }

  const results = await validateMany(candidates);
  const active = [];
  const dead = [];
  for (let i = 0; i < candidates.length; i++) {
    const r = results[i] || { status: "error", code: "unknown" };
    if (r.status === "ok") active.push(candidates[i]);
    else dead.push({ sn: candidates[i].sn, code: r.code || r.status });
  }

  log("resultado: activas=" + active.length + " muertas=" + dead.length + " total=" + candidates.length);

  if (!active.length) {
    log("no se encontraron semillas activas; conservo pool anterior");
    // Keep existing file untouched when nothing active found (avoid wiping pool on transient network issues).
    process.exit(SOFT_FAIL ? 0 : 2);
  }

  // Sort newest first, cap.
  active.sort((a, b) => (b.mintedAt || 0) - (a.mintedAt || 0));
  const finalPool = active.slice(0, MAX);
  writePool(finalPool);
}

main().catch((e) => {
  console.error("[harvest] error:", e && e.stack || e);
  process.exit(SOFT_FAIL ? 0 : 1);
});
