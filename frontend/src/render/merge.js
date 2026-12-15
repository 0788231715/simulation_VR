// Static display copies: a model made of many part meshes drawn as one mesh per material.
// Used where the parts never move on their own (weapons standing in the rack): fewer draw calls in the main pass
// and the shadow pass. The part model itself is kept for whatever needs single parts (the held weapon, the drills).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const KEEP = new Set(["position", "normal", "uv"]);
const inv = new THREE.Matrix4(), rel = new THREE.Matrix4();

// Returns a group with root's transform and userData, holding one merged mesh per material. The part geometries are
// disposed unless keepSource is set (when the parts stay in use as hidden hit volumes); materials are reused.
// Meshes that are invisible or see-through (hit boxes, labels) are left out. Vertex colours are kept for materials
// that use them (white where a part has none).
export function mergeByMaterial(root, { keepSource = false } = {}) {
  root.updateMatrixWorld(true);
  inv.copy(root.matrixWorld).invert();
  const byMat = new Map();
  root.traverse(o => {
    if (!o.isMesh || !o.material || Array.isArray(o.material) || o.material.visible === false || o.material.transparent) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    const colours = !!o.material.vertexColors;
    for (const k of Object.keys(g.attributes)) if (!KEEP.has(k) && !(colours && k === "color")) g.deleteAttribute(k);
    if (colours && !g.attributes.color) g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.morphAttributes = {};
    g.applyMatrix4(rel.multiplyMatrices(inv, o.matrixWorld));
    (byMat.get(o.material) || byMat.set(o.material, []).get(o.material)).push(g);
  });
  const out = new THREE.Group();
  out.position.copy(root.position); out.quaternion.copy(root.quaternion); out.scale.copy(root.scale);
  out.userData = { ...root.userData };
  for (const [mat, geos] of byMat) {
    const merged = mergeGeometries(geos);
    geos.forEach(g => g.dispose());
    if (!merged) continue;
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = true; m.receiveShadow = true;
    out.add(m);
  }
  if (!keepSource) root.traverse(o => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
  return out;
}
