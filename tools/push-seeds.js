#!/usr/bin/env node
"use strict";

const cp = require("child_process");
const fs = require("fs");
const path = require("path");

function arg(name, fallback) {
  const i = process.argv.indexOf("--" + name);
  if (i === -1 || i + 1 >= process.argv.length) return fallback;
  return process.argv[i + 1];
}

const repoRoot = path.resolve(__dirname, "..");
const poolPath = path.resolve(arg("pool", path.join(repoRoot, "seeds.json")));
if (!fs.existsSync(poolPath)) {
  console.error("[push-seeds] No se encontró el archivo de semillas en: " + poolPath);
  process.exit(1);
}

try {
  const raw = JSON.parse(fs.readFileSync(poolPath, "utf8"));
  const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.seeds) ? raw.seeds : []);
  const count = list.length;
  console.log("[push-seeds] Publicando " + count + " semillas a GitHub (rama seeds)...");

  const blob = cp.execSync("git hash-object -w " + JSON.stringify(poolPath), { cwd: repoRoot }).toString().trim();
  const treeInput = "100644 blob " + blob + "\tseeds.json\n";
  const tree = cp.spawnSync("git", ["mktree"], { cwd: repoRoot, input: treeInput, encoding: "utf8" }).stdout.trim();
  if (!tree) throw new Error("no se pudo crear tree");

  cp.execSync("git fetch origin seeds", { cwd: repoRoot, stdio: "inherit" });
  const parent = cp.execSync("git rev-parse origin/seeds", { cwd: repoRoot, encoding: "utf8" }).toString().trim();
  const msg = "seeds: pool " + count + " " + new Date().toISOString();
  const commit = cp.spawnSync("git", ["commit-tree", tree, "-p", parent, "-m", msg], { cwd: repoRoot, encoding: "utf8" }).stdout.trim();
  if (!commit) throw new Error("no se pudo crear commit");

  cp.execSync("git push origin " + commit + ":seeds", { cwd: repoRoot, stdio: "inherit" });
  console.log("[push-seeds] ¡Éxito! Rama seeds actualizada en GitHub (" + count + " semillas).");
} catch (e) {
  console.error("[push-seeds] Error publicando semillas:", e && e.message || e);
  process.exit(1);
}
