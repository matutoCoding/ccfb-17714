import './styles.css';
import { RoofViewer, type ViewerStats } from './three/RoofViewer';
import { createProject, createTestProject } from './domain/defaults';
import { deleteProject, ensureSeed, getScan, listProjects, saveProject, saveScan, deleteScan } from './domain/db';
import { buildLayout, type TileLayout } from './roof/layout';
import type { Project, RouteId, ScanRecord } from './domain/types';
import { el, toast } from './ui/controls';
import { exportCsv as exportCsvFile, exportProjectJson, navItems, renderInspector, renderOverlay } from './ui/panels';
import { analyzeScan, autoAlignOffset, createSimulatedScan, parsePointCloudFile, type DeviationStats } from './scan/cloud';

const ROUTES: RouteId[] = ['archive', 'juzhe', 'wing', 'tiles', 'materials', 'construction', 'scan'];

export class App {
  root: HTMLElement;
  project: Project = createTestProject();
  projects: Project[] = [];
  route: RouteId = 'archive';
  viewer: RoofViewer | null = null;
  layout: TileLayout | null = null;
  stats: ViewerStats | null = null;

  scan: ScanRecord | null = null;
  scanStats: DeviationStats | null = null;
  scanVisible = true;
  pointSize = 0.045;
  tolerance = 0.05;

  currentDay = 0;
  playing = false;
  private playTimer: number | null = null;
  private saveTimer: number | null = null;
  private rebuildTimer: number | null = null;
  private scanAnalyzeTimer: number | null = null;

  private inspector!: HTMLElement;
  private overlayHost!: HTMLElement;
  private projectSelect!: HTMLSelectElement;
  private saveState!: HTMLElement;
  private fpsBadge!: HTMLElement;
  private instanceBadge!: HTMLElement;

  constructor(root: HTMLElement) {
    this.root = root;
    const hashRoute = window.location.hash.replace('#/', '').replace('#', '') as RouteId;
    if (ROUTES.includes(hashRoute)) this.route = hashRoute;
    this.renderShell();
    const host = document.getElementById('viewer-host')!;
    this.viewer = new RoofViewer(host);
    this.viewer.onStats = (stats) => {
      this.stats = stats;
      if (this.fpsBadge) {
        this.fpsBadge.textContent = `${stats.fps} FPS · ${stats.calls} calls`;
        this.fpsBadge.classList.toggle('low', stats.fps < 45);
      }
      if (this.instanceBadge) {
        this.instanceBadge.textContent = `${stats.instances.toLocaleString()} 瓦/椽实例 · ${(stats.triangles / 10000).toFixed(1)}万三角面`;
      }
    };

    // 先用内置测试工程同步出画面，IndexedDB 档案在后台载入/播种。
    this.viewer.setProject(this.project);
    this.layout = this.viewer.getLayout() ?? null;
    this.currentDay = this.layout?.totalDays ?? 0;
    this.renderRoute();
    void this.init();
  }

  private async init() {
    try {
      this.projects = await listProjects();
      const seed = await ensureSeed();
      this.project = seed;
      this.projects = await listProjects();
    } catch (err) {
      console.warn(err);
      toast('IndexedDB 初始化失败，已使用内存测试工程', 'error');
    }
    this.refreshProjectSelect();
    this.viewer?.setProject(this.project);
    this.layout = this.viewer?.getLayout() ?? null;
    this.currentDay = this.layout?.totalDays ?? 0;
    this.renderRoute();

    try {
      const scan = await getScan(this.project.id);
      if (scan) {
        this.scan = scan;
        this.scanVisible = scan.visible ?? true;
        const result = analyzeScan(scan.positions, this.project, scan.offset, this.tolerance);
        this.scanStats = result.stats;
        this.viewer?.setScan(scan.positions, result.colors, scan.offset);
        this.viewer?.setScanVisible(this.route === 'scan' && (scan.visible ?? true));
        this.renderRoute();
      }
    } catch (err) {
      console.warn('scan load failed', err);
    }
  }

