#!/usr/bin/env node
/**
 * Compress all GLB models in public/models/ using gltf-transform.
 * 
 * Usage:
 *   npx gltf-transform optimize public/models/fairy.glb public/models/fairy.glb
 *   # or run this script to compress all at once:
 *   node scripts/compress-models.mjs
 *
 * Requires: npm install --save-dev @gltf-transform/cli
 */
import { execSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const modelsDir = path.join(rootDir, 'public', 'models');

const files = readdirSync(modelsDir).filter(f => f.endsWith('.glb'));

console.log(`Found ${files.length} GLB files to compress...\n`);

for (const file of files) {
  const filePath = path.join(modelsDir, file);
  const sizeBefore = statSync(filePath).size;

  try {
    // quantize + dedup + prune unused data
    execSync(
      `npx --yes @gltf-transform/cli optimize "${filePath}" "${filePath}" --compress meshopt`,
      { cwd: rootDir, stdio: 'pipe' }
    );
    const sizeAfter = statSync(filePath).size;
    const savings = ((1 - sizeAfter / sizeBefore) * 100).toFixed(1);
    console.log(`✓ ${file}: ${(sizeBefore / 1024).toFixed(1)}KB → ${(sizeAfter / 1024).toFixed(1)}KB (${savings}% smaller)`);
  } catch (err) {
    console.error(`✗ ${file}: compression failed — ${err.message}`);
  }
}

console.log('\nDone!');
