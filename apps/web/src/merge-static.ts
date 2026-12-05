import { Matrix, Mesh, VertexData, type TransformNode } from "@babylonjs/core";

/**
 * Matrix that takes a mesh's local vertices into `root`'s local space.
 * Babylon's `A.multiply(B)` is B × A, so `meshWorld.multiply(toRoot)` is
 * toRoot × meshWorld, which is the world-to-root transform we want.
 *
 * CAD kit parts are clones that share one geometry. Always copy vertices
 * before applying this, or the first bake mutates every other clone (and
 * the template) and the merged beds, trees and bushes collapse to the
 * farm origin — the tower.
 */
export function meshToRootMatrix(meshWorld: Matrix, rootWorld: Matrix): Matrix {
  return meshWorld.multiply(Matrix.Invert(rootWorld));
}

/**
 * Fold many small static props (matched by `pattern`) into one mesh per
 * material, in `root`'s own space. Moving parts not matched by `pattern`
 * stay separate.
 */
export function mergeStaticProps(root: TransformNode, pattern: RegExp, label: string): void {
  root.computeWorldMatrix(true);
  const rootWorld = root.getWorldMatrix().clone();
  const groups = new Map<unknown, Mesh[]>();
  for (const node of root.getChildMeshes(false)) {
    const mesh = node as Mesh;
    if (!pattern.test(mesh.name) || mesh.getTotalVertices() <= 0 || !mesh.material) continue;
    const list = groups.get(mesh.material) ?? [];
    list.push(mesh);
    groups.set(mesh.material, list);
  }
  let n = 0;
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue;
    const parts: VertexData[] = [];
    let verts = 0;
    for (const mesh of meshes) {
      verts += mesh.getTotalVertices();
      // copyWhenShared + forceCopy: kit clones share a Geometry with the CAD
      // template. Transforming an extracted view would move every clone.
      const data = VertexData.ExtractFromMesh(mesh, true, true);
      data.transform(meshToRootMatrix(mesh.computeWorldMatrix(true), rootWorld));
      parts.push(data);
    }
    const first = parts[0]!;
    const merged = new Mesh(`${label}-merged-${n++}`, root.getScene());
    first.merge(parts.slice(1), verts > 60000, false, false, true).applyToMesh(merged);
    merged.parent = root;
    merged.material = meshes[0]!.material;
    merged.isPickable = false;
    for (const mesh of meshes) mesh.dispose(false, false);
  }
}
