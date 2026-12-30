import { type FrameBox, type MangaPanel } from './table';
import { type ResolvedLayout } from './layoutTypes';
import { crossingSubjects, framesOverlap } from './geometry';

export const TEXT_REGIONS: Record<string,string> = {
  T:'upper', TL:'upper-left', TR:'upper-right', B:'lower',
  BL:'lower-left', BR:'lower-right', ML:'middle-left', MR:'middle-right',
};

export function pageFrameGuide(layout: ResolvedLayout, hasText: boolean, usedSubjects: Set<string>, omitted: Set<number>): string {
  const frames = layout.panels.flatMap((panel,index) => {
    if (omitted.has(index)) return [];
    const box = panel.slots.F ?? panel.slots.C;
    const shape = panel.shapes?.F;
    const crossing = crossingSubjects(panel).filter(key=>usedSubjects.has(`${index}:${key}`)).map(key=>`; ${key} is a continuous foreground subject region extending across the outer border, yxyx ${JSON.stringify(panel.slots[key])}; keep its subject continuous across the crossed borders`).join('');
    const contour = (shape ? `; clockwise corners xy ${JSON.stringify(shape)}` : '') + crossing;
    return [`panel ${index+1}${box ? ` (${framePosition(box,layout.canvas)}), outer frame yxyx [${box.join(', ')}]` : ' (no outer frame specified)'}${contour}`];
  });
  const layering = panelLayerGuides(layout.panels);
  return [
    ...(frames.length ? [
      omitted.size ? 'Frame guide for the listed regions:' : `Page frame guide: exactly ${layout.panels.length} distinct comic panels; preserve the specified frames without additional subdivisions.`,
      'All frame coordinates below are centered pixels.',
      `${frames.join('; ')}.`,
    ] : []),
    ...(layering.length ? [`Stacking: ${layering.join('; ')}. ${omitted.size ? 'Foreground content occludes background content only in their overlap.' : 'Front frames occlude rear frames only in their overlap; the rear scene continues behind them. Overlays and inset panels do not split the rear frame into extra panels.'}`] : []),
    ...(!omitted.size || layout.panels.length>1 ? [`Reading sequence: ${layout.panels.map((_,i)=>`panel ${i+1}`).join(' then ')}; stacking does not change this sequence.`] : []),
    ...(!omitted.size ? ['Each item belongs to its named panel; its bbox is a content region, not another comic frame. Only explicitly described border overlaps may extend outside that panel. Panel references and layout instructions are not visible lettering.'] : []),
    ...(hasText ? ['Visible lettering follows the supplied text items and their assigned regions. Preserve each item’s exact wording and described container. Text placement can overlap secondary clothing while keeping faces, key hand gestures, contact points and important props clearly visible.'] : []),
  ].join(' ');
}

/** A short spatial description helps distinguish full-page frames from inserts. */
export function framePosition([top,left,bottom,right]: FrameBox, canvas: ResolvedLayout['canvas']): string {
  const fullWidth = right-left >= canvas.width*0.85;
  const fullHeight = bottom-top >= canvas.height*0.85;
  if (fullWidth && fullHeight) return 'nearly full-page';
  const x = (left+right)/2, y = (top+bottom)/2;
  const horizontal = x < -canvas.width/6 ? 'left' : x > canvas.width/6 ? 'right' : 'center';
  const vertical = y < -canvas.height/6 ? 'upper' : y > canvas.height/6 ? 'lower' : 'middle';
  return fullHeight ? `full-height ${horizontal}` : fullWidth ? `full-width ${vertical}` : `${vertical}-${horizontal}`;
}

/** Pairwise overlap constraints; layer is plugin metadata, never an invented MOSS field. */
export function panelLayerGuides(panels: MangaPanel[], target?: MangaPanel): string[] {
  const ordered = panels.map((panel,index)=>({panel,index})).sort((a,b)=>(a.panel.layer ?? a.index)-(b.panel.layer ?? b.index) || a.index-b.index);
  const guides: string[] = [];
  for (let i=0;i<ordered.length;i++) for (let j=i+1;j<ordered.length;j++) {
    const back=ordered[i], front=ordered[j];
    if (target && target!==back.panel && target!==front.panel) continue;
    if (!framesOverlap(back.panel,front.panel)) continue;
    guides.push(`panel ${front.index+1} is in front of panel ${back.index+1}`);
  }
  return guides;
}

/** 出框像素按格数分档：格越少，邻格面积越大，可以越得更多。 */
export function bleedFor(base: number, panelCount: number): number {
  const b = Number.isFinite(base) && base > 0 ? base : 72;
  if (panelCount <= 2) return Math.round(b * 1.25);
  if (panelCount === 3) return Math.round(b);
  if (panelCount === 4) return Math.round(b * 0.8);
  return Math.round(b * 0.6);
}

/** X 槽不入表，按当前设置与格数现算，并裁到画布内。 */
export function breakoutBox(panel: MangaPanel, panelCount: number, base: number, canvas: { width: number; height: number }): FrameBox {
  const bleed = bleedFor(base, panelCount);
  const [y1, x1, y2, x2] = panel.slots.F;
  return [
    Math.max(-canvas.height / 2, y1 - bleed),
    Math.max(-canvas.width / 2, x1 - bleed),
    Math.min(canvas.height / 2, y2 + bleed),
    Math.min(canvas.width / 2, x2 + bleed),
  ];
}
