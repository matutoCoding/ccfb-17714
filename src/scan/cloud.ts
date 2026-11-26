import * as THREE from 'three';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import type { Project } from '../domain/types';
import { baseHeight, computeMetrics, surfacePoint, unwarpXZ } from '../roof/model';

export interface DeviationStats {
  count: number;
  min: number;
  max: number;
  mean: number;
  rms: number;
  over: number;
  overRate: number;
  tolerance: number;
}

export async function parsePointCloudFile(file: File): Promise<Float32Array> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.ply')) {
    const buffer = await file.arrayBuffer();
    const geometry = new PLYLoader().parse(buffer);
    const attr = geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = new Float32Array(attr.count * 3);
    arr.set(attr.array as ArrayLike<number>);
    geometry.dispose();
    return arr;
  }

  const text = await file.text();
  const points: number[] = [];
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    if (!line || /^(ply|format|element|property|end_header|comment|obj|x|y|z)/i.test(line.trim())) continue;
    const parts = line.trim().split(/[\s,;]+/).filter(Boolean);
    const nums: number[] = [];
    for (const part of parts) {
      const n = Number(part);
      if (Number.isFinite(n)) nums.push(n);
      if (nums.length >= 3) break;
    }
    if (nums.length >= 3) points.push(nums[0], nums[1], nums[2]);
  }
  if (!points.length) throw new Error('未从文本点云中解析到 x y z 三列数据');
  return new Float32Array(points);
}

export function createSimulatedScan(project: Project, count = 72000): Float32Array {
  const m = computeMetrics(project);
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    // 略偏向瓦面可见区域的均匀采样。
    const x = (Math.random() * 2 - 1) * m.halfW * 0.985;
    const z = (Math.random() * 2 - 1) * m.halfD * 0.985;
    const p = surfacePoint(project, m, x, z, new THREE.Vector3());

    // 模拟旧屋面局部下陷、东坡变形和扫描噪声。
    const sag =
      -0.16 *
      Math.exp(-((x - 1.7) * (x - 1.7)) / 5.2 - ((z - 1.9) * (z - 1.9)) / 3.1);
    const curl =
      0.08 *
      Math.exp(-((x + 3.4) * (x + 3.4)) / 1.4 - ((z + 2.6) * (z + 2.6)) / 1.2);
    const noise = (Math.random() - 0.5) * 0.018;

    out[i * 3] = p.x + (Math.random() - 0.5) * 0.012;
    out[i * 3 + 1] = p.y + sag + curl + noise;
    out[i * 3 + 2] = p.z + (Math.random() - 0.5) * 0.012;
  }
  return out;
}

export function autoAlignOffset(positions: Float32Array): [number, number, number] {
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    minX = Math.min(minX, positions[i]);
    minY = Math.min(minY, positions[i + 1]);
    minZ = Math.min(minZ, positions[i + 2]);
    maxX = Math.max(maxX, positions[i]);
    maxZ = Math.max(maxZ, positions[i + 2]);
  }
  return [-(minX + maxX) / 2, -minY, -(minZ + maxZ) / 2];
}

const cBlue = new THREE.Color(0x2f73ff);
const cGreen = new THREE.Color(0x31c978);
const cYellow = new THREE.Color(0xf2c94c);
const cRed = new THREE.Color(0xe5484d);
const scratchColor = new THREE.Color();

export function deviationColor(delta: number, tolerance: number, target = new THREE.Color()) {
  const t = THREE.MathUtils.clamp(delta / Math.max(tolerance * 2, 0.02) + 0.5, 0, 1);
  if (t < 0.5) target.copy(cBlue).lerp(cGreen, t * 2);
  else if (t < 0.75) target.copy(cGreen).lerp(cYellow, (t - 0.5) * 4);
  else target.copy(cYellow).lerp(cRed, (t - 0.75) * 4);
  return target;
}

export function analyzeScan(
  positions: Float32Array,
  project: Project,
  offset: [number, number, number],
  tolerance = 0.05
): { colors: Float32Array; stats: DeviationStats } {
  const m = computeMetrics(project);
  const count = positions.length / 3;
  const colors = new Float32Array(count * 3);
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let sq = 0;
  let over = 0;

  for (let i = 0; i < count; i++) {
    const wx = positions[i * 3] + offset[0];
    const wy = positions[i * 3 + 1] + offset[1];
    const wz = positions[i * 3 + 2] + offset[2];
    const base = unwarpXZ(project, m, wx, wz);
    const designY = baseHeight(project, m, base.x, base.z);
    const delta = wy - designY;

    min = Math.min(min, delta);
    max = Math.max(max, delta);
    sum += delta;
    sq += delta * delta;
    if (Math.abs(delta) > tolerance) over++;

    deviationColor(delta, tolerance, scratchColor);
    colors[i * 3] = scratchColor.r;
    colors[i * 3 + 1] = scratchColor.g;
    colors[i * 3 + 2] = scratchColor.b;
  }

  return {
    colors,
    stats: {
      count,
      min,
      max,
      mean: sum / count,
      rms: Math.sqrt(sq / count),
      over,
      overRate: over / count,
      tolerance
    }
  };
}
