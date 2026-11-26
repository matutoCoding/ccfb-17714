import * as THREE from 'three';
import type { Project } from '../domain/types';

export interface RoofMetrics {
  width: number;
  depth: number;
  halfW: number;
  halfD: number;
  ridgeHalf: number;
  sideRun: number;
  totalRun: number;
  ridgeHeight: number;
  effectiveStep: number;
  profile: { q: number; y: number }[];
  formLabel: string;
}

export interface CornerInfo {
  sx: 1 | -1;
  sz: 1 | -1;
  weight: number;
}

export function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

export function smoothstep(edge0: number, edge1: number, x: number) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function sumWidths(p: Project) {
  return p.building.bayWidths.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
}

export function formLabel(form: Project['building']['roofForm']) {
  return form === 'hard' ? '硬山' : form === 'xieshan' ? '歇山' : '庑殿';
}

export function computeMetrics(p: Project): RoofMetrics {
  const b = p.building;
  const width = sumWidths(p);
  const depth = b.depth;
  const halfW = width / 2 + b.gableOut;
  const halfD = depth / 2 + b.eaveOut;
  const totalRun = halfD;
  const stepCount = Math.max(2, Math.round(p.juzhe.stepCount));
  const effectiveStep = totalRun / stepCount;

  let ridgeHalf = halfW;
  if (b.roofForm === 'xieshan') ridgeHalf = width * 0.37;
  if (b.roofForm === 'wudian') ridgeHalf = width * 0.27;
  if (b.roofForm === 'hard') ridgeHalf = halfW - 0.08;

  const sideRun = Math.max(0.001, halfW - ridgeHalf);

  const profile: { q: number; y: number }[] = [];
  let ridgeHeight = 0;

  if (p.juzhe.mode === 'qing') {
    const start = p.juzhe.qingStart;
    const end = p.juzhe.qingEnd;
    const inc: number[] = [];
    for (let i = 0; i < stepCount; i++) {
      const t = stepCount === 1 ? 1 : i / (stepCount - 1);
      const ju = start + (end - start) * t;
      inc.push(ju * effectiveStep);
    }
    ridgeHeight = inc.reduce((a, v) => a + v, 0);
    let y = 0;
    profile.push({ q: 0, y: 0 });
    for (let i = 0; i < stepCount; i++) {
      y += inc[i];
      profile.push({ q: (i + 1) / stepCount, y: y / ridgeHeight });
    }
  } else {
    // 营造法式：先定总举高，再以折势生成檐步缓、脊步陡的折屋曲线。
    ridgeHeight = p.juzhe.fashiRaiseRatio * totalRun * 2;
    const power = Math.max(1.05, p.juzhe.fashiPower);
    profile.push({ q: 0, y: 0 });
    for (let i = 1; i <= stepCount; i++) {
      const q = i / stepCount;
      const foldQ = Math.pow(q, power);
      // 在折点处做轻微内折，使相邻步架不是一条光滑抛物线。
      const fold = i < stepCount ? -0.018 * Math.sin(q * Math.PI) : 0;
      profile.push({ q, y: clamp(foldQ + fold, 0, 1) });
    }
  }

  return {
    width,
    depth,
    halfW,
    halfD,
    ridgeHalf,
    sideRun,
    totalRun,
    ridgeHeight,
    effectiveStep,
    profile,
    formLabel: formLabel(b.roofForm)
  };
}

export function profileFraction(m: RoofMetrics, q: number) {
  const x = clamp(q, 0, 1);
  const arr = m.profile;
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  for (let i = 0; i < arr.length - 1; i++) {
    const a = arr[i];
    const b = arr[i + 1];
    if (x >= a.q && x <= b.q) {
      const t = (x - a.q) / Math.max(1e-6, b.q - a.q);
      return THREE.MathUtils.lerp(a.y, b.y, t);
    }
  }
  return 1;
}

