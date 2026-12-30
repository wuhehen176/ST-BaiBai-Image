import { type FrameBox, type MangaPanel } from './table';
import { slotType, regionOutline, outlineArea, frameContains } from './geometry';

export function slotLine(panel: MangaPanel): string {
  return [...Object.keys(panel.slots).filter(slot => slotType(slot) !== 'X'),...Object.keys(mangaGridRegions(panel))].join(' ');
}

/** Virtual local-positioning boxes. Shared by compilation and catalog; never persisted. */
export function mangaGridRegions(panel: MangaPanel): Record<string,FrameBox> {
  const regions:Record<string,FrameBox>={};
  const frame=panel.slots.F;
  if (!frame || frame.length!==4 || !frame.every(Number.isFinite) || frame[0]>=frame[2] || frame[1]>=frame[3]) return regions;
  for (let i=0;i<9;i++) {
    const key=`G${i+1}`;
    if (panel.slots[key]) continue; // Existing custom slots keep their own meaning and geometry.
    const box=fitGridBox(panel,gridBounds(frame,Math.floor(i/3),i%3,Math.floor(i/3)+1,i%3+1));
    if (box) regions[key]=box;
  }
  return regions;
}

function gridBounds(frame:FrameBox, row:number, col:number, endRow:number, endCol:number): FrameBox {
  const [top,left,bottom,right]=frame;
  return [Math.round(top+(bottom-top)*row/3),Math.round(left+(right-left)*col/3),
    Math.round(top+(bottom-top)*endRow/3),Math.round(left+(right-left)*endCol/3)];
}

function fitGridBox(panel:MangaPanel, candidate:FrameBox): FrameBox | undefined {
  const outline=regionOutline(panel,'F');
  if (!outline || outlineArea(outline)<=0) return;
  const corners=([t,l,b,r]:FrameBox)=>[[l,t],[r,t],[r,b],[l,b]];
  if (candidate[0]>=candidate[2] || candidate[1]>=candidate[3]) return;
  if (frameContains(outline,corners(candidate))) return candidate;
  const [t,l,b,r]=candidate, cy=(t+b)/2, cx=(l+r)/2;
  if (!frameContains(outline,[[cx,cy]])) return;
  let lo=0, hi=1;
  for (let i=0;i<30;i++) {
    const scale=(lo+hi)/2;
    const box=[cy-(b-t)*scale/2,cx-(r-l)*scale/2,cy+(b-t)*scale/2,cx+(r-l)*scale/2];
    if (frameContains(outline,corners(box))) lo=scale; else hi=scale;
  }
  const box=[Math.ceil(cy-(b-t)*lo/2),Math.ceil(cx-(r-l)*lo/2),Math.floor(cy+(b-t)*lo/2),Math.floor(cx+(r-l)*lo/2)];
  if (box[0]<box[2] && box[1]<box[3] && frameContains(outline,corners(box))) return box;
}

/** A plus-list must completely fill one rectangle of available grid cells. */
export function resolveMangaGridRegion(panel:MangaPanel, slot:string): FrameBox | undefined {
  const regions=mangaGridRegions(panel);
  if (regions[slot]) return regions[slot];
  const parts=slot.split('+');
  if (parts.length<2 || parts.length>9 || new Set(parts).size!==parts.length || parts.some(key=>!/^G[1-9]$/.test(key) || !regions[key])) return;
  const cells=parts.map(key=>Number(key.slice(1))-1);
  const rows=cells.map(i=>Math.floor(i/3)), cols=cells.map(i=>i%3);
  const top=Math.min(...rows), bottom=Math.max(...rows), left=Math.min(...cols), right=Math.max(...cols);
  if ((bottom-top+1)*(right-left+1)!==cells.length) return;
  return fitGridBox(panel,gridBounds(panel.slots.F,top,left,bottom+1,right+1));
}
