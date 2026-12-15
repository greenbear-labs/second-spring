// Slims a Meshy GLB for the game: weld, simplify to a triangle budget, drop PBR maps, shrink the texture.
// Usage: node scripts/process-model.mjs in.glb src/models/<id>.glb <triangles> <texture px>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, prune, dedup, textureCompress } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
const [,, inp, out, targetTris, texSize] = process.argv;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inp);
await MeshoptSimplifier.ready;
const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const before = prim.getIndices() ? prim.getIndices().getCount()/3 : prim.getAttribute('POSITION').getCount()/3;
await doc.transform(weld({}));
const tris = prim.getIndices().getCount()/3;
const ratio = Math.min(1, parseInt(targetTris)/tris);
for (const m of doc.getRoot().listMaterials()) { m.setMetallicFactor(0); m.setRoughnessFactor(1); m.setNormalTexture(null); m.setMetallicRoughnessTexture(null); m.setOcclusionTexture(null); m.setEmissiveTexture(null); }
await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.02 }), dedup(), prune(),
  textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [parseInt(texSize), parseInt(texSize)], quality: 85 }));
console.log('tris', before, '->', prim.getIndices().getCount()/3, 'attrs', prim.listSemantics());
await io.write(out, doc);
