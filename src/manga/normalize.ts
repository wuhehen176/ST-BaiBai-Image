import { type FrameBox, type MangaPanel } from './table';
import { directionalLayout } from './portable';
import { type MangaSettings, type MangaCustomLayout } from './layoutTypes';
import { orientationOf, builtinIds, layoutCanvas } from './canvas';

export function mangaDefaults(): MangaSettings {
  return { enabled: false, singleImageMode: false, cooldownRounds: 3, catalogMode: 'text', order: [], disabled: [], deleted: [], selectionNotes: '', bleed: 72, spec: '', thinking: '', custom: [], textSlotsVersion:1 };
}

export function normalizeCooldownRounds(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(30, Math.floor(value))) : 3;
}

/** Split only an existing bottom text region; never recreate other deleted slots. */
export function withBottomTextSlots(panel: MangaPanel): MangaPanel {
  const bottom = panel.slots.B;
  if (!bottom || bottom[3]-bottom[1]<2) return panel;
  const [top,left,end,right] = bottom;
  const middle = Math.floor((left+right)/2), gap = Math.min(12,Math.floor((right-left)/20));
  return { ...panel, slots:{ ...panel.slots,
    BL:panel.slots.BL ?? [top,left,end,middle-gap],
    BR:panel.slots.BR ?? [top,middle+gap,end,right],
  } };
}

/** 设置页校验用:把一段 JSON 解析成自定义版式,失败时抛带定位的错误。 */
export function parseCustomLayout(text: string): MangaCustomLayout {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`JSON 解析失败:${error instanceof Error ? error.message : String(error)}`);
  }
  parsed = customSource(parsed);
  const entry = normalizeCustom(parsed);
  if (!entry) {
    throw new Error('需要形如 {"id":"my_layout","label":"…","portrait":[{"position":"…","slots":{"F":[y1,x1,y2,x2]}}]}');
  }
  if (!entry.portrait?.length && !entry.landscape?.length) {
    throw new Error('portrait 与 landscape 至少要有一个方向的面板');
  }
  const source = parsed as Record<string, unknown>;
  for (const key of ['omitFullPageFrame','omitSmallFrames','useBboxCorners']) if(source[key]!==undefined && typeof source[key]!=='boolean') throw new Error(`${key} 需要布尔值。`);
  if (source.canvas !== undefined && !normalizeCanvas(source.canvas)) throw new Error('画布宽高必须是 64～8192 的偶数。');
  for (const orientation of ['portrait', 'landscape'] as const) {
    if (source[orientation] === undefined) continue;
    const panels = source[orientation];
    const canvas = layoutCanvas(entry, orientation);
    if (entry.canvas && canvas.width !== canvas.height && orientationOf(canvas.width, canvas.height) !== orientation) throw new Error('面板方向与自定义画布宽高不符。');
    const positions = new Set<string>();
    if (!Array.isArray(panels) || !panels.length) throw new Error(`${orientation}:需要非空面板数组。`);
    for (const rawPanel of panels) {
      const panel = rawPanel as MangaPanel | null;
      const position = typeof panel?.position === 'string' ? panel.position.trim().toLowerCase() : '';
      if (!position || positions.has(position)) throw new Error(`${orientation}:面板位置不能为空或重复。`);
      positions.add(position);
      if (panel?.layer !== undefined && !Number.isSafeInteger(panel.layer)) throw new Error(`${orientation}/${position}:层级必须为安全整数。`);
      if (!panel?.slots || typeof panel.slots !== 'object' || !Object.keys(panel.slots).length) {
        throw new Error(`${orientation}/${position}:需要槽位坐标。`);
      }
      if (panel?.locked!==undefined && typeof panel.locked!=='boolean') throw new Error(`${orientation}/${position}:锁定状态需要布尔值。`);
      if (panel?.slotContents!==undefined) {
        if (!panel.slotContents || typeof panel.slotContents!=='object' || Array.isArray(panel.slotContents)) throw new Error(`${orientation}/${position}:手填内容格式错误。`);
        for (const [slot,entries] of Object.entries(panel.slotContents)) {
          if (!panel.slots[slot] || !Array.isArray(entries) || entries.some(item=>!item || !['object','character','text'].includes(item.label) || typeof item.caption!=='string' || (item.text!==undefined && typeof item.text!=='string') || (item.textType!==undefined && !['dialogue','narration','sfx'].includes(item.textType)))) throw new Error(`${orientation}/${position}/${slot}:手填内容或文字类型无效。`);
        }
      }
      for (const [slot, rawBox] of Object.entries(panel.slots)) {
        const box = normalizeBox(rawBox);
        if (!slot.trim() || !box || box[0] < -canvas.height / 2 || box[2] > canvas.height / 2 ||
            box[1] < -canvas.width / 2 || box[3] > canvas.width / 2) {
          throw new Error(`${orientation}/${position}/${slot}:坐标无效或超出画布。`);
        }
      }
      for (const [slot, shape] of Object.entries(panel.shapes ?? {})) {
        if (!panel.slots[slot] || !validQuad(shape) || shape.some(([x,y]) => Math.abs(x) > canvas.width/2 || Math.abs(y) > canvas.height/2)) {
          throw new Error(`${orientation}/${position}/${slot}:四边形角点无效、交叉或超出画布。`);
        }
      }
    }
  }
  return entry;
}

