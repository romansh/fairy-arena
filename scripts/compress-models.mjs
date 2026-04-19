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
import { copyFileSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const modelsDir = path.join(rootDir, 'public', 'models');

const files = readdirSync(modelsDir).filter(f => f.endsWith('.glb'));

function optimizeVariant(inputPath, outputPath, compressMode = null) {
  const compressFlag = compressMode ? ` --compress ${compressMode}` : '';
  execSync(
    `npx --yes @gltf-transform/cli optimize "${inputPath}" "${outputPath}"${compressFlag}`,
    { cwd: rootDir, stdio: 'pipe' }
  );
}

console.log(`Found ${files.length} GLB files to compress...\n`);

for (const file of files) {
  const filePath = path.join(modelsDir, file);
  const sizeBefore = statSync(filePath).size;
  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'fairy-arena-compress-'));
  const originalPath = path.join(tempDir, `${file}.orig.glb`);
  const meshoptPath = path.join(tempDir, `${file}.meshopt.glb`);
  const dracoPath = path.join(tempDir, `${file}.draco.glb`);

  try {
    copyFileSync(filePath, originalPath);

    copyFileSync(originalPath, meshoptPath);
    optimizeVariant(meshoptPath, meshoptPath, 'meshopt');

    copyFileSync(originalPath, dracoPath);
    optimizeVariant(dracoPath, dracoPath, 'draco');

    const candidates = [
      { label: 'original', path: originalPath, size: statSync(originalPath).size },
      { label: 'meshopt', path: meshoptPath, size: statSync(meshoptPath).size },
      { label: 'draco', path: dracoPath, size: statSync(dracoPath).size },
    ].sort((left, right) => left.size - right.size);

    const best = candidates[0];
    if (best.label !== 'original') {
      copyFileSync(best.path, filePath);
    }

    const sizeAfter = best.label === 'original' ? sizeBefore : statSync(filePath).size;
    const savings = ((1 - sizeAfter / sizeBefore) * 100).toFixed(1);
    const direction = sizeAfter <= sizeBefore ? `${savings}% smaller` : `${Math.abs(Number(savings)).toFixed(1)}% larger`;
    console.log(`✓ ${file}: ${(sizeBefore / 1024).toFixed(1)}KB → ${(sizeAfter / 1024).toFixed(1)}KB using ${best.label} (${direction})`);
  } catch (err) {
    console.error(`✗ ${file}: compression failed — ${err.message}`);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

console.log('\nDone!');
