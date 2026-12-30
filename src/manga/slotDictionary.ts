import type { MangaPanel } from './table';
import type { ResolvedLayout } from './layouts';

/** The visual sender replaces line zero. Keep all definitions below it. */
export function catalogHeader(visual: boolean): string[] {
  const lines=visual ? [
    '【本轮候选版式空间目录】每张图4套，按ID对应；panel 1等于item.panel=1，槽位标签按本格合法键引用。F位置[左,上,宽,高]%相对整页；宽高比按实际尺寸、面积按轮廓计算且未扣遮挡，均不保证文字容量。',
    '图片只表示已保存的框位和叠放，不是角色、动作或文字内容。各槽位是可选区域，不要求填满；形状不授权新增slot或改动边界。文字清单负责精确代号与用途，实际坐标由插件编译。',
  ] : [
    '【本轮候选版式空间目录】本轮目录优先于历史清单；位置代号只是标识，不表示读序或大小。',
    'F位置[左,上,宽,高]%相对整页，原点为左上；宽高比按实际尺寸计算，面积按实际轮廓计算且未扣遮挡，面积排名不等于叙事主次，也不设大小格阈值。',
    '槽位只列本格合法键；常规范围省略，不代表无限空间。特殊区域[左,上,宽,高]%相对F外接框：保留编号、偏置或狭窄主体、非标准位置、斜框与出框范围；无F时相对整页。斜框另列实际面积/外接框面积。斜杠连接仅表示范围相同，输出仍选单个合法键。百分比不是输出坐标或文字容量保证。',
  ];
  return lines;
}

const guide = '槽位 @S编号 引用下方整组合法键，输出 slot 时填组内实际键，禁止写 @S编号。';
const start = '【槽位字典 v8.2】';
const end = '【原图册】';

/** Intern only exact ordered slot strings. Do not rewrite notes, geometry or layout IDs. */
export function catalogSlots(layouts: ResolvedLayout[], render: (panel: MangaPanel) => string) {
  const values = new Map<MangaPanel, string>();
  const counts = new Map<string, number>();
  for (const layout of layouts) {
    for (const panel of layout.panels) {
      const value = render(panel);
      values.set(panel, value);
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
  }
  const aliases = new Map<string, string>();
  const definitions: string[] = [];
  let savings = 0;
  for (const [value, count] of counts) {
    const alias = '@S' + (aliases.size + 1);
    const definition = alias + '=' + value;
    const gain = count * (value.length - alias.length) - definition.length - 1;
    if (count < 2 || gain <= 0) continue;
    aliases.set(value, alias);
    definitions.push(definition);
    savings += gain;
  }
  // A tiny catalog may cost more to explain than to send verbatim.
  const use = savings > guide.length + start.length + end.length + 3;
  return {
    legend: use ? [guide, start, ...definitions, end] : [],
    line(panel: MangaPanel) {
      const value = values.get(panel)!;
      return use ? aliases.get(value) ?? value : value;
    },
  };
}
