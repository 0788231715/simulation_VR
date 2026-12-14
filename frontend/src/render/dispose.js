// Freeing GPU memory when a scene part is rebuilt (bench, rack, range, FIBUA town, equipment viewer).
// group.clear() only detaches objects; their geometries, materials, textures and skeleton bone textures stay
// on the GPU until disposed. Resources used by more than one build (cached textures, shared building
// materials, character body geometry, the merged rifle) are registered with keep() and never disposed here.
const kept = new WeakSet();

export function keep(...resources) {
  for (const r of resources) if (r) kept.add(r);
  return resources[0];
}

const TEX_KEYS = ["map", "normalMap", "roughnessMap", "metalnessMap", "aoMap", "emissiveMap", "alphaMap", "bumpMap", "lightMap", "displacementMap"];

function freeMaterial(m, done) {
  if (!m || kept.has(m) || done.has(m)) return;
  done.add(m);
  for (const k of TEX_KEYS) { const t = m[k]; if (t && t.isTexture && !kept.has(t) && !done.has(t)) { done.add(t); t.dispose(); } }
  m.dispose();
}

// Dispose everything under root (root included) that is not kept. The objects are not removed from their parent.
export function disposeTree(root) {
  const done = new Set();
  root.traverse(o => {
    if (o.geometry && !kept.has(o.geometry) && !done.has(o.geometry)) { done.add(o.geometry); o.geometry.dispose(); }
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => freeMaterial(m, done));
    if (o.isSkinnedMesh && o.skeleton && !done.has(o.skeleton)) { done.add(o.skeleton); o.skeleton.dispose(); }
  });
}

// Dispose and detach all children of a group (the usual "rebuild" case).
export function clearGroup(g) {
  for (const c of [...g.children]) disposeTree(c);
  g.clear();
}
