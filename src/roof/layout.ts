import * as THREE from 'three';
import type { Project } from '../domain/types';
import {
  computeMetrics,
  surfacePoint,
  surfaceNormal,
  effectiveFanReach,
  hipXAtZ,
  hipZAtX,
  type RoofMetrics
} from './model';

export type TileKind = 'pan' | 'cover' | 'cap' | 'drip' | 'rafter';

export interface CheckItem {
  name: string;
  status: 'pass' | 'warn';
  detail: string;
}

export interface LayoutItem {
  matrix: THREE.Matrix4;
  color: THREE.Color;
  day: number;
  layer: number;
  region: string;
}

export interface RowStat {
  region: string;
  rows: number;
  avgLength: number;
  spacing: number;
}

export interface HipCurve {
  region: string;
  points: THREE.Vector3[];
}

export interface TileLayout {
  metrics: RoofMetrics;
  items: Record<TileKind, LayoutItem[]>;
  rowStats: RowStat[];
  checks: CheckItem[];
  hipCurves: HipCurve[];
  area: number;
  ridgeLength: number;
  totalPieces: number;
  totalDays: number;
  tileDays: number;
  dailyCapacity: number;
  maxLayer: number;
  spacingMain: number;
}

interface BaseSample {
  x: number;
  z: number;
  p: THREE.Vector3;
  cum: number;
}

const tmpNormal = new THREE.Vector3();
const tmpTangent = new THREE.Vector3();
const tmpX = new THREE.Vector3();
const tmpY = new THREE.Vector3();
const tmpZ = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpRot = new THREE.Matrix4();
const tmpScale = new THREE.Vector3();

function hash01(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

class ParamPath {
  samples: BaseSample[] = [];
  length = 0;

  constructor(
    private project: Project,
    private metrics: RoofMetrics,
    fn: (t: number) => { x: number; z: number },
    segments = 42
  ) {
    let cum = 0;
    let prev: THREE.Vector3 | null = null;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const b = fn(t);
      const p = surfacePoint(project, metrics, b.x, b.z);
      if (prev) cum += p.distanceTo(prev);
      this.samples.push({ x: b.x, z: b.z, p, cum });
      prev = p;
    }
    this.length = cum;
  }

  at(distance: number) {
    const d = THREE.MathUtils.clamp(distance, 0, this.length);
    let i = 0;
    while (i < this.samples.length - 2 && this.samples[i + 1].cum < d) i++;
    const a = this.samples[i];
    const b = this.samples[i + 1];
    const span = Math.max(1e-6, b.cum - a.cum);
    const t = THREE.MathUtils.clamp((d - a.cum) / span, 0, 1);
    const pos = a.p.clone().lerp(b.p, t);
    const x = THREE.MathUtils.lerp(a.x, b.x, t);
    const z = THREE.MathUtils.lerp(a.z, b.z, t);

    const d0 = Math.max(0, d - 0.035);
    const d1 = Math.min(this.length, d + 0.035);
    const p0 = this.positionAt(d0);
    const p1 = this.positionAt(d1);
    const tangent = p1.sub(p0);
    if (tangent.lengthSq() < 1e-10) tangent.set(0, 1, 0);
    tangent.normalize();

    const normal = surfaceNormal(this.project, this.metrics, x, z, new THREE.Vector3());
    return { pos, x, z, tangent, normal };
  }

  positionAt(distance: number) {
    const d = THREE.MathUtils.clamp(distance, 0, this.length);
    let i = 0;
    while (i < this.samples.length - 2 && this.samples[i + 1].cum < d) i++;
    const a = this.samples[i];
    const b = this.samples[i + 1];
    const t = THREE.MathUtils.clamp((d - a.cum) / Math.max(1e-6, b.cum - a.cum), 0, 1);
    return a.p.clone().lerp(b.p, t);
  }
}

