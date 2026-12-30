import { type FrameBox, type MangaPanel } from './table';

/** Numbered instances retain the base role, but never alias another slot's coordinates. */
export function slotType(key: string): string { return key.replace(/_[1-9]\d*$/, ''); }

/** Use the actual frame outline, including slanted edges, for subject breakout. */
export function crossingSubjects(panel: MangaPanel): string[] {
  const outline=regionOutline(panel,'F');
  if (!outline) return [];
  return Object.keys(panel.slots).filter(key=>{
    if (!['S','L','R'].includes(slotType(key))) return false;
    const points=regionOutline(panel,key)!;
    return points.some(([x,y])=>outline.some(([ax,ay],i)=>{
      const [bx,by]=outline[(i+1)%outline.length];
      return (bx-ax)*(y-ay)-(by-ay)*(x-ax)<-.01;
    }));
  });
}

/** The actual F polygon must match all canvas corners; a slanted bounding box is insufficient. */
export function isFullPagePanel(panel: MangaPanel, canvas: {width:number; height:number}): boolean {
  const outline = panel.slots.F && regionOutline(panel,'F');
  if (!outline || outline.length!==4) return false;
  const x=canvas.width/2, y=canvas.height/2;
  return [[-x,-y],[x,-y],[x,y],[-x,y]].every(([cx,cy]) =>
    outline.some(([px,py]) => Math.abs(px-cx)<=1 && Math.abs(py-cy)<=1));
}

/** Positive-area intersection of convex frame outlines (separating axes). */
export function framesOverlap(first: MangaPanel, second: MangaPanel): boolean {
  const polygons: number[][][] = [];
  for (const panel of [first, second]) {
    const frame = regionOutline(panel,'F');
    if (!frame) return false;
    polygons.push(frame);
  }
  for (const points of polygons) for (let i=0;i<points.length;i++) {
    const [x,y]=points[i], [nextX,nextY]=points[(i+1)%points.length];
    const axisX=y-nextY, axisY=nextX-x;
    const [a,b]=polygons.map(polygon=>polygon.map(([px,py])=>px*axisX+py*axisY));
    if (Math.min(Math.max(...a),Math.max(...b))<=Math.max(Math.min(...a),Math.min(...b))) return false;
  }
  return true;
}

export function regionOutline(panel: MangaPanel, slot: string): number[][] | undefined {
  const box = panel.slots[slot];
  if (!box) return;
  const [top,left,bottom,right] = box;
  return panel.shapes?.[slot] ?? [[left,top],[right,top],[right,bottom],[left,bottom]];
}

export function outlineArea(points: number[][]): number {
  return Math.abs(points.reduce((sum,[x,y],i) => {
    const [nextX,nextY] = points[(i+1)%points.length];
    return sum + x*nextY-nextX*y;
  },0))/2;
}

export function outlineBox(points: number[][]): FrameBox {
  return [Math.min(...points.map(p=>p[1])),Math.min(...points.map(p=>p[0])),
    Math.max(...points.map(p=>p[1])),Math.max(...points.map(p=>p[0]))];
}

export const rounded = (value: number): number => Math.round(value*10)/10;
export function relativeBox(box: FrameBox, base: FrameBox): number[] {
  const [top,left,bottom,right]=box, [baseTop,baseLeft,baseBottom,baseRight]=base;
  return [(left-baseLeft)/(baseRight-baseLeft), (top-baseTop)/(baseBottom-baseTop),
    (right-left)/(baseRight-baseLeft), (bottom-top)/(baseBottom-baseTop)].map(value=>rounded(value*100));
}

export function frameContains(outer: number[][], inner: number[][]): boolean {
  return inner.every(([x,y])=> {
    const crosses=outer.map(([ax,ay],i)=> {
      const [bx,by]=outer[(i+1)%outer.length];
      return (bx-ax)*(y-ay)-(by-ay)*(x-ax);
    });
    return crosses.every(value=>value>=-0.01) || crosses.every(value=>value<=0.01);
  });
}
