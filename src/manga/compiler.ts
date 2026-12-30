import { type FrameBox, type MangaPanel, MANGA_TABLE } from './table';
import { cleanMossFields, skipEmptyTextItems, validateMossContent } from './mossSchema';
import { type MangaSettings, type ResolvedLayout } from './layoutTypes';
import { slotType, isFullPagePanel } from './geometry';
import { orientationOf } from './canvas';
import { resolveLayout } from './resolve';
import { TEXT_REGIONS, pageFrameGuide, breakoutBox } from './frameGuides';
import { slotLine, resolveMangaGridRegion } from './grid';

function panelRefIndex(layout: ResolvedLayout, ref: unknown): MangaPanel | null {
  if (ref === undefined && layout.panels.length === 1) return layout.panels[0];
  if (typeof ref === 'number' && Number.isInteger(ref)) {
    return layout.panels[ref - 1] ?? null;
  }
  const text = typeof ref === 'string' ? ref.trim() : '';
  if (!text) return null;
  if (/^\d+$/.test(text)) return layout.panels[Number(text) - 1] ?? null;
  const lower = text.toLowerCase();
  const exact = layout.panels.find(panel => panel.position.toLowerCase() === lower);
  if (exact) return exact;
  const generic = /^panel-(\d+)$/.exec(lower);
  if (generic) return layout.panels[Number(generic[1])-1] ?? null;
  // Older visual saves replaced built-in position names with sequential panel-N IDs.
  const builtin = MANGA_TABLE.layouts[orientationOf(layout.canvas.width,layout.canvas.height)]?.[layout.id];
  if (builtin?.panels.length === layout.panels.length && layout.panels.every((panel,i)=>panel.position===`panel-${i+1}`)) {
    const index = builtin.panels.findIndex(panel=>panel.position.toLowerCase()===lower);
    return layout.panels[index] ?? null;
  }
  return null;
}

/**
 * 把 tag 里的符号框换成整数框。
 *
 * - 关闭漫画模式时原样返回；开启时要求有效的版式与 panel/slot 引用。
 * - 版式不存在、格号超界、槽位在该格不存在时抛错:宁可让这次生成失败,
 *   也不要把符号框原样送去出图——那会得到一张完全错位的图,且没有任何地方会提示。
 */