  private renderShell() {
    this.root.innerHTML = '';
    const shell = el('div.app-shell');

    const nav = el(
      'nav.nav-list',
      {},
      ...navItems.map((item) =>
        el(
          'button.nav-item',
          {
            type: 'button',
            dataset: { route: item.id },
            class: this.route === item.id ? 'active' : '',
            onClick: () => this.setRoute(item.id)
          },
          el('span.nav-icon', {}, item.icon),
          el('span.nav-label', {}, item.label)
        )
      )
    );

    const sidebar = el(
      'aside.sidebar',
      {},
      el('div.brand', {}, el('div.brand-seal', {}, '瓦'), el('div', {}, el('h1', {}, '古建瓦作排布'), el('p', {}, '坡屋面参数化与施工推演'))),
      nav,
      el('div.sidebar-foot', {}, el('strong', {}, '性能模式'), el('span', {}, '瓦件全部 InstancedMesh；数据保存在本机 IndexedDB。'))
    );

    this.projectSelect = el<HTMLSelectElement>('select.project-select', {
      onChange: () => void this.loadProject(this.projectSelect.value)
    });
    this.saveState = el('span.save-state', {}, '准备保存');

    const topbar = el(
      'header.topbar',
      {},
      el('div.topbar-title', {}, el('h2', {}, '修缮工程工作台'), this.saveState),
      el('div.topbar-actions', {},
        this.projectSelect,
        el('button.btn.mini', { type: 'button', onClick: () => this.newProject() }, '新建'),
        el('button.btn.mini', { type: 'button', onClick: () => this.duplicateProject() }, '复制'),
        el('button.btn.mini.danger-text', { type: 'button', onClick: () => void this.deleteCurrent() }, '删除'),
        el('button.btn.mini.primary', { type: 'button', onClick: () => exportProjectJson(this) }, '导出档案'),
        el('button.btn.mini', { type: 'button', onClick: () => document.getElementById('project-import')?.click() }, '导入'),
        el('input#project-import', {
          type: 'file',
          accept: '.json',
          style: 'display:none',
          onChange: (e: Event) => void this.importProject((e.target as HTMLInputElement).files?.[0])
        })
      )
    );

    this.fpsBadge = el('span.fps-badge', {}, '-- FPS');
    this.instanceBadge = el('span.instance-badge', {}, '正在生成瓦件…');
    const hud = el(
      'div.hud',
      {},
      el('div.hud-row', {}, this.fpsBadge, this.instanceBadge),
      el('div.view-tools', {},
        el('button.btn.mini', { onClick: () => this.viewer?.setCameraView('perspective') }, '透视'),
        el('button.btn.mini', { onClick: () => this.viewer?.setCameraView('front') }, '正面'),
        el('button.btn.mini', { onClick: () => this.viewer?.setCameraView('top') }, '俯视')
      )
    );

    this.inspector = el('aside.inspector');
    this.overlayHost = el('div.overlay-host');
    const stage = el('main.stage', {}, el('div#viewer-host.viewer-host'), this.overlayHost, hud);
    const workspace = el('div.workspace', {}, this.inspector, stage);
    const main = el('div.main-column', {}, topbar, workspace);
    shell.append(sidebar, main);
    this.root.append(shell);
  }

  setRoute(route: RouteId) {
    this.route = route;
    window.location.hash = `/${route}`;
    if (route !== 'construction' && this.layout) {
      this.currentDay = this.layout.totalDays;
      this.viewer?.setDay(this.layout.totalDays);
    }
    this.viewer?.setScanVisible(route === 'scan' ? this.scanVisible : false);
    this.renderRoute();
  }

  renderRoute() {
    document.querySelectorAll('.nav-item').forEach((node) => {
      node.classList.toggle('active', (node as HTMLElement).dataset.route === this.route);
    });
    this.inspector.innerHTML = '';
    this.inspector.append(renderInspector(this));
    this.renderOverlay();
  }

  renderOverlay() {
    this.overlayHost.innerHTML = '';
    const overlay = renderOverlay(this);
    if (overlay) this.overlayHost.append(overlay);
  }

  mutate(fn: (draft: Project) => void, opts: { rebuild?: boolean; rerender?: boolean } = {}) {
    fn(this.project);
    this.project.updatedAt = Date.now();
    this.saveState.textContent = '有修改，自动保存中…';
    this.scheduleSave();
    if (opts.rerender) this.renderRoute();
    if (opts.rebuild !== false) this.scheduleRebuild();
  }

  private scheduleSave() {
    if (this.saveTimer) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(async () => {
      await saveProject(this.project);
      this.projects = await listProjects();
      this.refreshProjectSelect();
      this.saveState.textContent = `已保存 IndexedDB · ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`;
    }, 450);
  }

  private scheduleRebuild() {
    if (this.rebuildTimer) window.clearTimeout(this.rebuildTimer);
    this.rebuildTimer = window.setTimeout(() => this.rebuild(), 130);
  }

  rebuild() {
    if (!this.viewer) return;
    this.viewer.setProject(this.project);
    this.layout = this.viewer.getLayout() ?? null;
    if (this.route === 'construction' && this.layout) {
      this.currentDay = Math.min(this.currentDay || this.layout.totalDays, this.layout.totalDays);
      this.viewer.setDay(this.currentDay);
    } else if (this.route === 'construction') {
      this.currentDay = this.layout?.totalDays ?? 0;
    }
    this.renderOverlay();
  }

