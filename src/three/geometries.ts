import * as THREE from 'three';

export function createPanGeometry() {
  const nx = 8;
  const nz = 3;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= nz; iz++) {
    const z = -0.5 + iz / nz;
    for (let ix = 0; ix <= nx; ix++) {
      const x = -0.5 + ix / nx;
      const edge = Math.pow(Math.abs(x) * 2, 1.8);
      // U 形板瓦：中心低、两边高。
      const y = 0.24 * edge + 0.015 * Math.cos(z * Math.PI * 2);
      positions.push(x, y, z);
      uvs.push(ix / nx, iz / nz);
    }
  }
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const a = iz * (nx + 1) + ix;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function createCoverGeometry() {
  const nx = 10;
  const nz = 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= nz; iz++) {
    const z = -0.5 + iz / nz;
    for (let ix = 0; ix <= nx; ix++) {
      const x = -0.5 + ix / nx;
      const r = Math.max(0, 1 - Math.pow(x * 2, 2));
      // 半圆形盖瓦/筒瓦垄。
      const y = 0.5 * Math.sqrt(r) + 0.01 * Math.cos(z * Math.PI * 2);
      positions.push(x, y, z);
      uvs.push(ix / nx, iz / nz);
    }
  }
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const a = iz * (nx + 1) + ix;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function createCapGeometry() {
  const g = new THREE.CylinderGeometry(0.5, 0.5, 0.24, 18, 1, false);
  g.rotateX(Math.PI / 2);
  return g;
}

export function createDripGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, 0);
  shape.lineTo(0.5, 0);
  shape.lineTo(0.43, -0.48);
  shape.quadraticCurveTo(0.24, -0.86, 0, -1.04);
  shape.quadraticCurveTo(-0.24, -0.86, -0.43, -0.48);
  shape.closePath();
  const g = new THREE.ShapeGeometry(shape, 10);
  g.computeVertexNormals();
  return g;
}

export function createRafterGeometry() {
  return new THREE.BoxGeometry(0.1, 0.12, 1);
}
