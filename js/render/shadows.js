// Who casts and who receives a shadow: the one place that sets castShadow and receiveShadow.
// Every builder calls setShadows(root) on what it has made. With no shadow-casting light (the default look today) the
// flags change nothing.
const FLAGS = { both: [true, true], cast: [true, false], receive: [false, true], none: [false, false] };

// 'both' | 'cast' | 'receive' | 'none' for one material: what its role says (js/render/materials.js), else by kind:
// a visible, opaque, lit surface does both, anything unlit or see-through neither.
export function shadowRule(m) {
  if (!m || Array.isArray(m)) return 'none';
  if (m.userData.shadow) return m.userData.shadow;
  return m.visible && !m.transparent && (m.isMeshLambertMaterial || m.isMeshStandardMaterial) ? 'both' : 'none';
}

// One mesh: by its material, or by `rule`.
export function flagShadows(mesh, rule = null) {
  [mesh.castShadow, mesh.receiveShadow] = FLAGS[rule || shadowRule(mesh.material)];
}

// Every mesh under `root`. Returns root.
export function setShadows(root, rule = null) {
  root.traverse((o) => {
    if (o.isMesh) flagShadows(o, rule);
  });
  return root;
}