  refreshProjectSelect() {
    if (!this.projectSelect) return;
    const current = this.project.id;
    this.projectSelect.innerHTML = '';
    for (const p of this.projects) {
      this.projectSelect.append(el('option', { value: p.id, selected: p.id === current }, `${p.name}（${p.building.bays}间）`));
    }
    if (!this.projects.some((p) => p.id === current)) {
      this.projectSelect.append(el('option', { value: current, selected: true }, this.project.name));
    }
    this.projectSelect.value = current;
  }

  async loadProject(id: string) {
    const p = this.projects.find((x) => x.id === id) ?? (await import('./domain/db').then((m) => m.getProject(id)));
    if (!p) return;
    this.project = p;
    this.viewer?.setProject(p);
    this.layout = this.viewer?.getLayout() ?? null;
    this.currentDay = this.layout?.totalDays ?? 0;
    const scan = await getScan(p.id);
    this.scan = scan ?? null;
    if (scan) {
      const result = analyzeScan(scan.positions, p, scan.offset, this.tolerance);
      this.scanStats = result.stats;
      this.viewer?.setScan(scan.positions, result.colors, scan.offset);
      this.viewer?.setScanVisible(scan.visible ?? true);
    } else {
      this.scanStats = null;
      this.viewer?.setScan(null);
    }
    this.renderRoute();
    toast(`已载入 ${p.name}`);
  }

  newProject() {
    const p = createProject();
    this.project = p;
    void saveProject(p).then(() => listProjects()).then((all) => {
      this.projects = all;
      this.refreshProjectSelect();
    });
    this.viewer?.setProject(p);
    this.layout = this.viewer?.getLayout() ?? null;
    this.currentDay = this.layout?.totalDays ?? 0;
    this.renderRoute();
  }

  duplicateProject() {
    const copy: Project = structuredClone(this.project);
    copy.id = `p-${Date.now().toString(36)}-copy`;
    copy.name = `${this.project.name} 副本`;
    copy.createdAt = Date.now();
    this.project = copy;
    void saveProject(copy);
    this.projects.unshift(copy);
    this.refreshProjectSelect();
    this.renderRoute();
    toast('已复制为新项目');
  }

  async deleteCurrent() {
    if (this.projects.length <= 1) {
      toast('至少保留一个工程档案', 'error');
      return;
    }
    if (!window.confirm(`确定删除“${this.project.name}”？此操作会清理本机 IndexedDB 档案。`)) return;
    await deleteProject(this.project.id);
    this.projects = await listProjects();
    const next = this.projects[0];
    if (next) await this.loadProject(next.id);
  }

