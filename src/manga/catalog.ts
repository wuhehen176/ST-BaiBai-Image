import { type FrameBox, type MangaOrientation, type MangaPanel } from './table';
import { catalogHeader, catalogSlots } from './slotDictionary';
import { type ResolvedLayout } from './layoutTypes';
import { slotType, crossingSubjects, regionOutline, outlineArea, outlineBox, rounded, relativeBox, frameContains } from './geometry';
import { framePosition, panelLayerGuides } from './frameGuides';
import { slotLine } from './grid';

const GRID_GUIDE='【可选网格区域】每个 F 外框提供九宫格，按画面方向从左到右、从上到下编号：上排 G1 G2 G3，中排 G4 G5 G6，下排 G7 G8 G9；范围相对 F 而非 S，仅本格清单列出的键可用。G 与普通区域一样支持 character、object、text，可承载独立人物、局部、物件或文字；tags、text、palette 等按通用项目规则填写，不限定为局部 object，也不预设使用数量。同格人物各有独立主项，主体区按实际位置、重叠与容量选择，不因使用 G 而复制同一人。可用加号合并清单中相邻且填满矩形的 G 键，如 G1+G2、G1+G2+G4+G5、G2+G5+G8；斜对角、缺角及包含不可用键的组合无效。斜框边缘自动内缩，无法容纳的格子不列出。图册省略九宫格，G 键以逐格清单为准，图例与编号不入画。G 是本 panel 内的区域，不是新分格或读序；按实际取景和字区容量使用，未使用的区域不输出 items。';

/** Explicit saved position names take precedence over numeric output panel references. */
export function mangaPanelReadingOrder(layout: Pick<ResolvedLayout,'panels'|'readingOrder'>): number[] {
  const fallback=layout.panels.map((_,index)=>index);
  const order=(layout.readingOrder ?? '').split(/\s*(?:→|->|⇒|➜|、|，|,)\s*/).map(name=>{
    const index=layout.panels.findIndex(panel=>panel.position===name.trim());
    if (index>=0) return index;
    const match=name.trim().match(/^(?:panel[-\s]*)?(\d+)$/i);
    return match ? Number(match[1])-1 : -1;
  });
  return order.length===fallback.length && new Set(order).size===order.length && order.every(index=>index>=0 && index<fallback.length) ? order : fallback;
}

/** Only exceptional regions need geometry in the LLM catalog; all legal keys are listed separately. */
function compactRegions(panel: MangaPanel, base: FrameBox): string[] {
  const anchors:Record<string,[number,number]>={T:[0.5,0],B:[0.5,1],TL:[0,0],TR:[1,0],BL:[0,1],BR:[1,1],ML:[0,0.5],MR:[1,0.5],L:[0,0.5],R:[1,0.5],O:[0.5,0.5]};
  const groups = new Map<string, {keys:string[]; bounds:FrameBox; points:number[][]; shaped:boolean}>();
  for (const key of Object.keys(panel.slots).filter(key => !['F','X'].includes(slotType(key)))) {
    const points = regionOutline(panel,key)!, bounds = outlineBox(points), shaped = !!panel.shapes?.[key];
    const [x,y,w,h] = relativeBox(bounds,base), cx = (x+w/2)/100, cy = (y+h/2)/100;
    const anchor = anchors[key];
    // Display-only heuristics: these thresholds never classify panel size or change compiler geometry.
    const conventional = anchor
      ? Math.abs(cx-anchor[0]) <= (anchor[0]===0.5 ? 0.16 : 0.34) && Math.abs(cy-anchor[1]) <= (anchor[1]===0.5 ? 0.16 : 0.34)
      : key==='C' ? w>=85 && h>=85 && Math.abs(cx-0.5)<=0.1 && Math.abs(cy-0.5)<=0.1
      : key==='S' && w>=60 && h>=50 && Math.abs(cx-0.5)<=0.15 && Math.abs(cy-0.5)<=0.2;
    const standard = !shaped && !!panel.slots.F && frameContains(regionOutline(panel,'F')!,points) && conventional;
    if (standard) continue;
    const identity = JSON.stringify([bounds, shaped ? points : null]);
    const group = groups.get(identity);
    if (group) group.keys.push(key);
    else groups.set(identity,{keys:[key],bounds,points,shaped});
  }
  return [...groups.values()].map(({keys,bounds,points,shaped}) =>
    `${keys.join('/')}[${relativeBox(bounds,base)}]${shaped ? `斜框面积${rounded(outlineArea(points)/((bounds[3]-bounds[1])*(bounds[2]-bounds[0]))*100)}%` : ''}`);
}

