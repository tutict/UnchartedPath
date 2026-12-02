import { BufferGeometry, Group, InstancedMesh, Material, Texture } from "three";

/** Release once, including instance buffers and textures shared by many props. */
export function disposeGroup(group: Group): void {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  group.traverse((object) => {
    if (object instanceof InstancedMesh) object.dispose();
    const renderable = object as typeof object & { geometry?: BufferGeometry; material?: Material | Material[] };
    if (renderable.geometry) geometries.add(renderable.geometry);
    for (const material of renderable.material ? [renderable.material].flat() : []) {
      materials.add(material);
      for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value);
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  for (const texture of textures) texture.dispose();
  group.clear();
}