function normalizeBox(raw: unknown): FrameBox | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const nums = raw.map(value => (typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : NaN));
  if (nums.some(value => !Number.isSafeInteger(value))) return null;
  const [y1, x1, y2, x2] = nums as [number, number, number, number];
  if (y1 >= y2 || x1 >= x2) return null;
  return [y1, x1, y2, x2];
}

function normalizePanels(raw: unknown): MangaPanel[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: MangaPanel[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const panel = item as Partial<MangaPanel>;
    const position = typeof panel.position === 'string' ? panel.position.trim() : '';
    const slotsRaw = panel.slots && typeof panel.slots === 'object' ? (panel.slots as Record<string, unknown>) : null;
    if (!position || !slotsRaw) continue;
    const slots: Record<string, FrameBox> = {};
    for (const [key, value] of Object.entries(slotsRaw)) {
      const box = normalizeBox(value);
      if (box) slots[key.trim().toUpperCase()] = box;
    }
    const shapes: Record<string, number[][]> = {};
    if (panel.shapes && typeof panel.shapes === 'object') {
      for (const [key, value] of Object.entries(panel.shapes)) {
        const slot = key.trim().toUpperCase();
        if (slots[slot] && validQuad(value)) shapes[slot] = value.map(p => p.map(Math.round));
      }
    }
    const slotNotes: Record<string,string> = {};
    if (panel.slotNotes && typeof panel.slotNotes === 'object' && !Array.isArray(panel.slotNotes)) {
      for (const [key,value] of Object.entries(panel.slotNotes)) {
        const slot = key.trim().toUpperCase();
        if (slots[slot] && typeof value === 'string' && value.trim()) slotNotes[slot] = value.trim();
      }
    }
    const slotContents:NonNullable<MangaPanel['slotContents']> = {};
    for(const [key,entries] of Object.entries(panel.slotContents ?? {})) {
      if(!slots[key] || !Array.isArray(entries)) continue;
      if(entries.some(item=>!item || !['object','character','text'].includes(item.label) || typeof item.caption!=='string' || (item.text!==undefined && typeof item.text!=='string'))) continue;
      slotContents[key]=JSON.parse(JSON.stringify(entries));
    }
    if (Object.keys(slots).length) out.push({ position, slots, ...(Object.keys(slotContents).length ? {slotContents} : {}), ...(panel.locked===true ? {locked:true} : {}), ...(Number.isSafeInteger(panel.layer) ? { layer:panel.layer } : {}), ...(Object.keys(shapes).length ? { shapes } : {}), ...(Object.keys(slotNotes).length ? { slotNotes } : {}) });
  }
  return out.length ? out : undefined;
}

/** Flat ComfyUI exports use the same centered yxyx geometry; adapt only the envelope. */
function customSource(raw: unknown): unknown {
  if (!raw || typeof raw!=='object' || Array.isArray(raw)) return raw;
  const entry=directionalLayout(raw as Record<string,unknown>);
  // Historical flat exports treated description as usage; keep that fallback
  // only when no distinct usage field was supplied.
  if(entry.usage===undefined && typeof entry.description==='string') entry.usage=entry.description;
  return entry;
}

