import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import {
  createCloudMesh,
  createFairyMesh,
  createFanMesh,
  createRocketMesh,
  createFlowerMesh,
  createDomeMesh,
  createGroundMesh,
  createWaterMesh,
  createDewMesh,
  createMushroomMesh,
  createGrassPatch,
} from '../src/utils/ProceduralModels.js';
import { ARENA_RADIUS, DOME_SEGMENTS } from '../src/constants.js';

class NodeFileReader {
  constructor() {
    this.onloadend = null;
    this.result = null;
  }

  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    if (typeof this.onloadend === 'function') {
      this.onloadend();
    }
  }
}

globalThis.FileReader = NodeFileReader;

const exporter = new GLTFExporter();
const rootDir = path.dirname(fileURLToPath(import.meta.url));
const outputDir = path.resolve(rootDir, '../public/models');

async function exportBinary(object3d) {
  object3d.updateMatrixWorld(true);

  return new Promise((resolve, reject) => {
    exporter.parse(
      object3d,
      (result) => resolve(Buffer.from(result)),
      (error) => reject(error),
      { binary: true, onlyVisible: true },
    );
  });
}

const models = [
  ['fairy', () => createFairyMesh()],
  ['cloud-head', () => createCloudMesh(1, true)],
  ['cloud-segment', () => createCloudMesh(1, false)],
  ['fan', () => createFanMesh()],
  ['rocket', () => createRocketMesh()],
  ['flower-daisy', () => createFlowerMesh('daisy', 10)],
  ['flower-lavender', () => createFlowerMesh('lavender', 9)],
  ['flower-poppy', () => createFlowerMesh('poppy', 10.5)],
  ['dome', () => createDomeMesh(ARENA_RADIUS, DOME_SEGMENTS)],
  ['ground', () => createGroundMesh(ARENA_RADIUS + 2)],
  ['water', () => createWaterMesh(3.2)],
  ['dew', () => createDewMesh()],
  ['mushroom', () => createMushroomMesh()],
  ['grass', () => createGrassPatch()],
];

await mkdir(outputDir, { recursive: true });

for (const [name, factory] of models) {
  const binary = await exportBinary(factory());
  await writeFile(path.join(outputDir, `${name}.glb`), binary);
  console.log(`generated ${name}.glb`);
}