/** Compact planning geometry only; never changes panel order, saved regions or compiled boxes. */
export function buildMangaCatalog(layouts: Record<MangaOrientation, ResolvedLayout[]>, notes='', visual=false): string {
  const lines = catalogHeader(visual);
  const slots = catalogSlots([...layouts.portrait, ...layouts.landscape], slotLine);
  lines.push(...slots.legend);
  lines.push(GRID_GUIDE);
  for (const orientation of ['portrait','landscape'] as const) {
    const entries=layouts[orientation];
    if (!entries.length) continue;
    lines.push(`${orientation}(${[...new Set(entries.map(layout=>`${layout.canvas.width}×${layout.canvas.height}`))].join(' / ')}):`);
    for (const layout of entries) {
      const parts=[layout.id,`${layout.panels.length} 格`,`画布 ${layout.canvas.width}×${layout.canvas.height}`];
      if (layout.usage) parts.push(layout.usage);
      const readingOrder = layout.readingOrder?.replace(/panel-\d+\b/g, name => {
        const index = layout.panels.findIndex(panel => panel.position === name);
        return index < 0 ? name : String(index+1);
      });
      lines.push(`- ${parts.join('｜')}${visual ? `｜panel读序 ${mangaPanelReadingOrder(layout).map(index=>index+1).join(' → ')}` : readingOrder ? `｜读序 ${readingOrder}` : ''}`);
      if (!visual) lines.push(`  格位概览：${layout.panels.map((panel,index)=>`${index+1}=${panel.slots.F ? framePosition(outlineBox(regionOutline(panel,'F')!),layout.canvas).replace('nearly full-page','近乎整页').replace('full-height','通高').replace('full-width','通栏').replace('upper','上方').replace('lower','下方').replace('middle','中部').replace('center','居中').replace('left','左侧').replace('right','右侧') : '边界未知'}`).join('，')}`);
      if (layout.panels.some(panel=>panel.layer!==undefined) && panelLayerGuides(layout.panels).length) {
        const order=layout.panels.map((panel,index)=>({panel,index})).sort((a,b)=>(a.panel.layer ?? a.index)-(b.panel.layer ?? b.index) || a.index-b.index);
        lines.push(`  Panel stacking, back to front: ${order.map(({index})=>`panel ${index+1}`).join(' → ')}; apply occlusion only where frames overlap, preserving reading order.`);
      }
      const {width,height}=layout.canvas, page=[-height/2,-width/2,height/2,width/2];
      const outlines=layout.panels.map(panel=>regionOutline(panel,'F'));
      const areas=outlines.map(points=>points ? outlineArea(points) : 0);
      layout.panels.forEach((panel,index)=> {
        const outline=outlines[index], box=outline ? outlineBox(outline) : page;
        const [top,left,bottom,right]=box;
        const geometry=outline
          ? `F 位置[${relativeBox(box,page)}]% 宽高比${Math.round((right-left)/(bottom-top)*100)/100} 面积${rounded(areas[index]/(width*height)*100)}%${visual ? '' : ` 排名${areas.filter(area=>area>areas[index]).length+1}/${layout.panels.length}`}${!visual && panel.shapes?.F ? `；斜四边形轮廓[${outline.map(([x,y])=>`${rounded((x-left)/(right-left)*100)},${rounded((y-top)/(bottom-top)*100)}`).join(';')}]%相对F外接框` : ''}`
          : 'F未配置，整格边界未知；以下内框相对整页';
        const regions=compactRegions(panel,box);
        const crossing=crossingSubjects(panel);
        const notes=Object.entries(panel.slotNotes ?? {}).filter(([key])=>slotType(key)!=='X');
        lines.push(`  ${index+1}${/^panel-\d+$/.test(panel.position) ? '' : `(${panel.position})`}:${geometry}；槽位 ${slots.line(panel)}${!visual && regions.length ? `；特殊区域 ${regions.join(' ')}` : ''}${crossing.length ? `；跨格主体 ${crossing.join(' ')}` : ''}${notes.length ? `；框用途 ${JSON.stringify(Object.fromEntries(notes))}` : ''}`);
      });
      for (const guide of panelLayerGuides(layout.panels)) lines.push(`  重叠层级：${guide}（仅在轮廓重叠处遮挡，不改变读序）。`);
      outlines.forEach((outer,i)=>outlines.forEach((inner,j)=> {
        if (outer && inner && areas[i]>areas[j] && frameContains(outer,inner)) {
          lines.push(`  几何包含：panel ${j+1} 位于 panel ${i+1} 轮廓内；是否同刻嵌入仍按用途与原文判断。`);
        }
      }));
    }
  }
  if (notes.trim()) lines.push(notes.trim());
  return lines.join('\n');
}