function normalizeCustom(raw: unknown): MangaCustomLayout | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  let source: unknown;
  try { source=customSource(raw); } catch { return null; }
  const entry = source as Partial<MangaCustomLayout>;
  const id = typeof entry.id === 'string' ? entry.id.trim() : '';
  if (!id) return null;
  const portrait = normalizePanels(entry.portrait);
  const landscape = normalizePanels(entry.landscape);
  const label = typeof entry.label === 'string' ? entry.label.trim() : undefined;
  const usage = typeof entry.usage === 'string' ? entry.usage.trim() : undefined;
  const readingOrder = typeof entry.readingOrder === 'string' ? entry.readingOrder.trim() : undefined;
  // 只改用途或名称、不动坐标的覆盖条目也合法：panels 会回落到内置表
  if (!portrait && !landscape && !label && !usage && !readingOrder && entry.omitFullPageFrame===undefined && entry.omitSmallFrames===undefined) return null;
  for (const key of ['omitFullPageFrame','omitSmallFrames'] as const) if (entry[key]!==undefined && typeof entry[key]!=='boolean') return null;
  const canvas = normalizeCanvas(entry.canvas);
  return { id, label, usage, readingOrder, portrait, landscape, ...(canvas ? { canvas } : {}),
    ...(typeof entry.description==='string' ? {description:entry.description} : {}),
    ...(typeof entry.promptCaption==='string' ? {promptCaption:entry.promptCaption} : {}),
    ...(entry.promptMode==='llm' || entry.promptMode==='manual' ? {promptMode:entry.promptMode} : {}),
    ...(typeof entry.useBboxCorners==='boolean' ? {useBboxCorners:entry.useBboxCorners} : {}),
    ...(typeof entry.omitFullPageFrame==='boolean' ? {omitFullPageFrame:entry.omitFullPageFrame} : {}),
    ...(typeof entry.omitSmallFrames==='boolean' ? {omitSmallFrames:entry.omitSmallFrames} : {}),
  };
}

export function normalizeCanvas(raw: unknown): { width: number; height: number } | null {
  if (!raw || typeof raw !== 'object') return null;
  const { width, height } = raw as { width: number; height: number };
  return [width, height].every(v => Number.isInteger(v) && v >= 64 && v <= 8192 && v % 2 === 0) ? { width, height } : null;
}

/** 顶点按轮廓顺序排列，拒绝交叉、翻转与退化的四边形。 */
export function validQuad(raw: unknown): raw is number[][] {
  if (!Array.isArray(raw) || raw.length !== 4 || raw.some(p => !Array.isArray(p) || p.length !== 2 || p.some(v => typeof v !== 'number' || !Number.isFinite(v)))) return false;
  return raw.every((p,i) => {
    const q = raw[(i+1)%4], r = raw[(i+2)%4];
    return (q[0]-p[0])*(r[1]-q[1]) - (q[1]-p[1])*(r[0]-q[0]) > .01;
  });
}

/** 从 extension_settings 里读回的 manga 段做一次结构兜底。 */
export function normalizeManga(raw: unknown): MangaSettings {
  const fallback = mangaDefaults();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fallback;
  const stored = raw as Partial<MangaSettings>;
  const disabled = Array.isArray(stored.disabled)
    ? stored.disabled.filter((value): value is string => typeof value === 'string' && !!value.trim())
    : [];
  const custom: MangaCustomLayout[] = [];
  if (Array.isArray(stored.custom)) {
    for (const item of stored.custom) {
      const entry = normalizeCustom(item);
      if (entry) {
        if (!stored.textSlotsVersion) {
          for (const direction of ['portrait','landscape'] as const) {
            if (entry[direction]) entry[direction]=entry[direction]!.map(withBottomTextSlots);
          }
        }
        custom.push(entry);
      }
    }
  }
  return {
    enabled: stored.enabled === true,
    singleImageMode: stored.singleImageMode === true,
    cooldownRounds: normalizeCooldownRounds(stored.cooldownRounds),
    catalogMode: stored.catalogMode === 'image' ? 'image' : 'text',
    order: Array.isArray(stored.order) ? [...new Set(stored.order.filter((id): id is string => typeof id==='string' && !!id.trim()).map(id=>id.trim()))] : [],
    disabled,
    deleted: Array.isArray(stored.deleted) ? [...new Set(stored.deleted.filter((v): v is string => typeof v === 'string').map(v => v.trim()).filter(id => builtinIds('portrait').includes(id) || builtinIds('landscape').includes(id)))] : [],
    selectionNotes: typeof stored.selectionNotes === 'string' ? stored.selectionNotes : '',
    bleed: typeof stored.bleed === 'number' && Number.isFinite(stored.bleed) && stored.bleed > 0 ? Math.round(stored.bleed) : 72,
    spec: typeof stored.spec === 'string' ? stored.spec : '',
    thinking: typeof stored.thinking === 'string' ? stored.thinking : '',
    custom,
    textSlotsVersion:1,
  };
}