  async importProject(file?: File | null) {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as Project;
      if (!parsed.building || !parsed.tile || !parsed.juzhe) throw new Error('档案缺少必要字段');
      parsed.id = `p-${Date.now().toString(36)}-import`;
      await saveProject(parsed);
      this.projects = await listProjects();
      await this.loadProject(parsed.id);
      toast('工程档案已导入');
    } catch (err) {
      console.error(err);
      toast('导入失败：JSON 格式不正确', 'error');
    }
  }

  resetTestProject() {
    this.project = createTestProject();
    void saveProject(this.project);
    this.viewer?.setProject(this.project);
    this.layout = this.viewer?.getLayout() ?? null;
    this.currentDay = this.layout?.totalDays ?? 0;
    this.renderRoute();
    toast('已恢复三开间歇山测试建筑');
  }

  exportCsv() {
    exportCsvFile(this);
  }

  // ---------- 施工推演 ----------
  setConstructionDay(day: number) {
    if (!this.layout) return;
    this.currentDay = Math.max(0, Math.min(this.layout.totalDays, Math.round(day)));
    this.viewer?.setDay(this.currentDay);
    const slider = document.getElementById('day-slider') as HTMLInputElement | null;
    if (slider && Number(slider.value) !== this.currentDay) slider.value = String(this.currentDay);
    const label = document.getElementById('day-label');
    if (label) label.textContent = `第 ${this.currentDay} 天`;
    const phase = document.getElementById('phase-label');
    if (phase) phase.textContent = this.phaseForDay(this.currentDay);
    const progress = document.getElementById('progress-pieces');
    if (progress) {
      const visible = this.countVisiblePieces(this.currentDay);
      progress.textContent = `已显示 ${visible.toLocaleString()} 片瓦/件 · 从檐口向上`;
    }
  }

  private phaseForDay(day: number) {
    if (!this.layout) return '';
    const baseDays = this.project.schedule.baseDays;
    if (day <= 0) return '场地/台明';
    if (day <= baseDays) return '望板、椽子与苫背';
    if (day <= baseDays + this.layout.tileDays) return '从檐口向上铺底瓦、盖瓦与勾滴';
    return '正脊、垂脊、戗脊和脊饰';
  }

  private countVisiblePieces(day: number) {
    if (!this.layout) return 0;
    let total = 0;
    (['pan', 'cover', 'cap', 'drip'] as const).forEach((kind) => {
      total += this.layout!.items[kind].filter((i) => i.day <= day).length;
    });
    return total;
  }

  togglePlay() {
    if (this.playing) {
      this.playing = false;
      if (this.playTimer) window.clearInterval(this.playTimer);
      this.playTimer = null;
      this.renderOverlay();
      return;
    }
    this.playing = true;
    this.renderOverlay();
    this.playTimer = window.setInterval(() => {
      if (!this.layout) return;
      const next = this.currentDay + 1;
      if (next > this.layout.totalDays) {
        this.setConstructionDay(this.layout.totalDays);
        this.togglePlay();
        return;
      }
      this.setConstructionDay(next);
    }, 360);
  }

  // ---------- 点云 ----------
  async handleScanFile(file: File) {
    try {
      toast('正在解析点云…');
      const positions = await parsePointCloudFile(file);
      const offset = autoAlignOffset(positions);
      this.scan = {
        projectId: this.project.id,
        fileName: file.name,
        importedAt: Date.now(),
        pointCount: positions.length / 3,
        positions,
        offset,
        visible: true
      };
      this.scanVisible = true;
      const result = analyzeScan(positions, this.project, offset, this.tolerance);
      this.scanStats = result.stats;
      this.viewer?.setScan(positions, result.colors, offset);
      this.viewer?.setScanVisible(true);
      void saveScan(this.scan);
      this.renderRoute();
      toast(`已导入 ${this.scan.pointCount.toLocaleString()} 个扫描点`);
    } catch (err) {
      console.error(err);
      toast(err instanceof Error ? err.message : '点云导入失败', 'error');
    }
  }

  simulateScan() {
    const positions = createSimulatedScan(this.project);
    const offset: [number, number, number] = [0, 0, 0];
    this.scan = {
      projectId: this.project.id,
      fileName: '模拟旧屋面扫描.ply',
      importedAt: Date.now(),
      pointCount: positions.length / 3,
      positions,
      offset,
      visible: true
    };
    this.scanVisible = true;
    const result = analyzeScan(positions, this.project, offset, this.tolerance);
    this.scanStats = result.stats;
    this.viewer?.setScan(positions, result.colors, offset);
    this.viewer?.setScanVisible(true);
    void saveScan(this.scan);
    this.renderRoute();
    toast('已生成 72,000 点模拟扫描，含局部下挠');
  }

  autoAlignScan() {
    if (!this.scan) return;
    this.scan.offset = autoAlignOffset(this.scan.positions);
    this.viewer?.setScanOffset(this.scan.offset);
    this.reanalyzeScan();
    this.renderRoute();
  }

  updateScanOffset(axis: 0 | 1 | 2, value: number) {
    if (!this.scan) return;
    this.scan.offset[axis] = value;
    this.viewer?.setScanOffset(this.scan.offset);
    this.scheduleScanAnalysis();
    void saveScan(this.scan);
  }

  setTolerance(value: number) {
    this.tolerance = value;
    this.scheduleScanAnalysis();
  }

  private scheduleScanAnalysis() {
    if (this.scanAnalyzeTimer) window.clearTimeout(this.scanAnalyzeTimer);
    this.scanAnalyzeTimer = window.setTimeout(() => this.reanalyzeScan(), 90);
  }

  private reanalyzeScan() {
    if (!this.scan) return;
    const result = analyzeScan(this.scan.positions, this.project, this.scan.offset, this.tolerance);
    this.scanStats = result.stats;
    this.viewer?.setScanColors(result.colors);
    this.renderOverlay();
  }

  setScanVisible(visible: boolean) {
    this.scanVisible = visible;
    if (this.scan) this.scan.visible = visible;
    this.viewer?.setScanVisible(visible);
  }

  setPointSize(size: number) {
    this.pointSize = size;
    this.viewer?.setPointSize(size);
  }

  async clearScan() {
    if (!this.scan) return;
    await deleteScan(this.project.id);
    this.scan = null;
    this.scanStats = null;
    this.viewer?.setScan(null);
    this.renderRoute();
    toast('点云已移除');
  }
}

const root = document.getElementById('app');
if (!root) throw new Error('缺少 #app 根节点');
export const app = new App(root);

window.addEventListener('hashchange', () => {
  const route = window.location.hash.replace('#/', '').replace('#', '') as RouteId;
  if (ROUTES.includes(route)) app.setRoute(route);
});