export function effectiveFanReach(p: Project, m: RoofMetrics) {
  if (!p.wing.enabled || p.building.roofForm === 'hard') {
    return { reachX: 0, reachZ: 0 };
  }
  const reachZ = clamp(p.wing.fanReach, 0.9, m.halfD * 0.52);
  const reachX = clamp(p.wing.fanReach, 0.9, Math.min(m.halfD * 0.52, m.sideRun + 1.05));
  return { reachX, reachZ };
}

export function cornerWeight(p: Project, m: RoofMetrics, x: number, z: number): CornerInfo {
  const { reachX, reachZ } = effectiveFanReach(p, m);
  if (reachX <= 0 || reachZ <= 0) return { sx: 1, sz: 1, weight: 0 };
  const sx: 1 | -1 = x < 0 ? -1 : 1;
  const sz: 1 | -1 = z < 0 ? -1 : 1;
  const dx = Math.max(0, m.halfW - Math.abs(x));
  const dz = Math.max(0, m.halfD - Math.abs(z));
  const wx = 1 - smoothstep(0, reachX, dx);
  const wz = 1 - smoothstep(0, reachZ, dz);
  return { sx, sz, weight: clamp(wx * wz, 0, 1) };
}

const warpScratch = new THREE.Vector2();

export function warpXZ(p: Project, m: RoofMetrics, x: number, z: number, out = new THREE.Vector2()) {
  const c = cornerWeight(p, m, x, z);
  const w = c.weight * c.weight * (3 - 2 * c.weight);
  const push = p.wing.enabled && p.building.roofForm !== 'hard' ? p.wing.chong * Math.SQRT1_2 * w : 0;
  out.set(x + c.sx * push, z + c.sz * push);
  return out;
}

/** 世界坐标反算基础矩形坐标，用于扫描偏差比较。 */
export function unwarpXZ(p: Project, m: RoofMetrics, wx: number, wz: number) {
  let x = wx;
  let z = wz;
  for (let i = 0; i < 5; i++) {
    warpXZ(p, m, x, z, warpScratch);
    // 近似雅可比为单位阵加单调位移，定点迭代足够稳定。
    x += wx - warpScratch.x;
    z += wz - warpScratch.y;
  }
  return { x, z };
}

export function baseHeight(p: Project, m: RoofMetrics, x: number, z: number) {
  const qFront = clamp((m.halfD - Math.abs(z)) / m.halfD, 0, 1);
  const qSide =
    p.building.roofForm === 'hard'
      ? 1
      : clamp((m.halfW - Math.abs(x)) / m.sideRun, 0, 1);
  const q = Math.min(qFront, qSide);
  let y = m.ridgeHeight * profileFraction(m, q);
  const c = cornerWeight(p, m, x, z);
  if (p.wing.enabled) {
    y += p.wing.lift * Math.pow(c.weight, 1.25);
  }
  return y;
}

export function surfacePoint(p: Project, m: RoofMetrics, x: number, z: number, target = new THREE.Vector3()) {
  const w = warpXZ(p, m, x, z);
  target.set(w.x, baseHeight(p, m, x, z), w.y);
  return target;
}

export function surfaceNormal(p: Project, m: RoofMetrics, x: number, z: number, target = new THREE.Vector3()) {
  const e = 0.025;
  const px1 = surfacePoint(p, m, x + e, z, new THREE.Vector3());
  const px0 = surfacePoint(p, m, x - e, z, new THREE.Vector3());
  const pz1 = surfacePoint(p, m, x, z + e, new THREE.Vector3());
  const pz0 = surfacePoint(p, m, x, z - e, new THREE.Vector3());
  const dx = px1.sub(px0);
  const dz = pz1.sub(pz0);
  target.crossVectors(dz, dx).normalize();
  if (target.y < 0) target.negate();
  return target;
}

export function hipZAtX(m: RoofMetrics, x: number) {
  if (m.sideRun <= 0.002) return 0;
  const t = clamp((Math.abs(x) - m.ridgeHalf) / m.sideRun, 0, 1);
  return t * m.halfD;
}

export function hipXAtZ(m: RoofMetrics, z: number) {
  const t = clamp(Math.abs(z) / m.halfD, 0, 1);
  return m.ridgeHalf + t * m.sideRun;
}
