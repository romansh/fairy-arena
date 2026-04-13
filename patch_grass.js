import fs from 'fs';

let content = fs.readFileSync('src/utils/ProceduralModels.js', 'utf-8');

const grassFuncRe = /export function createGrassPatch\(\) \{[\s\S]*?return mesh;\n\}/;

const newGrassFunc = `export function createGrassPatch() {
  const loaded = createModelInstance('grass');
  if (loaded) {
    return loaded;
  }

  // Large branchy plant for gliding
  const geometries = [];

  const addBranch = (radius, length, x, y, z, rx, ry, rz, colorGroup) => {
    // Stem
    const stemGeo = new THREE.CylinderGeometry(radius * 0.6, radius, length, 5);
    stemGeo.translate(0, length / 2, 0);
    const euler = new THREE.Euler(rx, ry, rz, 'YXZ');
    const mat = new THREE.Matrix4().makeRotationFromEuler(euler);
    mat.setPosition(x, y, z);
    stemGeo.applyMatrix4(mat);

    // Apply color
    const c = colorGroup === 0 ? [0.4, 0.6, 0.3] : [0.3, 0.5, 0.2];
    const colors = new Float32Array(stemGeo.attributes.position.count * 3);
    for (let j = 0; j < colors.length; j += 3) {
      colors[j] = c[0]; colors[j + 1] = c[1]; colors[j + 2] = c[2];
    }
    stemGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometries.push(stemGeo);

    // Leaves
    if (radius < 0.3) {
      for (let i = 0; i < 3; i++) {
        const leafGeo = new THREE.ConeGeometry(length * 0.4, length * 1.2, 4);
        leafGeo.translate(0, length * 0.6, 0);
        const lEuler = new THREE.Euler(
          rx + (Math.random() - 0.5), 
          ry + (i * Math.PI * 0.6), 
          rz + (Math.random() - 0.5) + 0.5, 'YXZ'
        );
        const lMat = new THREE.Matrix4().makeRotationFromEuler(lEuler);
        const tipPos = new THREE.Vector3(0, length, 0).applyMatrix4(mat);
        lMat.setPosition(tipPos.x, tipPos.y, tipPos.z);
        leafGeo.applyMatrix4(lMat);

        const lc = [0.5, 0.8, 0.3];
        const lColors = new Float32Array(leafGeo.attributes.position.count * 3);
        for (let j = 0; j < lColors.length; j += 3) {
          lColors[j] = lc[0]; lColors[j + 1] = lc[1]; lColors[j + 2] = lc[2];
        }
        leafGeo.setAttribute('color', new THREE.BufferAttribute(lColors, 3));
        geometries.push(leafGeo);
      }
    }
  };

  // Build recursive branches
  const grow = (radius, length, x, y, z, rx, ry, rz, depth) => {
    if (depth > 3) return;
    addBranch(radius, length, x, y, z, rx, ry, rz, depth % 2);

    const tip = new THREE.Vector3(0, length, 0).applyEuler(new THREE.Euler(rx, ry, rz)).add(new THREE.Vector3(x,y,z));
    
    // Split into 2-3 new branches
    const splits = depth === 0 ? 3 : 2;
    for (let i = 0; i < splits; i++) {
      grow(
        radius * 0.7, 
        length * 0.8, 
        tip.x, tip.y, tip.z, 
        rx + (Math.random() - 0.5) * 1.2, 
        ry + (Math.random() * Math.PI), 
        rz + (Math.random() - 0.5) * 1.2, 
        depth + 1
      );
    }
  };

  grow(0.8, 6.0, 0, 0, 0, 0, 0, 0, 0);

  const mergedGeo = mergeGeometries(geometries);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, flatShading: true });
  const mesh = new THREE.Mesh(mergedGeo, mat);
  return mesh;
}`;

content = content.replace(grassFuncRe, newGrassFunc);
fs.writeFileSync('src/utils/ProceduralModels.js', content);
