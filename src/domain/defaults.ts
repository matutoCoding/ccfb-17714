import type { Project } from './types';

export const STORAGE_KEY = 'gujian-roof-projects-v1';
export const DB_NAME = 'gujian-roof-db';
export const DB_VERSION = 1;
export const PROJECT_STORE = 'projects';
export const SCAN_STORE = 'scans';

export function createTestProject(): Project {
  const now = Date.now();
  return {
    id: 'test-san-kai-xieshan',
    name: '三开间歇山小殿（测试参数）',
    createdAt: now,
    updatedAt: now,
    building: {
      name: '青芜殿',
      code: 'TEST-XS-001',
      location: '虚拟测试标段',
      era: '明清风格复原参数',
      bays: 3,
      bayWidths: [3.4, 3.8, 3.4],
      depth: 7.2,
      eaveHeight: 4.2,
      platformHeight: 0.65,
      eaveOut: 1.35,
      gableOut: 0.72,
      roofForm: 'xieshan',
      notes:
        '测试建筑：面阔 10.6m，进深 7.2m。用于验证举折、翼角放射垄、勾滴排布、工程量和施工推演。'
    },
    juzhe: {
      mode: 'qing',
      stepCount: 7,
      stepWidth: 0.82,
      qingStart: 0.5,
      qingEnd: 0.9,
      fashiRaiseRatio: 0.33,
      fashiPower: 1.55
    },
    wing: {
      enabled: true,
      lift: 0.62,
      chong: 0.48,
      fanReach: 2.35,
      rafterSpacing: 0.28
    },
    tile: {
      rowSpacing: 0.122,
      exposedLength: 0.108,
      bottomLength: 0.22,
      bottomWidth: 0.146,
      coverLength: 0.25,
      coverDiameter: 0.068,
      capDiameter: 0.092,
      dripWidth: 0.154,
      lossRate: 0.06,
      panLapFactor: 1.08,
      coverWidthFactor: 1.02,
      moss: 0.58,
      dust: 0.42,
      glaze: 0.72
    },
    schedule: {
      workers: 18,
      piecesPerWorkerDay: 42,
      baseDays: 2,
      ridgeDays: 4
    }
  };
}

export function createProject(name = '新修缮工程'): Project {
  const base = createTestProject();
  const now = Date.now();
  return {
    ...structuredClone(base),
    id: `p-${now.toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
    name,
    createdAt: now,
    updatedAt: now
  };
}

export function normalizeBayWidths(project: Project) {
  const b = project.building;
  const count = Math.max(1, Math.round(b.bays || 1));
  b.bays = count;
  const next = Array.from({ length: count }, (_, i) => {
    if (b.bayWidths[i]) return b.bayWidths[i];
    if (i === Math.floor(count / 2) && count % 2 === 1) return 3.8;
    return 3.4;
  });
  b.bayWidths = next;
}
