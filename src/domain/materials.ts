import type { MaterialRow, Project } from './types';
import type { TileLayout } from '../roof/layout';

function withLoss(net: number, lossRate: number) {
  return Math.ceil(net * (1 + lossRate));
}

export function buildMaterialRows(p: Project, layout: TileLayout): MaterialRow[] {
  const loss = p.tile.lossRate;
  const pan = layout.items.pan.length;
  const cover = layout.items.cover.length;
  const cap = layout.items.cap.length;
  const drip = layout.items.drip.length;
  const ridgeTileNet = Math.ceil(layout.ridgeLength / 0.28);
  const rafterSegments = layout.items.rafter.length;
  const roofArea = layout.area;

  const rows: MaterialRow[] = [
    {
      name: '底瓦（板瓦）',
      spec: `${p.tile.bottomLength.toFixed(2)}×${p.tile.bottomWidth.toFixed(2)}m`,
      unit: '片',
      net: pan,
      lossRate: loss,
      gross: withLoss(pan, loss + 0.02),
      note: '含翼角扇形区切割瓦件'
    },
    {
      name: '盖瓦（筒/合瓦垄）',
      spec: `长${p.tile.coverLength.toFixed(2)}m 径${(p.tile.coverDiameter * 100).toFixed(0)}cm`,
      unit: '片',
      net: cover,
      lossRate: loss,
      gross: withLoss(cover, loss + 0.02),
      note: '顺垄搭接，外露节长 ' + p.tile.exposedLength.toFixed(2) + 'm'
    },
    {
      name: '勾头（瓦当）',
      spec: `直径${(p.tile.capDiameter * 100).toFixed(0)}cm`,
      unit: '件',
      net: cap,
      lossRate: loss,
      gross: withLoss(cap, loss + 0.03),
      note: '每盖瓦垄檐口一件'
    },
    {
      name: '滴水',
      spec: `宽${(p.tile.dripWidth * 100).toFixed(0)}cm`,
      unit: '件',
      net: drip,
      lossRate: loss,
      gross: withLoss(drip, loss + 0.03),
      note: '每底瓦垄檐口一件'
    },
    {
      name: '脊瓦/扣脊筒瓦',
      spec: '0.28m/节',
      unit: '节',
      net: ridgeTileNet,
      lossRate: 0.08,
      gross: withLoss(ridgeTileNet, 0.08),
      note: '正脊、垂脊、戗脊/角梁合计长度 ' + layout.ridgeLength.toFixed(1) + 'm'
    },
    {
      name: '檐椽/翼角椽',
      spec: 'Φ0.09～0.12m',
      unit: '段',
      net: rafterSegments,
      lossRate: 0.05,
      gross: withLoss(rafterSegments, 0.05),
      note: '按曲面步架分段实例统计，实际可按材长接长'
    },
    {
      name: '苫背灰泥',
      spec: '平均厚 30mm',
      unit: 'm³',
      net: Number((roofArea * 0.03).toFixed(2)),
      lossRate: 0.08,
      gross: Number((roofArea * 0.03 * 1.08).toFixed(2)),
      note: `屋面曲面面积 ${roofArea.toFixed(1)}㎡`
    },
    {
      name: '青灰/防水保护层',
      spec: '约 18kg/㎡',
      unit: 'kg',
      net: Math.round(roofArea * 18),
      lossRate: 0.05,
      gross: Math.round(roofArea * 18 * 1.05),
      note: '用于瓦面勾缝和保护性青灰浆'
    }
  ];
  return rows;
}

export function rowsToCsv(rows: MaterialRow[], projectName: string) {
  const header = ['工程', '名称', '规格', '单位', '净量', '损耗率', '含损耗量', '备注'];
  const escape = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [header.join(',')];
  rows.forEach((r) => {
    lines.push(
      [
        projectName,
        r.name,
        r.spec,
        r.unit,
        r.net,
        `${(r.lossRate * 100).toFixed(1)}%`,
        r.gross,
        r.note
      ]
        .map(escape)
        .join(',')
    );
  });
  return '﻿' + lines.join('\n');
}
