// Builds the web-ready character files in public/assets/characters/ from the free CC0 Quaternius packs.
//
//   node tools/build-characters.mjs <Universal Base Characters[Standard] folder> <Universal Animation Library[Standard] folder>
//
// Sources (both CC0 1.0, by Quaternius, downloaded from quaternius.itch.io, free "Standard" versions):
//   Universal Base Characters  - Superhero_Male_FullBody / Superhero_Female_FullBody (glTF, 65-bone UE-style skeleton)
//   Universal Animation Library - UAL1_Standard.glb (same skeleton, no root motion)
// What it does: simplifies the bodies to about a third of the triangles, textures 2048 PNG -> 1024 JPEG (normal/roughness 512), keeps only the animations the trainer uses,
// drops the preview mannequin, resamples keyframes and applies meshopt compression.
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune, resample, textureCompress, meshopt, weld, simplify } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { mkdirSync, statSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const [ubc, ual] = process.argv.slice(2);
if (!ubc || !ual) { console.error("usage: node tools/build-characters.mjs <base-characters-dir> <animation-library-dir>"); process.exit(1); }
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "assets", "characters");
mkdirSync(out, { recursive: true });

await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
const kb = f => Math.round(statSync(f).size / 1024) + " KB";

// The pack's .gltf files name some images "X_png.png" while the folder holds "X.png": resolve those on read.
async function readFixed(dir, file) {
  const json = JSON.parse(readFileSync(join(dir, file), "utf8")), resources = {};
  for (const b of json.buffers || []) resources[b.uri] = readFileSync(join(dir, b.uri));
  for (const im of json.images || []) {
    let u = decodeURIComponent(im.uri);
    if (!existsSync(join(dir, u)) && u.endsWith("_png.png")) u = u.replace(/_png\.png$/, ".png");
    resources[im.uri] = readFileSync(join(dir, u));
  }
  return io.readJSON({ json, resources });
}

export const KEEP_CLIPS = [
  "Idle_Loop", "Idle_Talking_Loop", "Walk_Loop", "Jog_Fwd_Loop", "Sprint_Loop", "Crouch_Idle_Loop", "Crouch_Fwd_Loop",
  "Pistol_Idle_Loop", "Pistol_Aim_Neutral", "Hit_Chest", "Death01", "Sitting_Idle_Loop", "Fixing_Kneeling", "PickUp_Table", "Interact",
];

for (const [src, name] of [["Superhero_Male_FullBody", "male"], ["Superhero_Female_FullBody", "female"]]) {
  const doc = await readFixed(join(ubc, "Base Characters", "Godot - UE"), src + ".gltf");
  await doc.transform(
    weld(), dedup(),
    // ~14k -> ~5k triangles: plenty at training distances and keeps a dozen people affordable on integrated GPUs
    simplify({ simplifier: MeshoptSimplifier, ratio: .35, error: .002, lockBorder: true }),
    textureCompress({ encoder: sharp, targetFormat: "jpeg", resize: [1024, 1024], slots: /^baseColorTexture$/, quality: 85 }),
    textureCompress({ encoder: sharp, targetFormat: "jpeg", resize: [512, 512], slots: /^(normalTexture|metallicRoughnessTexture)$/, quality: 88 }),
    prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  const f = join(out, name + ".glb"); await io.write(f, doc); console.log(name, kb(f));
}

const anim = await io.read(join(ual, "Unreal-Godot", "UAL1_Standard.glb"));
const root = anim.getRoot();
for (const a of root.listAnimations()) if (!KEEP_CLIPS.includes(a.getName())) a.dispose();
for (const n of root.listNodes()) if (n.getMesh()) { n.setMesh(null); n.setSkin(null); }
for (const m of root.listMeshes()) m.dispose();
await anim.transform(resample({ tolerance: 1e-4 }), prune({ keepLeaves: true }), dedup(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
const missing = KEEP_CLIPS.filter(c => !root.listAnimations().some(a => a.getName() === c));
if (missing.length) { console.error("missing clips:", missing); process.exit(1); }
const f = join(out, "animations.glb"); await io.write(f, anim); console.log("animations", root.listAnimations().length, "clips", kb(f));