export function applyMangaFrames(
  prompt: string,
  manga: MangaSettings,
  size: { width?: number; height?: number } | null,
): string {
  if (!manga.enabled) return prompt;
  const text = prompt.trim();
  if (!text.startsWith('{')) throw new Error('漫画 Layout:已开启版式功能，提示词必须是包含 layout 的 JSON；请重新生成提示词。');

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('漫画 Layout:提示词 JSON 无法解析，请重新生成提示词。');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('漫画 Layout:需要包含 layout 的 JSON 对象。');

  const root = parsed as Record<string, unknown>;
  const layoutId = typeof root.layout === 'string' ? root.layout.trim() : '';
  if (!layoutId) throw new Error('漫画 Layout:缺少 layout 版式 ID，不能绕过启用清单直接使用自定义 bbox；请重新生成提示词。');

  const orientation = orientationOf(size?.width, size?.height);
  const layout = resolveLayout(manga, orientation, layoutId);
  if (!layout) {
    throw new Error(
      `漫画 Layout:版式 ${layoutId} 不存在或已停用(${orientation} 方向)。请在设置页「漫画 Layout」里启用它，或恢复已删除的默认版式。`,
    );
  }
  const canvas = layout.canvas;
  if (manga.singleImageMode && (layout.panels.length !== 1 || !isFullPagePanel(layout.panels[0], canvas))) {
    throw new Error('单图模式仅允许全页单格版式，请选择当前启用的单图版式。');
  }
  const omittedFrames = new Set(layout.panels.flatMap((panel,index) =>
    (isFullPagePanel(panel,canvas) ? layout.omitFullPageFrame : layout.omitSmallFrames) ? [index] : []));
  if (size?.width !== canvas.width || size?.height !== canvas.height) {
    throw new Error(`漫画 Layout:版式 ${layoutId} 需要 ${canvas.width}×${canvas.height} 画布，请将工作流和预设尺寸设为相同值。`);
  }

  if (!Array.isArray(root.items) || !root.items.length) {
    throw new Error('漫画 Layout:items 必须是非空数组。');
  }
  const cleaned = cleanMossFields(root, canvas);
  if (cleaned.length) console.warn('[柏宝绘] MOSS 字段无损清理：', cleaned.join(', '));
  const summary = (root.summary ?? {}) as Record<string, unknown>;
  summary.canvas ??= layout.panels.length === 1 ? 'single' : 'multi_panel';
  if (manga.singleImageMode && summary.canvas !== 'single') throw new Error('单图模式要求 canvas="single"。');
  const items = root.items = skipEmptyTextItems(root.items);
  const usedSubjects = new Set<string>();
  const textUsage = new Map<MangaPanel, Map<string,number>>();
  const textGroups = new Map<string,{ box:FrameBox; items:Record<string,unknown>[]; shaped:boolean }>();
  let hasText = false;
  for (const raw of items) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const item = raw as Record<string,unknown>, panel=panelRefIndex(layout,item.panel);
    const slot=typeof item.slot==='string' ? item.slot.trim().toUpperCase() : '';
    if (panel && ['TL','TR'].includes(slot) && panel.slots[slot]) {
      const counts=textUsage.get(panel) ?? new Map<string,number>();
      counts.set(slot,(counts.get(slot) ?? 0)+1); textUsage.set(panel,counts);
    }
  }
  for (const [itemIndex, rawItem] of items.entries()) {
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
      throw new Error('漫画 Layout:每个 item 必须是对象。');
    }
    const item = rawItem as Record<string, unknown>;
    const slot = typeof item.slot === 'string' ? item.slot.trim().toUpperCase() : '';
    if (slot) {
      const panel = panelRefIndex(layout, item.panel);
      if (!panel) {
        throw new Error(
          `漫画 Layout:版式 ${layout.id} 没有第 ${String(item.panel)} 格(共 ${layout.panels.length} 格；可用 ${layout.panels.map((panel,i)=>`${i+1}=${panel.position}`).join(', ')}；也可用数字格号)。`,
        );
      }
      let resolvedSlot=slot;
      if (slot==='T' && !panel.slots.T) {
        const counts=textUsage.get(panel) ?? new Map<string,number>();
        const alternatives=['TL','TR'].filter(key=>panel.slots[key]).sort((a,b)=>(counts.get(a) ?? 0)-(counts.get(b) ?? 0));
        if (alternatives.length) {
          resolvedSlot=alternatives[0]; counts.set(resolvedSlot,(counts.get(resolvedSlot) ?? 0)+1); textUsage.set(panel,counts);
        }
      }
      const gridBox = !panel.slots[resolvedSlot] && /^G/.test(resolvedSlot) ? resolveMangaGridRegion(panel,resolvedSlot) : undefined;
      const box = resolvedSlot === 'X' && panel.slots.F ? breakoutBox(panel, layout.panels.length, manga.bleed, canvas) : panel.slots[resolvedSlot] ?? gridBox;
      if (!box) {
        throw new Error(
          `漫画 Layout:版式 ${layout.id} 的 ${panel.position} 格没有 ${slot} 槽位(可用 ${slotLine(panel)})。`,
        );
      }
      validateMossContent(item, itemIndex);
      item.bbox = box;
      if (item.label==='character' && ['S','L','R'].includes(slotType(resolvedSlot))) usedSubjects.add(`${layout.panels.indexOf(panel)}:${resolvedSlot}`);
      // Keep panel membership after removing symbolic fields. Inner boxes are
      // content regions, not additional comic frames.
      const caption = typeof item.caption === 'string' ? item.caption.replace(/^\s*panel\s+\d+\s*[,;:]\s*/i,'') : '';
      item.caption = layout.panels.length===1 && omittedFrames.has(0)
        ? caption : `Content of panel ${layout.panels.indexOf(panel)+1}: ${caption}`.trim();
      const isText = item.label === 'text';
      hasText ||= isText;
      if (isText && (TEXT_REGIONS[slotType(resolvedSlot)] || gridBox || manga.singleImageMode && slotType(resolvedSlot)==='C')) {
        if (slotType(resolvedSlot) !== 'C') item.caption += ` Placement: ${TEXT_REGIONS[slotType(resolvedSlot)] ?? 'selected grid'} text region.`;
        const key=`${layout.panels.indexOf(panel)}:${resolvedSlot}`;
        const group=textGroups.get(key) ?? {box,items:[],shaped:!!panel.shapes?.[resolvedSlot]};
        group.items.push(item); textGroups.set(key,group);
      }
      const shape = panel.shapes?.[resolvedSlot];
      if (shape && resolvedSlot !== 'F') {
        const corners = shape.map(([x,y]) => `(${x},${y})`).join(', ');
        item.caption = `${typeof item.caption === 'string' ? item.caption : ''} Composition guide: this region has a slanted quadrilateral contour with clockwise corners ${corners}, in centered pixel coordinates. Preserve the illustrated contents without warping them; this is a composition guide, not lettering.`.trim();
      }
    } else {
      throw new Error('漫画 Layout:版式功能开启时每个 item 都需要 panel/slot 引用，不能使用自定义 bbox 绕过槽位。');
    }
    delete item.slot;
    delete item.panel;
  }
  // Repeated text in one rectangular region gets separate vertical boxes in
  // utterance order. No items are invented for unused regions or silent people.
  for (const {box,items:group,shaped} of textGroups.values()) {
    if (group.length<2) continue;
    if (shaped) throw new Error('漫画 Layout:同一非矩形字区有多条文字，请分别使用独立字区，或换版式／拆格。');
    const [top,left,bottom,right]=box, count=group.length;
    const gap=Math.min(8,Math.floor((bottom-top)/(count*4)));
    const height=(bottom-top-gap*(count-1))/count;
    if (height<1) throw new Error('漫画 Layout:字区容量不足，请改用独立字区、换版式或拆格。');
    group.forEach((item,index)=>{
      const start=Math.round(top+index*(height+gap)), end=Math.round(top+index*(height+gap)+height);
      item.bbox=[start,left,end,right];
      item.caption += ` Text ${index+1} of ${count} in this region, read from top to bottom.`;
    });
  }
  delete root.layout;
  // One authoritative page guide, before style prose; never repeat pairwise
  // occlusion or outer-frame coordinates in each character/text caption.
  summary.caption = `${pageFrameGuide(layout, hasText, usedSubjects, omittedFrames)} ${typeof summary.caption==='string' ? summary.caption : ''}`.trim();
  root.summary=summary;
  root.bbox_coord_space = 'abs_centralized';
  root.bbox_format = 'yxyx';
  return JSON.stringify(root);
}
