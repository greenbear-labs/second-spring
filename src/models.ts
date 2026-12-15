// Ready-made 3D models (made with Meshy, CC BY 4.0, then slimmed and recoloured to the game palette).
// They load once at startup; anything missing falls back to the hand-built shapes in world.ts.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const files = import.meta.glob('./models/*.glb', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

export interface Model { geometry: THREE.BufferGeometry; map: THREE.Texture | null; height: number }
export const MODELS: Record<string, Model> = {};

/** Loads every model in src/models. Never throws: a model that fails to load is just skipped. */
export async function loadModels() {
  const loader = new GLTFLoader();
  await Promise.all(Object.entries(files).map(async ([path, url]) => {
    const id = path.replace(/^.*\/(.*)\.glb$/, '$1');
    try {
      const gltf = await loader.loadAsync(url);
      let mesh: THREE.Mesh | undefined;
      gltf.scene.traverse((o) => { if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh; });
      if (!mesh) return;
      mesh.updateWorldMatrix(true, false);
      const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      geometry.computeBoundingBox();
      const bb = geometry.boundingBox!;
      // Stand it on the ground, centred.
      geometry.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
      if (!geometry.attributes.normal) geometry.computeVertexNormals();
      const src = mesh.material as THREE.MeshStandardMaterial;
      MODELS[id] = { geometry, map: src.map ?? null, height: bb.max.y - bb.min.y };
    } catch (e) {
      console.warn('model failed to load', id, e);
    }
  }));
}
