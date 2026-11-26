import type { App } from '../main';
import { normalizeBayWidths } from '../domain/defaults';
import { buildMaterialRows, rowsToCsv } from '../domain/materials';
import { downloadText, el, card, numberField, rangeField, selectField, checkField, button, metricGrid, table, badge } from './controls';
import type { RouteId, RoofForm, CurveMode } from '../domain/types';

const fmt = (v: number, n = 2) => (Number.isFinite(v) ? v.toFixed(n) : '—');

function curveSvg(app: App) {
  const layout = app.layout;
  if (!layout) return el('div');
  const profile = layout.metrics.profile;
  const w = 330;
  const h = 178;
  const px = 38;
  const py = 18;
  const pw = w - px - 18;
  const ph = h - py - 34;
  const xy = (q: number, y: number) => [px + q * pw, py + (1 - y) * ph] as const;
  const path = profile
    .map((pt, i) => {
      const [x, y] = xy(pt.q, pt.y);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const dots = profile
    .map((pt) => {
      const [x, y] = xy(pt.q, pt.y);
      return `<circle cx="${x}" cy="${y}" r="3.2" fill="#b4532a" stroke="#fff" stroke-width="1.5"/>`;
    })
    .join('');
  return el(
    'div.curve-chart',
    {
      html: `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="举折曲线">
      <rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="8" fill="#f7f3e9" stroke="#ded4bf"/>
      ${[0.25, 0.5, 0.75].map((t) => `<line x1="${px}" x2="${px + pw}" y1="${py + ph * t}" y2="${py + ph * t}" stroke="#e4dac7" stroke-dasharray="4 5"/>`).join('')}
      <line x1="${px}" y1="${py}" x2="${px}" y2="${py + ph}" stroke="#9b917e"/>
      <line x1="${px}" y1="${py + ph}" x2="${px + pw}" y2="${py + ph}" stroke="#9b917e"/>
      <path d="${path}" fill="none" stroke="#9f3f24" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
      ${dots}
      <text x="${px}" y="${h - 8}" font-size="11" fill="#6f6658">檐口</text>
      <text x="${px + pw - 28}" y="${h - 8}" font-size="11" fill="#6f6658">正脊</text>
      <text x="8" y="${py + 8}" font-size="11" fill="#6f6658">举高</text>
    </svg>`
    }
  );
}

function archivePanel(app: App) {
  const p = app.project;
  const b = p.building;
  const bayInputs = el(
    'div.bay-grid',
    {},
    ...b.bayWidths.map((w, i) =>
      numberField({
        label: `第${i + 1}间`,
        value: w,
        min: 1.8,
        max: 6,
        step: 0.1,
        unit: 'm',
        onChange: (v) =>
          app.mutate((draft) => {
            draft.building.bayWidths[i] = v;
          })
      })
    )
  );

  return el(
    'div.panel-stack',
    {},
    card(
      '项目与建筑档案',
      el('label.field', {}, el('span.field-label', {}, '工程名称'), el('input', {
        value: p.name,
        onInput: (e: Event) => app.mutate((d) => (d.name = (e.target as HTMLInputElement).value), { rebuild: false })
      })),
      el('label.field', {}, el('span.field-label', {}, '殿宇名称'), el('input', {
        value: b.name,
        onInput: (e: Event) => app.mutate((d) => (d.building.name = (e.target as HTMLInputElement).value), { rebuild: false })
      })),
      el('div.field-2col', {},
        el('label.field', {}, el('span.field-label', {}, '编号'), el('input', {
          value: b.code,
          onInput: (e: Event) => app.mutate((d) => (d.building.code = (e.target as HTMLInputElement).value), { rebuild: false })
        })),
        el('label.field', {}, el('span.field-label', {}, '地点'), el('input', {
          value: b.location,
          onInput: (e: Event) => app.mutate((d) => (d.building.location = (e.target as HTMLInputElement).value), { rebuild: false })
        }))
      ),
      el('label.field', {}, el('span.field-label', {}, '年代/做法'), el('input', {
        value: b.era,
        onInput: (e: Event) => app.mutate((d) => (d.building.era = (e.target as HTMLInputElement).value), { rebuild: false })
      })),
      el('label.field', {}, el('span.field-label', {}, '档案备注'), el('textarea', {
        rows: 3,
        onInput: (e: Event) => app.mutate((d) => (d.building.notes = (e.target as HTMLTextAreaElement).value), { rebuild: false })
      }, b.notes))
    ),
    card(
      '开间、进深与屋顶形式',
      numberField({
        label: '开间数',
        value: b.bays,
        min: 1,
        max: 9,
        step: 1,
        unit: '间',
        onChange: (v) =>
          app.mutate((d) => {
            d.building.bays = Math.round(v);
            normalizeBayWidths(d);
          }, { rerender: true })
      }),
      bayInputs,
      rangeField({ label: '通进深', value: b.depth, min: 4, max: 14, step: 0.1, unit: 'm', format: (v) => `${v.toFixed(1)}m`, onChange: (v) => app.mutate((d) => (d.building.depth = v)) }),
      rangeField({ label: '檐柱高度', value: b.eaveHeight, min: 2.8, max: 7, step: 0.1, format: (v) => `${v.toFixed(1)}m`, onChange: (v) => app.mutate((d) => (d.building.eaveHeight = v)) }),
      rangeField({ label: '台明高度', value: b.platformHeight, min: 0.2, max: 1.4, step: 0.05, format: (v) => `${v.toFixed(2)}m`, onChange: (v) => app.mutate((d) => (d.building.platformHeight = v)) }),
      rangeField({ label: '檐出', value: b.eaveOut, min: 0.5, max: 2.4, step: 0.05, format: (v) => `${v.toFixed(2)}m`, onChange: (v) => app.mutate((d) => (d.building.eaveOut = v)) }),
      rangeField({ label: '两山出梢', value: b.gableOut, min: 0.1, max: 1.5, step: 0.04, format: (v) => `${v.toFixed(2)}m`, onChange: (v) => app.mutate((d) => (d.building.gableOut = v)) }),
      el('div.form-choice', {},
        ...([
          ['hard', '硬山'],
          ['xieshan', '歇山'],
          ['wudian', '庑殿']
        ] as [RoofForm, string][]).map(([value, label]) =>
          button(label, () => app.mutate((d) => (d.building.roofForm = value), { rerender: true }), b.roofForm === value ? 'primary' : '')
        )
      ),
      el('div.actions', {}, button('恢复三开间歇山测试参数', () => app.resetTestProject(), 'ghost'))
    )
  );
}

function juzhePanel(app: App) {
  const j = app.project.juzhe;
  const m = app.layout?.metrics;
  return el(
    'div.panel-stack',
    {},
    card(
      '算法体系',
      el('div.form-choice.two', {},
        button('清式举架', () => app.mutate((d) => (d.juzhe.mode = 'qing'), { rerender: true }), j.mode === 'qing' ? 'primary' : ''),
        button('营造法式举折', () => app.mutate((d) => (d.juzhe.mode = 'fashi'), { rerender: true }), j.mode === 'fashi' ? 'primary' : '')
      ),
      j.mode === 'qing'
        ? el('p.hint', {}, '按檐步至脊步递增的举架系数计算：每步举高 = 步架 × 举数，曲线在檩位处折转。')
        : el('p.hint', {}, '先按前后檐通深定总举高，再以折势指数生成“檐缓脊陡”的折屋曲线。')
    ),
    card(
      '步架与举高',
      rangeField({ label: '步架数', value: j.stepCount, min: 3, max: 11, step: 1, format: (v) => `${v} 步`, onChange: (v) => app.mutate((d) => { d.juzhe.stepCount = Math.round(v); }, { rerender: false }) }),
      rangeField({
        label: '每步架水平长',
        value: m?.effectiveStep ?? j.stepWidth,
        min: 0.45,
        max: 1.4,
        step: 0.01,
        format: (v) => `${v.toFixed(2)}m`,
        onChange: (v) =>
          app.mutate((d) => {
            d.juzhe.stepWidth = v;
            d.building.eaveOut = Math.max(0.35, d.juzhe.stepCount * v - d.building.depth / 2);
          })
      }),
      j.mode === 'qing'
        ? el('div.field-stack', {},
            rangeField({ label: '檐步举数', value: j.qingStart, min: 0.35, max: 0.75, step: 0.01, format: (v) => `${Math.round(v * 10)} 举`, onChange: (v) => app.mutate((d) => (d.juzhe.qingStart = v)) }),
            rangeField({ label: '脊步举数', value: j.qingEnd, min: 0.7, max: 1.15, step: 0.01, format: (v) => `${Math.round(v * 10)} 举`, onChange: (v) => app.mutate((d) => (d.juzhe.qingEnd = v)) })
          )
        : el('div.field-stack', {},
            rangeField({ label: '总举高 / 前后檐通深', value: j.fashiRaiseRatio, min: 0.22, max: 0.48, step: 0.01, format: (v) => `${v.toFixed(2)}`, onChange: (v) => app.mutate((d) => (d.juzhe.fashiRaiseRatio = v)) }),
            rangeField({ label: '折势指数', value: j.fashiPower, min: 1.05, max: 2.4, step: 0.05, format: (v) => v.toFixed(2), onChange: (v) => app.mutate((d) => (d.juzhe.fashiPower = v)) })
          )
    ),
    card('当前曲线', curveSvg(app)),
    m
      ? metricGrid([
          { label: '架深（檐口至脊）', value: `${fmt(m.totalRun)}m` },
          { label: '总举高', value: `${fmt(m.ridgeHeight)}m` },
          { label: '屋面形式', value: m.formLabel },
          { label: '有效步架', value: `${fmt(m.effectiveStep, 3)}m` }
        ])
      : null
  );
}

function wingPanel(app: App) {
  const w = app.project.wing;
  return el(
    'div.panel-stack',
    {},
    card(
      '翼角生成参数',
      checkField('启用翼角起翘/出冲与扇形垄', w.enabled, (v) => app.mutate((d) => (d.wing.enabled = v), { rerender: true }), '硬山以正身垄为主；歇山、庑殿生成四角放射垄。'),
      rangeField({ label: '起翘高度', value: w.lift, min: 0, max: 1.2, step: 0.02, unit: 'm', format: (v) => `${v.toFixed(2)}m`, onChange: (v) => app.mutate((d) => (d.wing.lift = v)) }),
      rangeField({ label: '出冲长度', value: w.chong, min: 0, max: 1.1, step: 0.02, format: (v) => `${v.toFixed(2)}m`, onChange: (v) => app.mutate((d) => (d.wing.chong = v)) }),
      rangeField({ label: '扇形区檐口展开', value: w.fanReach, min: 0.9, max: 3, step: 0.05, format: (v) => `${v.toFixed(2)}m`, onChange: (v) => app.mutate((d) => (d.wing.fanReach = v)) }),
      rangeField({ label: '翼角椽中距', value: w.rafterSpacing, min: 0.16, max: 0.55, step: 0.02, format: (v) => `${v.toFixed(2)}m`, onChange: (v) => app.mutate((d) => (d.wing.rafterSpacing = v)) })
    ),
    card(
      '跟随构件',
      el('ul.check-list', {},
        el('li.pass', {}, '角梁：从正脊端到出冲角点，与瓦垄共用曲面'),
        el('li.pass', {}, '放射椽：扇形导线隔垄生成，随举折和起翘弯曲'),
        el('li.pass', {}, '扇面瓦：每垄长度、夹角均由檐口弧线和脊部内边界求出'),
        el('li', {}, '现场可依据点云偏差再微调单角起翘值')
      ),
      el('div.actions', {},
        button('透视', () => app.viewer?.setCameraView('perspective')),
        button('正面', () => app.viewer?.setCameraView('front')),
        button('俯视', () => app.viewer?.setCameraView('top'))
      )
    )
  );
}

function tilesPanel(app: App) {
  const t = app.project.tile;
  const l = app.layout;
  return el(
    'div.panel-stack',
    {},
    card(
      '瓦件规格与垄距',
      rangeField({ label: '盖瓦垄中距', value: t.rowSpacing, min: 0.1, max: 0.36, step: 0.005, format: (v) => `${(v * 100).toFixed(1)}cm`, onChange: (v) => app.mutate((d) => (d.tile.rowSpacing = v)) }),
      rangeField({ label: '顺坡外露节长', value: t.exposedLength, min: 0.08, max: 0.26, step: 0.005, format: (v) => `${(v * 100).toFixed(1)}cm`, onChange: (v) => app.mutate((d) => (d.tile.exposedLength = v)) }),
      el('div.field-2col', {},
        numberField({ label: '底瓦长', value: t.bottomLength, min: 0.16, max: 0.42, step: 0.01, unit: 'm', onChange: (v) => app.mutate((d) => (d.tile.bottomLength = v)) }),
        numberField({ label: '底瓦宽', value: t.bottomWidth, min: 0.1, max: 0.32, step: 0.01, unit: 'm', onChange: (v) => app.mutate((d) => (d.tile.bottomWidth = v)) }),
        numberField({ label: '盖瓦长', value: t.coverLength, min: 0.16, max: 0.45, step: 0.01, onChange: (v) => app.mutate((d) => (d.tile.coverLength = v)) }),
        numberField({ label: '盖瓦径', value: t.coverDiameter, min: 0.04, max: 0.16, step: 0.005, onChange: (v) => app.mutate((d) => (d.tile.coverDiameter = v)) }),
        numberField({ label: '勾头径', value: t.capDiameter, min: 0.06, max: 0.2, step: 0.005, onChange: (v) => app.mutate((d) => (d.tile.capDiameter = v)) }),
        numberField({ label: '滴水宽', value: t.dripWidth, min: 0.12, max: 0.34, step: 0.01, onChange: (v) => app.mutate((d) => (d.tile.dripWidth = v)) })
      ),
      rangeField({ label: '定额损耗率', value: t.lossRate, min: 0, max: 0.2, step: 0.01, format: (v) => `${(v * 100).toFixed(0)}%`, onChange: (v) => app.mutate((d) => (d.tile.lossRate = v)) })
    ),
    card(
      '釉色、苔藓与积灰',
      rangeField({ label: '釉面反光/清漆', value: t.glaze, min: 0, max: 1, step: 0.02, format: (v) => `${Math.round(v * 100)}%`, onChange: (v) => app.mutate((d) => (d.tile.glaze = v)) }),
      rangeField({ label: '苔藓（阴坡/缓坡/斑块）', value: t.moss, min: 0, max: 1, step: 0.02, format: (v) => `${Math.round(v * 100)}%`, onChange: (v) => app.mutate((d) => (d.tile.moss = v)) }),
      rangeField({ label: '积灰（缓坡/向阳面）', value: t.dust, min: 0, max: 1, step: 0.02, format: (v) => `${Math.round(v * 100)}%`, onChange: (v) => app.mutate((d) => (d.tile.dust = v)) })
    ),
    l
      ? card(
          '排布校验',
          ...l.checks.map((c) =>
            el('div.check-row', {}, badge(c.status === 'pass' ? '通过' : '预警', c.status), el('div', {}, el('strong', {}, c.name), el('p', {}, c.detail)))
          )
        )
      : null
  );
}

function materialsPanel(app: App) {
  const rows = app.layout ? buildMaterialRows(app.project, app.layout) : [];
  return el(
    'div.panel-stack',
    {},
    card(
      '用料清单',
      metricGrid([
        { label: '瓦件排布总数', value: app.layout ? app.layout.totalPieces.toLocaleString() : '—' },
        { label: '曲面面积', value: app.layout ? `${fmt(app.layout.area, 1)}㎡` : '—' },
        { label: '清单条目', value: String(rows.length) }
      ]),
      el('div.actions', {},
        button('导出 CSV 清单', () => app.exportCsv(), 'primary'),
        button('打印', () => window.print(), 'ghost')
      ),
      el('p.hint', {}, '数量为参数化放样净量；含损耗量按不同构件附加 2%～3% 施工损耗。CSV 可直接用 Excel 打开。')
    )
  );
}

function constructionPanel(app: App) {
  const s = app.project.schedule;
  const l = app.layout;
  return el(
    'div.panel-stack',
    {},
    card(
      '班组与工期',
      rangeField({ label: '班组人数', value: s.workers, min: 4, max: 60, step: 1, format: (v) => `${v} 人`, onChange: (v) => app.mutate((d) => (d.schedule.workers = Math.round(v))) }),
      rangeField({ label: '人均铺设效率', value: s.piecesPerWorkerDay, min: 12, max: 120, step: 1, format: (v) => `${v} 片/工日`, onChange: (v) => app.mutate((d) => (d.schedule.piecesPerWorkerDay = Math.round(v))) }),
      rangeField({ label: '苫背/望板天数', value: s.baseDays, min: 0, max: 10, step: 1, format: (v) => `${v} 天`, onChange: (v) => app.mutate((d) => (d.schedule.baseDays = Math.round(v))) }),
      rangeField({ label: '调脊天数', value: s.ridgeDays, min: 1, max: 12, step: 1, format: (v) => `${v} 天`, onChange: (v) => app.mutate((d) => (d.schedule.ridgeDays = Math.round(v))) })
    ),
    l
      ? card(
          '推演口径',
          metricGrid([
            { label: '日产能', value: l.dailyCapacity.toLocaleString(), sub: '片/天' },
            { label: '铺瓦工期', value: `${l.tileDays} 天` },
            { label: '总工期', value: `${l.totalDays} 天` },
            { label: '最高层位', value: `${l.maxLayer + 1} 皮` }
          ]),
          el('p.hint', {}, '实例按“檐口皮数 → 脊部皮数”排序；拖动下方时间轴可逐层检查底瓦、盖瓦、勾滴和脊件。')
        )
      : null
  );
}

function scanPanel(app: App) {
  const scan = app.scan;
  const stats = app.scanStats;
  return el(
    'div.panel-stack',
    {},
    card(
      '旧屋面扫描点云',
      el('div.actions', {},
        button('导入 PLY/XYZ/CSV', () => (document.getElementById('scan-file') as HTMLInputElement)?.click(), 'primary'),
        button('生成模拟扫描', () => app.simulateScan(), 'ghost')
      ),
      el('input#scan-file', {
        type: 'file',
        accept: '.ply,.xyz,.txt,.csv,.pts',
        style: 'display:none',
        onChange: async (e: Event) => {
          const input = e.target as HTMLInputElement;
          const file = input.files?.[0];
          if (file) await app.handleScanFile(file);
          input.value = '';
        }
      }),
      el('p.hint', {}, '支持 ASCII/Binary PLY 与 x y z 文本列。导入后自动按包围盒平面中心和最低点对齐。'),
      scan
        ? el('div.scan-meta', {},
            el('strong', {}, scan.fileName),
            el('span', {}, `${scan.pointCount.toLocaleString()} 点`),
            el('div.actions', {},
              button('自动对齐', () => app.autoAlignScan()),
              button('移除点云', () => app.clearScan(), 'danger')
            )
          )
        : el('p.empty', {}, '尚未导入扫描；可先生成一份带局部下陷的测试点云。')
    ),
    scan
      ? card(
          '叠加与偏差',
          checkField('显示扫描点云', app.scanVisible, (v) => app.setScanVisible(v)),
          rangeField({ label: '点大小', value: app.pointSize, min: 0.015, max: 0.12, step: 0.005, format: (v) => v.toFixed(3), onChange: (v) => app.setPointSize(v) }),
          rangeField({ label: '偏差预警阈值', value: app.tolerance, min: 0.01, max: 0.2, step: 0.005, format: (v) => `${(v * 100).toFixed(1)}cm`, onChange: (v) => app.setTolerance(v) }),
          el('div.field-3col', {},
            numberField({ label: 'X偏移', value: scan.offset[0], min: -5, max: 5, step: 0.02, onChange: (v) => app.updateScanOffset(0, v) }),
            numberField({ label: 'Y偏移', value: scan.offset[1], min: -5, max: 5, step: 0.02, onChange: (v) => app.updateScanOffset(1, v) }),
            numberField({ label: 'Z偏移', value: scan.offset[2], min: -5, max: 5, step: 0.02, onChange: (v) => app.updateScanOffset(2, v) })
          )
        )
      : null,
    stats
      ? card(
          '偏差统计',
          metricGrid([
            { label: '平均偏差', value: `${fmt(stats.mean * 100, 1)}cm` },
            { label: 'RMS', value: `${fmt(stats.rms * 100, 1)}cm` },
            { label: '最大上翘', value: `${fmt(stats.max * 100, 1)}cm` },
            { label: '最大下挠', value: `${fmt(stats.min * 100, 1)}cm` }
          ]),
          el('div.check-row', {}, badge(stats.overRate > 0.2 ? '预警' : '通过', stats.overRate > 0.2 ? 'warn' : 'pass'),
            el('div', {}, el('strong', {}, `超阈值点 ${(stats.overRate * 100).toFixed(1)}%`), el('p', {}, `阈值 ±${(stats.tolerance * 100).toFixed(1)}cm，共 ${stats.over.toLocaleString()} 点。`)))
        )
      : null
  );
}

export function renderInspector(app: App): HTMLElement {
  switch (app.route) {
    case 'archive':
      return archivePanel(app);
    case 'juzhe':
      return juzhePanel(app);
    case 'wing':
      return wingPanel(app);
    case 'tiles':
      return tilesPanel(app);
    case 'materials':
      return materialsPanel(app);
    case 'construction':
      return constructionPanel(app);
    case 'scan':
      return scanPanel(app);
  }
}

function legend() {
  return el(
    'div.legend',
    {},
    el('span', {}, el('i.swatch.pan'), '底瓦垄'),
    el('span', {}, el('i.swatch.cover'), '盖瓦/勾头'),
    el('span', {}, el('i.swatch.drip'), '滴水'),
    el('span', {}, el('i.swatch.moss'), '苔藓'),
    el('span', {}, el('i.swatch.dust'), '积灰')
  );
}

export function renderOverlay(app: App): HTMLElement | null {
  const l = app.layout;
  if (app.route === 'materials' && l) {
    const rows = buildMaterialRows(app.project, l);
    return el(
      'div.overlay-sheet.materials-sheet',
      {},
      el('div.sheet-header', {},
        el('div', {}, el('h2', {}, '用料统计与采购清单'), el('p', {}, `${app.project.name} · ${l.metrics.formLabel} · 曲面 ${l.area.toFixed(1)}㎡`)),
        el('div.actions', {}, button('导出 CSV', () => app.exportCsv(), 'primary'), button('关闭', () => app.setRoute('tiles'), 'ghost'))
      ),
      table(
        ['构件', '规格', '单位', '净量', '损耗', '含损耗量', '备注'],
        rows.map((r) => [
          el('strong', {}, r.name),
          r.spec,
          r.unit,
          r.net.toLocaleString(),
          `${(r.lossRate * 100).toFixed(1)}%`,
          el('b.gross', {}, r.gross.toLocaleString()),
          r.note
        ])
      )
    );
  }

  if (app.route === 'construction' && l) {
    const day = Math.round(app.currentDay);
    const phase =
      day <= 0
        ? '场地/台明'
        : day <= app.project.schedule.baseDays
          ? '望板、椽子与苫背'
          : day <= app.project.schedule.baseDays + l.tileDays
            ? '从檐口向上铺底瓦、盖瓦与勾滴'
            : '正脊、垂脊、戗脊和脊饰';
    const slider = el<HTMLInputElement>('input', {
      id: 'day-slider',
      type: 'range',
      min: 0,
      max: l.totalDays,
      step: 1,
      value: day,
      onInput: () => app.setConstructionDay(Number(slider.value))
    });
    return el(
      'div.timeline-card',
      {},
      el('div.timeline-head', {},
        el('div', {}, el('h3', {}, '施工推演'), el('p', { id: 'phase-label' }, phase)),
        el('div.day-readout', {}, el('strong', { id: 'day-label' }, `第 ${day} 天`), el('span', {}, `/ ${l.totalDays} 天`))
      ),
      slider,
      el('div.timeline-ticks', {}, el('span', {}, '开工'), el('span', {}, `苫背 ${app.project.schedule.baseDays}d`), el('span', {}, `铺瓦 ${l.tileDays}d`), el('span', {}, `调脊 ${app.project.schedule.ridgeDays}d`)),
      el('div.timeline-actions', {},
        button(app.playing ? '暂停' : '播放', () => app.togglePlay(), 'primary'),
        button('回到檐口', () => app.setConstructionDay(app.project.schedule.baseDays + 1)),
        button('完工', () => app.setConstructionDay(l.totalDays)),
        el('span.progress-pieces', { id: 'progress-pieces' }, `当前显示至第 ${day} 天`)
      )
    );
  }

  if (app.route === 'scan') {
    return el(
      'div.overlay-card.scan-legend-card',
      {},
      el('h3', {}, '设计屋面 × 扫描偏差'),
      el('div.deviation-bar', {}),
      el('div.deviation-labels', {}, el('span', {}, '下挠 -2δ'), el('span', {}, '0'), el('span', {}, '上翘 +2δ')),
      app.scanStats
        ? el('p', {}, `RMS ${(app.scanStats.rms * 100).toFixed(1)}cm；超阈值 ${(app.scanStats.overRate * 100).toFixed(1)}%。蓝色偏低，红色偏高。`)
        : el('p', {}, '导入或生成点云后显示热力偏差。'),
      el('div.actions', {}, button('透视', () => app.viewer?.setCameraView('perspective')), button('俯视', () => app.viewer?.setCameraView('top')))
    );
  }

  if (app.route === 'juzhe' && l) {
    return el(
      'div.overlay-card',
      {},
      el('h3', {}, `${app.project.juzhe.mode === 'qing' ? '清式举架' : '营造法式举折'} · 屋面曲线`),
      curveSvg(app),
      el('p', {}, `总举高 ${l.metrics.ridgeHeight.toFixed(2)}m，架深 ${l.metrics.totalRun.toFixed(2)}m。三维屋面、角梁和瓦垄均使用该曲线。`)
    );
  }

  if (app.route === 'wing' && l) {
    return el(
      'div.overlay-card.wing-card',
      {},
      el('h3', {}, '翼角放样俯视图'),
      wingSvg(app),
      el('p', {}, `出冲 ${app.project.wing.chong.toFixed(2)}m，起翘 ${app.project.wing.lift.toFixed(2)}m；四角各有长度、角度不同的扇形放射垄。`)
    );
  }

  if (app.route === 'tiles' && l) {
    return el(
      'div.overlay-card.tiles-card',
      {},
      el('h3', {}, '排布状态'),
      metricGrid([
        { label: '实例总数', value: (l.totalPieces + l.items.rafter.length).toLocaleString() },
        { label: '平行垄中距', value: `${(l.spacingMain * 100).toFixed(1)}cm` },
        { label: '最小扇区间距', value: l.checks[2].detail.match(/[\d.]+m/)?.[0] ?? '—' },
        { label: 'Draw calls', value: app.stats?.calls != null ? String(app.stats.calls) : '—' }
      ]),
      legend()
    );
  }

  return el(
    'div.overlay-card.archive-overview',
    {},
    el('h3', {}, `${app.project.building.name} · ${l?.metrics.formLabel ?? ''}`),
    el('p', {}, `${app.project.building.bays} 开间歇山测试参数已载入；左侧可改档案，三维视口会防抖重建。`),
    l
      ? metricGrid([
          { label: '面阔', value: `${l.metrics.width.toFixed(1)}m` },
          { label: '进深', value: `${l.metrics.depth.toFixed(1)}m` },
          { label: '瓦件实例', value: l.totalPieces.toLocaleString() }
        ])
      : null,
    legend()
  );
}

function wingSvg(app: App) {
  const w = 300;
  const h = 220;
  const cx = w / 2;
  const cy = h / 2;
  const halfW = 112;
  const halfD = 78;
  const chong = app.project.wing.chong * 26;
  const lift = app.project.wing.lift;
  const reach = app.project.wing.fanReach * 22;
  const rays: string[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cornerX = cx + sx * (halfW + chong * 0.7);
      const cornerY = cy + sz * (halfD + chong * 0.7);
      const startX = cx + sx * (halfW - Math.min(reach, 48));
      const startYFront = cy + sz * halfD;
      const startYSide = cy + sz * (halfD - Math.min(reach, 42));
      for (let i = 0; i <= 7; i++) {
        const t = i / 7;
        const ex = t < 0.5 ? startX + (cornerX - startX) * (t * 2) : cornerX;
        const ey = t < 0.5 ? startYFront + (cornerY - startYFront) * (t * 2) : cornerY + (startYSide - cornerY) * ((t - 0.5) * 2);
        const ix = cx + sx * (halfW * 0.58 + (halfW - halfW * 0.58) * t);
        const iy = cy + sz * (halfD * t);
        rays.push(`<line x1="${ix}" y1="${iy}" x2="${ex}" y2="${ey}" stroke="#b4532a" stroke-width="1.4" opacity=".82"/>`);
      }
    }
  }
  return el('div', {
    html: `<svg viewBox="0 0 ${w} ${h}" class="wing-svg">
      <rect x="${cx - halfW}" y="${cy - halfD}" width="${halfW * 2}" height="${halfD * 2}" rx="10" fill="#f7f3e9" stroke="#8d8370" stroke-width="2"/>
      <line x1="${cx - halfW * 0.74}" y1="${cy}" x2="${cx + halfW * 0.74}" y2="${cy}" stroke="#6f4b34" stroke-width="5" stroke-linecap="round"/>
      ${rays.join('')}
      <circle cx="${cx}" cy="${cy}" r="4" fill="#6f4b34"/>
      <text x="12" y="20" font-size="12" fill="#6f6658">起翘 ${lift.toFixed(2)}m</text>
      <text x="12" y="38" font-size="12" fill="#6f6658">出冲 ${app.project.wing.chong.toFixed(2)}m</text>
    </svg>`
  });
}

export const navItems: { id: RouteId; label: string; icon: string }[] = [
  { id: 'archive', label: '建筑档案', icon: '建' },
  { id: 'juzhe', label: '屋面举折', icon: '折' },
  { id: 'wing', label: '翼角起翘', icon: '角' },
  { id: 'tiles', label: '瓦垄排布', icon: '瓦' },
  { id: 'materials', label: '用料统计', icon: '料' },
  { id: 'construction', label: '施工推演', icon: '工' },
  { id: 'scan', label: '扫描偏差', icon: '云' }
];

export function exportProjectJson(app: App) {
  downloadText(`${app.project.name}.json`, JSON.stringify(app.project, null, 2), 'application/json;charset=utf-8');
}

export function exportCsv(app: App) {
  if (!app.layout) return;
  const rows = buildMaterialRows(app.project, app.layout);
  downloadText(`${app.project.name}-瓦作清单.csv`, rowsToCsv(rows, app.project.name));
}
