import * as THREE from "three";

// A flat text label (rack names, VR menu buttons).
export function label(txt, wd, ht, bg) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = Math.round(256 * ht / wd);
  const x = c.getContext("2d");
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); }
  x.fillStyle = "#fff"; x.font = "bold " + Math.round(c.height * .45) + "px sans-serif";
  x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(txt, c.width / 2, c.height / 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(wd, ht), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
}
