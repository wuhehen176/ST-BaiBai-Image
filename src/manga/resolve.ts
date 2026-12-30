import { type MangaOrientation, type MangaPanel, MANGA_TABLE } from './table';
import { type MangaSettings, type MangaCustomLayout, type ResolvedLayout } from './layoutTypes';
import { isFullPagePanel } from './geometry';
import { withBottomTextSlots, parseCustomLayout, normalizeCanvas } from './normalize';
import { layoutCanvas } from './canvas';

export function resizeMangaPanels(panels: MangaPanel[], source: { width: number; height: number }, target: { width: number; height: number }): MangaPanel[] {
  const sx = target.width / source.width, sy = target.height / source.height;
  return panels.map(panel => ({ ...panel,
    slots: Object.fromEntries(Object.entries(panel.slots).map(([key, box]) => [key, box.map((value,index) => Math.round(value * (index % 2 ? sx : sy)))])),
    ...(panel.shapes ? { shapes: Object.fromEntries(Object.entries(panel.shapes).map(([key, points]) => [key, points.map(([x,y]) => [Math.round(x*sx), Math.round(y*sy)])])) } : {}),
  }));
}

/** Resize the current list atomically; deleted entries and enable flags stay untouched. */
export function resizeMangaCanvases(manga: MangaSettings, width: number, height: number): MangaCustomLayout[] {
  const canvas = normalizeCanvas({ width, height });
  if (!canvas) throw new Error('画布宽高须为 64～8192 的偶数。');
  const portrait = { width: Math.min(width,height), height: Math.max(width,height) };
  const updates = new Map(manga.custom.map(entry => [entry.id, entry]));
  const changed = new Set<string>();
  const probe = { ...manga, disabled: [] };
  // Resolve both directions before replacing any entries so every scale uses the original canvas.
  for (const orientation of ['portrait', 'landscape'] as const) {
    const target = orientation === 'portrait' ? portrait : { width: portrait.height, height: portrait.width };
    for (const layout of resolveLayouts(probe, orientation)) {
      const entry = updates.get(layout.id);
      changed.add(layout.id);
      updates.set(layout.id, { ...entry, id: layout.id, label: layout.label, usage: layout.usage, readingOrder: layout.readingOrder,
        canvas: orientation === 'landscape' && entry?.portrait?.length ? portrait : target,
        [orientation]: resizeMangaPanels(layout.panels, layout.canvas, target),
      });
    }
  }
  return [...updates.values()].map(entry => changed.has(entry.id) ? parseCustomLayout(JSON.stringify(entry)) : entry);
}

/**
 * 合并内置与自定义,按内置顺序优先,自定义新 id 追加在后。
 * 停用的 id 不出现——提示词清单与坐标注入用的是同一份结果,不会出现「模型能选但查不到框」。
 */
export function orderMangaLayouts<T extends {id:string}>(layouts:T[], order:string[]=[]):T[] {
  const rank=new Map(order.map((id,index)=>[id,index]));
  return [...layouts].sort((a,b)=>(rank.get(a.id) ?? Infinity)-(rank.get(b.id) ?? Infinity));
}

export function resolveLayouts(manga: MangaSettings, orientation: MangaOrientation): ResolvedLayout[] {
  const base = MANGA_TABLE.layouts[orientation] ?? {};
  const pending = new Map<string, MangaCustomLayout>();
  for (const entry of manga.custom) pending.set(entry.id, entry);

  const out: ResolvedLayout[] = [];
  for (const [id, def] of Object.entries(base)) {
    const override = pending.get(id);
    pending.delete(id);
    out.push({
      id,
      canvas: layoutCanvas(override, orientation),
      ...(typeof override?.description==='string' ? {description:override.description} : {}),
      ...(typeof override?.promptCaption==='string' ? {promptCaption:override.promptCaption} : {}),
      ...(override?.promptMode ? {promptMode:override.promptMode} : {}),
      ...(typeof override?.useBboxCorners==='boolean' ? {useBboxCorners:override.useBboxCorners} : {}),
      ...(override?.omitFullPageFrame !== undefined ? {omitFullPageFrame:override.omitFullPageFrame} : {}),
      ...(override?.omitSmallFrames !== undefined ? {omitSmallFrames:override.omitSmallFrames} : {}),
      label: override?.label?.trim() || def.label,
      usage: override?.usage?.trim() || def.usage,
      readingOrder: override?.readingOrder?.trim() || def.readingOrder,
      panels: override?.[orientation]?.length ? override[orientation]! : def.panels.map(withBottomTextSlots),
    });
  }
  for (const entry of pending.values()) {
    const panels = entry[orientation];
    if (!panels?.length) continue;
    out.push({
      id: entry.id,
      canvas: layoutCanvas(entry, orientation),
      ...(typeof entry?.description==='string' ? {description:entry.description} : {}),
      ...(typeof entry?.promptCaption==='string' ? {promptCaption:entry.promptCaption} : {}),
      ...(entry?.promptMode ? {promptMode:entry.promptMode} : {}),
      ...(typeof entry?.useBboxCorners==='boolean' ? {useBboxCorners:entry.useBboxCorners} : {}),
      ...(entry.omitFullPageFrame !== undefined ? {omitFullPageFrame:entry.omitFullPageFrame} : {}),
      ...(entry.omitSmallFrames !== undefined ? {omitSmallFrames:entry.omitSmallFrames} : {}),
      label: entry.label?.trim() || entry.id,
      usage: entry.usage?.trim(),
      readingOrder: entry.readingOrder?.trim() || '',
      panels,
    });
  }
  const disabled = new Set([...manga.disabled, ...(manga.deleted ?? [])]);
  return orderMangaLayouts(out.filter(layout => !disabled.has(layout.id)), manga.order);
}

export function resolveLayout(
  manga: MangaSettings,
  orientation: MangaOrientation,
  id: string,
): ResolvedLayout | null {
  return resolveLayouts(manga, orientation).find(layout => layout.id === id) ?? null;
}

/** Generation candidates only; keep the editor's full layout library intact. */
export function planningLayouts(manga: MangaSettings, orientation: MangaOrientation): ResolvedLayout[] {
  return resolveLayouts(manga, orientation).filter(layout => !manga.singleImageMode
    || layout.panels.length === 1 && isFullPagePanel(layout.panels[0], layout.canvas));
}
