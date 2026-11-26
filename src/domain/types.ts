export type RoofForm = 'hard' | 'xieshan' | 'wudian';
export type CurveMode = 'fashi' | 'qing';
export type RouteId =
  | 'archive'
  | 'juzhe'
  | 'wing'
  | 'tiles'
  | 'materials'
  | 'construction'
  | 'scan';

export interface BuildingParams {
  name: string;
  code: string;
  location: string;
  era: string;
  bays: number;
  bayWidths: number[];
  depth: number;
  eaveHeight: number;
  platformHeight: number;
  /** 檐出：檐柱中心线至檐椽端头的水平距离，m */
  eaveOut: number;
  /** 两山出梢，m */
  gableOut: number;
  roofForm: RoofForm;
  notes: string;
}

export interface JuzheParams {
  mode: CurveMode;
  stepCount: number;
  /** 每一步架水平长度，m；测试工程按进深与檐出折算 */
  stepWidth: number;
  /** 清式檐步至脊步举高系数起点/终点 */
  qingStart: number;
  qingEnd: number;
  /** 营造法式总举高 / 总架深 */
  fashiRaiseRatio: number;
  /** 折屋幂曲线指数，越大檐步越平缓、脊步越陡 */
  fashiPower: number;
}

export interface WingParams {
  enabled: boolean;
  /** 翼角起翘高度，m */
  lift: number;
  /** 出冲：角梁端沿对角线外冲，m */
  chong: number;
  /** 角部扇形区沿檐口的展开长度，m */
  fanReach: number;
  /** 翼角椽子中距，m */
  rafterSpacing: number;
}

export interface TileSpec {
  /** 盖瓦垄中到中，m */
  rowSpacing: number;
  /** 顺坡外露节长，m */
  exposedLength: number;
  bottomLength: number;
  bottomWidth: number;
  coverLength: number;
  coverDiameter: number;
  capDiameter: number;
  dripWidth: number;
  lossRate: number;
  /** 做法：满裹/裹垄等只影响显示宽度系数 */
  panLapFactor: number;
  coverWidthFactor: number;
  moss: number;
  dust: number;
  glaze: number;
}

export interface ScheduleParams {
  workers: number;
  piecesPerWorkerDay: number;
  /** 首天苫背、末几天调脊 */
  baseDays: number;
  ridgeDays: number;
}

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  building: BuildingParams;
  juzhe: JuzheParams;
  wing: WingParams;
  tile: TileSpec;
  schedule: ScheduleParams;
}

export interface ScanRecord {
  projectId: string;
  fileName: string;
  importedAt: number;
  pointCount: number;
  positions: Float32Array;
  offset: [number, number, number];
  visible: boolean;
}

export interface MaterialRow {
  name: string;
  spec: string;
  unit: string;
  net: number;
  lossRate: number;
  gross: number;
  note: string;
}