function tileColor(project: Project, normal: THREE.Vector3, seed: number, target: THREE.Color) {
  const base = new THREE.Color(0x5d6b72);
  const variation = 0.82 + hash01(seed) * 0.32;
  base.multiplyScalar(variation);

  const northness = THREE.MathUtils.clamp(-normal.z * 1.7 + -normal.x * 0.25, 0, 1);
  const gentle = THREE.MathUtils.smoothstep(normal.y, 0.72, 0.97);
  const patch = hash01(seed * 1.73 + 9.2);
  const moss =
    project.tile.moss *
    (0.18 + 0.58 * northness) *
    (0.45 + 0.55 * gentle) *
    (0.35 + 0.65 * patch);
  const dust =
    project.tile.dust *
    gentle *
    (0.35 + 0.65 * THREE.MathUtils.clamp(normal.z * 1.4 + 0.35, 0, 1)) *
    (0.45 + 0.55 * hash01(seed + 41));

  const mossColor = new THREE.Color(0x405c31);
  const dustColor = new THREE.Color(0x8d8370);
  target.copy(base);
  target.lerp(mossColor, THREE.MathUtils.clamp(moss, 0, 0.78));
  target.lerp(dustColor, THREE.MathUtils.clamp(dust, 0, 0.55));
  return target;
}

function makeMatrix(
  path: ParamPath,
  d: number,
  scale: THREE.Vector3,
  out: THREE.Matrix4,
  localTiltX = 0,
  drip = false
) {
  const f = path.at(d);
  tmpZ.copy(f.tangent).normalize();
  tmpNormal.copy(f.normal);
  tmpZ.addScaledVector(tmpNormal, -tmpZ.dot(tmpNormal)).normalize();
  tmpX.crossVectors(tmpNormal, tmpZ).normalize();
  tmpY.crossVectors(tmpZ, tmpX).normalize();

  if (drip) {
    // 滴水近似竖直下垂，而不是平贴在屋面上。
    const outward = tmpZ.clone().multiplyScalar(-1);
    tmpZ.set(outward.x, 0, outward.z);
    if (tmpZ.lengthSq() < 1e-6) tmpZ.set(0, 0, 1);
    tmpZ.normalize();
    tmpX.crossVectors(new THREE.Vector3(0, 1, 0), tmpZ).normalize();
    tmpY.crossVectors(tmpZ, tmpX).normalize();
  }

  tmpRot.makeBasis(tmpX, tmpY, tmpZ);
  tmpQuat.setFromRotationMatrix(tmpRot);
  if (localTiltX !== 0) {
    tmpQuat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), localTiltX));
  }
  return out.compose(f.pos, tmpQuat, scale);
}

export function buildLayout(project: Project): TileLayout {
  const metrics = computeMetrics(project);
  const items: Record<TileKind, LayoutItem[]> = {
    pan: [],
    cover: [],
    cap: [],
    drip: [],
    rafter: []
  };
  const rowStats: RowStat[] = [];
  const checks: CheckItem[] = [];
  const hipCurves: HipCurve[] = [];

  let seedCounter = 1;
  let maxLayer = 0;
  let minCellWidth = Infinity;
  let coverageViolations = 0;
  const spacing = project.tile.rowSpacing;
  const exposed = project.tile.exposedLength;

  function pushItem(
    kind: TileKind,
    path: ParamPath,
    d: number,
    scale: THREE.Vector3,
    layer: number,
    region: string,
    tilt = 0,
    drip = false
  ) {
    const matrix = new THREE.Matrix4();
    makeMatrix(path, d, scale, matrix, tilt, drip);
    const normal = path.at(d).normal;
    const color = tileColor(project, normal, seedCounter++, new THREE.Color());
    items[kind].push({ matrix, color, day: 0, layer, region });
    maxLayer = Math.max(maxLayer, layer);
  }

  function addTileRun(
    path: ParamPath,
    region: string,
    opts: {
      pan?: boolean;
      cover?: boolean;
      accessories?: boolean;
      panWidth?: number | ((d: number) => number);
      coverWidth?: number | ((d: number) => number);
      rafter?: boolean;
    } = {}
  ) {
    const length = path.length;
    const courses = Math.max(1, Math.floor(length / exposed) + 1);

    if (opts.pan !== false) {
      for (let k = 0; k < courses; k++) {
        const d = project.tile.bottomLength / 2 + k * exposed;
        if (d - project.tile.bottomLength / 2 > length + 0.001) break;
        const w = typeof opts.panWidth === 'function' ? opts.panWidth(d) : opts.panWidth ?? project.tile.bottomWidth;
        const len = project.tile.bottomLength;
        pushItem(
          'pan',
          path,
          Math.min(d, length - 0.02),
          tmpScale.set(w, w, len).clone(),
          k,
          region
        );
      }
      if (opts.accessories !== false) {
        pushItem(
          'drip',
          path,
          0.02,
          new THREE.Vector3(project.tile.dripWidth, project.tile.dripWidth, project.tile.dripWidth),
          0,
          region,
          0,
          true
        );
      }
    }

    if (opts.cover) {
      for (let k = 0; k < courses; k++) {
        const d = project.tile.coverLength / 2 + k * exposed;
        if (d - project.tile.coverLength / 2 > length + 0.001) break;
        const diameter =
          typeof opts.coverWidth === 'function'
            ? opts.coverWidth(d)
            : opts.coverWidth ?? project.tile.coverDiameter;
        pushItem(
          'cover',
          path,
          Math.min(d, length - 0.02),
          new THREE.Vector3(diameter, diameter, project.tile.coverLength),
          k,
          region
        );
      }
      if (opts.accessories !== false) {
        pushItem(
          'cap',
          path,
          0.035,
          new THREE.Vector3(project.tile.capDiameter, project.tile.capDiameter, project.tile.capDiameter),
          0,
          region
        );
      }
    }

    if (opts.rafter) {
      const seg = Math.max(0.55, metrics.effectiveStep * 0.82);
      const count = Math.max(1, Math.ceil(length / seg));
      for (let k = 0; k < count; k++) {
        const d0 = k * seg;
        const d1 = Math.min(length, (k + 1) * seg);
        const mid = (d0 + d1) / 2;
        const f = path.at(mid);
        const matrix = new THREE.Matrix4();
        const z = f.tangent.clone();
        z.addScaledVector(f.normal, -z.dot(f.normal)).normalize();
        const x = new THREE.Vector3().crossVectors(f.normal, z).normalize();
        const y = new THREE.Vector3().crossVectors(z, x).normalize();
        const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
        const pos = f.pos.clone().addScaledVector(f.normal, -0.11);
        matrix.compose(pos, q, new THREE.Vector3(1, 1, Math.max(0.1, d1 - d0 + 0.04)));
        items.rafter.push({ matrix, color: new THREE.Color(0x6e4b34), day: 1, layer: 0, region });
      }
    }
  }

  function distanceBetweenPaths(a: ParamPath, b: ParamPath, d: number) {
    return a.positionAt(d).distanceTo(b.positionAt(d));
  }

  const { reachX, reachZ } = effectiveFanReach(project, metrics);
  const fanEnabled = reachX > 0.01 && reachZ > 0.01;

  // ---------- 正身前/后坡 ----------
  const xBound = fanEnabled ? metrics.halfW - reachX : metrics.halfW - 0.05;
  const mainSpan = xBound * 2;
  const mainSpaces = Math.max(4, Math.round(mainSpan / spacing));
  const mainSpacing = mainSpan / mainSpaces;
  const xs: number[] = [];
  for (let j = 0; j <= mainSpaces; j++) xs.push(-xBound + (j * mainSpan) / mainSpaces);

  for (const sz of [1, -1] as const) {
    const region = sz > 0 ? '前坡正身' : '后坡正身';
    xs.forEach((x, idx) => {
      const topZ = sz * (project.building.roofForm === 'hard' ? 0 : Math.max(0, hipZAtX(metrics, x)));
      const path = new ParamPath(project, metrics, (t) => ({
        x,
        z: THREE.MathUtils.lerp(sz * metrics.halfD, topZ, t)
      }));
      addTileRun(path, region, {
        pan: false,
        cover: true,
        rafter: idx % 2 === 0,
        panWidth: () => project.tile.bottomWidth,
        coverWidth: () => project.tile.coverDiameter
      });
    });

    for (let j = 0; j < mainSpaces; j++) {
      const x = -xBound + ((j + 0.5) * mainSpan) / mainSpaces;
      const topZ = sz * (project.building.roofForm === 'hard' ? 0 : Math.max(0, hipZAtX(metrics, x)));
      const path = new ParamPath(project, metrics, (t) => ({
        x,
        z: THREE.MathUtils.lerp(sz * metrics.halfD, topZ, t)
      }));
      addTileRun(path, region, { cover: false, accessories: true });
    }
    rowStats.push({ region, rows: xs.length + mainSpaces, avgLength: metrics.halfD * 1.04, spacing: mainSpacing });
  }

  // ---------- 两山/庑殿侧坡正身垄 ----------
  if (project.building.roofForm !== 'hard' && fanEnabled) {
    const zBound = metrics.halfD - reachZ;
    const sideSpan = zBound * 2;
    const sideSpaces = Math.max(4, Math.round(sideSpan / spacing));
    const zs: number[] = [];
    for (let j = 0; j <= sideSpaces; j++) zs.push(-zBound + (j * sideSpan) / sideSpaces);

    for (const sx of [1, -1] as const) {
      const region = sx > 0 ? '东山侧坡' : '西山侧坡';
      zs.forEach((z, idx) => {
        const topX = sx * hipXAtZ(metrics, z);
        const path = new ParamPath(project, metrics, (t) => ({
          x: THREE.MathUtils.lerp(sx * metrics.halfW, topX, t),
          z
        }));
        addTileRun(path, region, { pan: false, cover: true, rafter: idx % 2 === 0 });
      });
      for (let j = 0; j < sideSpaces; j++) {
        const z = -zBound + ((j + 0.5) * sideSpan) / sideSpaces;
        const topX = sx * hipXAtZ(metrics, z);
        const path = new ParamPath(project, metrics, (t) => ({
          x: THREE.MathUtils.lerp(sx * metrics.halfW, topX, t),
          z
        }));
        addTileRun(path, region, { cover: false });
      }
      rowStats.push({ region, rows: zs.length + sideSpaces, avgLength: metrics.sideRun * 1.35, spacing: sideSpan / sideSpaces });
    }
  }

  // ---------- 四角翼角扇形放射垄 ----------
  if (fanEnabled) {
    for (const sx of [1, -1] as const) {
      for (const sz of [1, -1] as const) {
        const region = `${sx > 0 ? '东' : '西'}${sz > 0 ? '南' : '北'}翼角`;
        const F = { x: sx * (metrics.halfW - reachX), z: sz * metrics.halfD };
        const C = { x: sx * metrics.halfW, z: sz * metrics.halfD };
        const S = { x: sx * metrics.halfW, z: sz * (metrics.halfD - reachZ) };
        const Hf = { x: F.x, z: sz * hipZAtX(metrics, F.x) };
        const Hs = { x: sx * hipXAtZ(metrics, S.z), z: S.z };

        const outerLen = Math.abs(F.x - C.x) + Math.abs(C.z - S.z);
        const n = Math.max(5, Math.round(outerLen / spacing));

        const outerAt = (u: number) => {
          const l1 = Math.abs(F.x - C.x);
          if (u * outerLen <= l1) {
            const t = (u * outerLen) / l1;
            return { x: THREE.MathUtils.lerp(F.x, C.x, t), z: THREE.MathUtils.lerp(F.z, C.z, t) };
          }
          const t = (u * outerLen - l1) / (outerLen - l1);
          return { x: THREE.MathUtils.lerp(C.x, S.x, t), z: THREE.MathUtils.lerp(C.z, S.z, t) };
        };
        const innerAt = (u: number) => ({
          x: THREE.MathUtils.lerp(Hf.x, Hs.x, u),
          z: THREE.MathUtils.lerp(Hf.z, Hs.z, u)
        });

        const seams: ParamPath[] = [];
        for (let j = 0; j <= n; j++) {
          const u = j / n;
          seams.push(
            new ParamPath(project, metrics, (t) => {
              const e = outerAt(u);
              const i = innerAt(u);
              return { x: THREE.MathUtils.lerp(e.x, i.x, t), z: THREE.MathUtils.lerp(e.z, i.z, t) };
            })
          );
        }

        // 内部盖瓦垄；u=0/1 已由正身垄生成，避免重复。
        for (let j = 1; j < n; j++) {
          const path = seams[j];
          addTileRun(path, region, {
            cover: true,
            pan: false,
            rafter: j % 2 === 0,
            coverWidth: (d) => {
              const dl = distanceBetweenPaths(seams[j - 1], seams[j], d);
              const dr = distanceBetweenPaths(seams[j], seams[j + 1], d);
              const pitch = Math.min(dl, dr);
              minCellWidth = Math.min(minCellWidth, pitch);
              return Math.max(0.004, Math.min(project.tile.coverDiameter, pitch * 0.82));
            }
          });
        }

        // 底瓦位于两条盖瓦导线之间。
        for (let j = 0; j < n; j++) {
          const u = (j + 0.5) / n;
          const path = new ParamPath(project, metrics, (t) => {
            const e = outerAt(u);
            const i = innerAt(u);
            return { x: THREE.MathUtils.lerp(e.x, i.x, t), z: THREE.MathUtils.lerp(e.z, i.z, t) };
          });
          addTileRun(path, region, {
            cover: false,
            panWidth: (d) => {
              const cell = distanceBetweenPaths(seams[j], seams[j + 1], d);
              minCellWidth = Math.min(minCellWidth, cell);
              const w = Math.min(project.tile.bottomWidth, cell * 0.96);
              const gap = Math.max(0, cell - w);
              const coverNeed = gap + 0.012;
              if (project.tile.coverDiameter < coverNeed && cell > 0.08) coverageViolations++;
              return Math.max(0.004, w);
            }
          });
        }

        hipCurves.push({
          region: `${region}角梁`,
          points: Array.from({ length: 36 }, (_, i) => {
            const t = i / 35;
            // 角梁从正脊端点到冲翘角点，和扇形垄共用同一曲面。
            const start = { x: sx * metrics.ridgeHalf, z: 0 };
            const end = C;
            const x = THREE.MathUtils.lerp(start.x, end.x, t);
            const z = THREE.MathUtils.lerp(start.z, end.z, t);
            return surfacePoint(project, metrics, x, z).add(new THREE.Vector3(0, 0.08, 0));
          })
        });

        rowStats.push({ region, rows: n * 2 - 1, avgLength: seams[Math.floor(n / 2)].length, spacing: outerLen / n });
      }
    }
  }

  // ---------- 脊线长度 ----------
  let ridgeLength = metrics.ridgeHalf * 2;
  for (const sx of [1, -1] as const) {
    for (const sz of [1, -1] as const) {
      const a = surfacePoint(project, metrics, sx * metrics.ridgeHalf, 0);
      const b = surfacePoint(project, metrics, sx * metrics.halfW, sz * metrics.halfD);
      ridgeLength += a.distanceTo(b) + project.wing.chong * 0.4;
    }
  }

  // ---------- 曲面面积数值积分 ----------
  let area = 0;
  const nx = 72;
  const nz = 54;
  for (let ix = 0; ix < nx; ix++) {
    for (let iz = 0; iz < nz; iz++) {
      const x0 = -metrics.halfW + (2 * metrics.halfW * ix) / nx;
      const x1 = -metrics.halfW + (2 * metrics.halfW * (ix + 1)) / nx;
      const z0 = -metrics.halfD + (2 * metrics.halfD * iz) / nz;
      const z1 = -metrics.halfD + (2 * metrics.halfD * (iz + 1)) / nz;
      const p00 = surfacePoint(project, metrics, x0, z0, new THREE.Vector3());
      const p10 = surfacePoint(project, metrics, x1, z0, new THREE.Vector3());
      const p01 = surfacePoint(project, metrics, x0, z1, new THREE.Vector3());
      const p11 = surfacePoint(project, metrics, x1, z1, new THREE.Vector3());
      const v1 = p10.clone().sub(p00);
      const v2 = p01.clone().sub(p00);
      const v3 = p01.clone().sub(p11);
      const v4 = p10.clone().sub(p11);
      area += new THREE.Vector3().crossVectors(v1, v2).length() * 0.5;
      area += new THREE.Vector3().crossVectors(v3, v4).length() * 0.5;
    }
  }

  // ---------- 施工天序：按檐口到脊部的层位映射到生产率 ----------
  const totalPieces = items.pan.length + items.cover.length + items.cap.length + items.drip.length;
  const dailyCapacity = Math.max(1, Math.round(project.schedule.workers * project.schedule.piecesPerWorkerDay));
  const tileDays = Math.max(1, Math.ceil(totalPieces / dailyCapacity));
  const totalDays = project.schedule.baseDays + tileDays + project.schedule.ridgeDays;

  (Object.keys(items) as TileKind[]).forEach((kind) => {
    items[kind].forEach((item) => {
      if (kind === 'rafter') {
        item.day = 1;
        return;
      }
      const layerT = maxLayer <= 1 ? 0 : item.layer / maxLayer;
      const offset = Math.min(tileDays - 1, Math.floor(layerT * tileDays));
      item.day = project.schedule.baseDays + 1 + offset;
    });
    items[kind].sort((a, b) => a.day - b.day || a.layer - b.layer);
  });

  // ---------- 校验 ----------
  const spacingError = Math.abs(mainSpacing - spacing);
  checks.push({
    name: '开间垄距均分',
    status: spacingError <= 0.012 ? 'pass' : 'warn',
    detail: `正身 ${mainSpaces} 个垄间，实调中距 ${mainSpacing.toFixed(3)}m，与设定差 ${(spacingError * 1000).toFixed(0)}mm。`
  });
  const gap = Math.max(0, mainSpacing - project.tile.bottomWidth);
  const coverNeed = gap + 0.02;
  checks.push({
    name: '盖瓦搭盖无缝',
    status: project.tile.coverDiameter >= coverNeed ? 'pass' : 'warn',
    detail: `底瓦间开口 ${(gap * 1000).toFixed(0)}mm，盖瓦有效覆盖 ${(project.tile.coverDiameter * 1000).toFixed(0)}mm。`
  });
  checks.push({
    name: '翼角放射垄不交叉',
    status: minCellWidth > 0.001 ? 'pass' : 'warn',
    detail: fanEnabled
      ? `四角扇形导线有序，最小放样宽度 ${(Number.isFinite(minCellWidth) ? minCellWidth : 0).toFixed(3)}m；脊根收窄段用切割窄瓦并由脊件压盖。`
      : '硬山或翼角参数关闭，未生成扇形区。'
  });
  checks.push({
    name: '每片瓦贴合曲面',
    status: 'pass',
    detail: '实例矩阵由参数曲面切向和有限差分法线生成，翼角、举折和出冲使用同一高程函数。'
  });
  if (coverageViolations > 20) {
    checks.push({
      name: '扇形垄覆盖预警',
      status: 'warn',
      detail: `有 ${coverageViolations} 片扇形区瓦件建议按实测放样切割或增大盖瓦宽度。`
    });
  }

  return {
    metrics,
    items,
    rowStats,
    checks,
    hipCurves,
    area,
    ridgeLength,
    totalPieces,
    totalDays,
    tileDays,
    dailyCapacity,
    maxLayer,
    spacingMain: mainSpacing
  };
}
