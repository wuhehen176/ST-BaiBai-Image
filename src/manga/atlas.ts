import type { MangaOrientation, ResolvedLayout } from './layouts';
import { mangaPanelReadingOrder } from './catalog';
import { outlineBox, regionOutline, slotType } from './geometry';
import type { ChatMsg } from '@/api/client';

export const ATLAS_IMAGE_HEADER = '【会话完整版式图册】';

export function layoutAtlasMessages(images: string[], labels: string[], perMessage = 4, revision?: string, catalog?: string): ChatMsg[] {
  if (!Number.isSafeInteger(perMessage) || perMessage < 1) throw new Error('版式图片分组上限无效');
  const messages: ChatMsg[]=[];
  for (let start=0;start<images.length;start+=perMessage) {
    const group=labels.slice(start,start+perMessage);
    messages.push({role:'user',
      content:ATLAS_IMAGE_HEADER+`（第 ${start/perMessage+1}/${Math.ceil(images.length/perMessage)} 组）\n`+
        group.map((label,i)=>`本消息第 ${i+1} 张（总图 ${start+i+1}）：${label}`).join('\n')+
        '\n图册不授予本轮选择权限，实际选版必须服从本轮文字白名单。每套两视图为同一页，数字对应 item.panel，读序见标题。小格简标，未画出的槽位和 G 区域以逐格文字清单为准。图例和编号不入画。'+
        (start===0 && catalog ? '\n'+catalog : ''),
      images:images.slice(start,start+perMessage),atlasLabels:group,
      ...(revision ? {atlasRevision:revision} : {}),...(start===0 && catalog ? {atlasCatalog:catalog} : {})});
  }
  return messages;
}

/** Regroup adjacent generated atlas blocks; preserve other messages and source arrays. */
export function regroupLayoutAtlasMessages(messages: ChatMsg[], perMessage: number): ChatMsg[] {
  const result: ChatMsg[]=[];
  for (let index=0;index<messages.length;) {
    const isAtlas=(message:ChatMsg|undefined)=>message?.role==='user' && !message.purpose &&
      message.content.startsWith(ATLAS_IMAGE_HEADER) && !!message.images?.length && message.atlasLabels?.length===message.images.length;
    if (!isAtlas(messages[index])) { result.push(messages[index++]);continue; }
    const revision=messages[index].atlasRevision,catalog=messages[index].atlasCatalog;
    const images:string[]=[],labels:string[]=[];
    while (isAtlas(messages[index]) && messages[index].atlasRevision===revision) {
      const message=messages[index++];
      images.push(...message.images!);labels.push(...message.atlasLabels!);
    }
    result.push(...layoutAtlasMessages(images,labels,perMessage,revision,catalog));
  }
  return result;
}

export interface LayoutAtlas { orientation: MangaOrientation; ids: string[]; svg: string }
const navy = '#18324e', blue = '#205fba', teal = '#007c75', purple = '#8438bc', amber = '#a95008';
const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;' })[char]!);
const num = (value: number) => Math.round(value * 10) / 10;
const text = (x: number, y: number, value: string, size = 18, color = '#243449') =>
  `<text x="${num(x)}" y="${num(y)}" font-size="${size}" fill="${color}">${escape(value)}</text>`;
type Point = number[];
type Rect = { x: number; y: number; w: number; h: number };
function contains(points: Point[], x: number, y: number): boolean {
  let inside = false;
  for (let i=0,j=points.length-1; i<points.length; j=i++) {
    const [ax,ay]=points[i], [bx,by]=points[j];
    if ((ay>y)!==(by>y) && x < (bx-ax)*(y-ay)/(by-ay)+ax) inside=!inside;
  }
  return inside;
}
function overlap(a: Rect, b: Rect): number {
  return Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)) * Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
}

function bounds(points: Point[]): Rect {
  const [y,x,bottom,right]=outlineBox(points);
  return {x,y,w:right-x,h:bottom-y};
}
const center=(r:Rect):Point=>[r.x+r.w/2,r.y+r.h/2];
const samples=(r:Rect):Point[]=>[0,.5,1].flatMap(v=>[0,.5,1].map(u=>[r.x+r.w*u,r.y+r.h*v]));
const polygon=(points:Point[],attrs:string)=>`<polygon points="${points.map(p=>p.map(num).join(',')).join(' ')}" ${attrs}/>`;
const rect=(r:Rect,attrs:string)=>`<rect x="${num(r.x)}" y="${num(r.y)}" width="${num(r.w)}" height="${num(r.h)}" ${attrs}/>`;

function positions(points:Point[],w:number,h:number,centered=false):Rect[] {
  const box=bounds(points);
  const fractions=centered ? [.5,.12,.88,.3,.7,0,1] : [0,.5,1,.25,.75,.12,.88];
  return fractions.flatMap(v=>fractions.map(u=>({x:box.x+Math.max(0,box.w-w)*u,y:box.y+Math.max(0,box.h-h)*v,w,h})));
}
function place(points:Point[],w:number,h:number,occupied:Rect[],visible:(p:Point)=>boolean,near?:Point):Rect|undefined {
  const options=positions(points,w,h,!!near);
  if (near) options.sort((a,b)=>Math.hypot(...center(a).map((n,i)=>n-near[i]))-Math.hypot(...center(b).map((n,i)=>n-near[i])));
  return options.find(r=>samples(r).every(p=>contains(points,p[0],p[1]) && visible(p)) && occupied.every(old=>overlap(r,old)===0));
}

type View = 'subject' | 'text';
const styles: Record<string, [string,string]> = {
  L:[blue,'#e6f0ff'], R:[blue,'#e6f0ff'], S:[teal,'#def5f1'], O:[purple,'#f2e7ff'],
};
const centeredText=(x:number,y:number,value:string,size:number,color:string)=>
  `<g text-anchor="middle" font-weight="bold">${text(x,y,value,size,color)}</g>`;

function drawView(layout:ResolvedLayout, view:View, area:Rect, cell:number):string {
  const {width,height}=layout.canvas;
  const scale=Math.min(area.w/width,area.h/height);
  const [cx,cy]=center(area);
  const point=([x,y]:Point):Point=>[num(cx+x*scale),num(cy+y*scale)];
  const ordered=layout.panels.map((panel,index)=>({panel,index,frame:regionOutline(panel,'F')?.map(point) ?? []}))
    .filter(item=>item.frame.length).sort((a,b)=>(a.panel.layer ?? a.index)-(b.panel.layer ?? b.index)||a.index-b.index);
  const parts=[`<g data-view="${view}">`,centeredText(cx,area.y-12,view==='subject'?'主体与物件':'文字区',18,view==='subject'?blue:amber),
    rect({x:cx-width*scale/2,y:cy-height*scale/2,w:width*scale,h:height*scale},'fill="#f3f6fa" stroke="#dce4ed"')];
  for (const [at,{panel,index,frame}] of ordered.entries()) {
    const clip=`f-${cell}-${view}-${index}`, box=bounds(frame);
    const short=Math.min(box.w,box.h), compact=short<104;
    const above=ordered.slice(at+1);
    const visible=([x,y]:Point)=>contains(frame,x,y) && !above.some(other=>contains(other.frame,x,y));
    const occupied:Rect[]=[];
    const side=Math.min(23,Math.max(1,Math.floor(short*.6)));
    const badge=positions([[box.x+3,box.y+3],[box.x+box.w-3,box.y+box.h-3]],side,side).find(r=>samples(r).every(visible))
      ?? place(frame,side,side,occupied,visible,center(box));
    if (badge) occupied.push(badge);
    parts.push(polygon(frame,`data-panel-frame="${index+1}" fill="white"`),
      `<defs><clipPath id="${clip}">${polygon(frame,'')}</clipPath></defs><g clip-path="url(#${clip})">`);
    const labels:string[]=[];
    const types=view==='subject' ? (compact?['S']:['L','R','S','O']) : ['TL','TR','ML','MR','BL','BR','T','B'];
    if (short>=50) for (const type of types) {
      for (const key of Object.keys(panel.slots).filter(k=>slotType(k)===type)) {
        const points=regionOutline(panel,key)!.map(point);
        const [color,fill]=styles[type] ?? [amber,'#fff0dd'];
        const broad=type==='T'||type==='B';
        if (broad && short<360 && Object.keys(panel.slots).some(k=>slotType(k)===type+'L'||slotType(k)===type+'R')) continue;
        const dashed=broad||type==='S';
        parts.push(polygon(points,`data-slot="${escape(key)}" fill="${dashed&&!compact?'none':fill}" stroke="${color}" stroke-width="1.5" stroke-opacity=".72"${dashed?' stroke-dasharray="5 3"':''}`));
        if (compact && view==='text') continue;
        const target=center(bounds(points));
        if (['L','R'].includes(type)) target[1]=bounds(points).y+bounds(points).h*.31;
        if (type==='S' && !compact) target[1]=bounds(points).y+12;
        const label=place(points,Math.max(24,key.length*11+8),21,occupied,visible,target);
        if (!label) continue;
        occupied.push(label);
        labels.push(rect(label,`rx="4" fill="white" data-slot-label="${escape(key)}" data-panel="${index+1}"`),
          centeredText(center(label)[0],label.y+16,key,16,color));
      }
    }
    parts.push(...labels,'</g>',polygon(frame,`fill="none" stroke="${navy}" stroke-width="2.3"`));
    if (badge) parts.push(rect(badge,`rx="4" fill="${navy}" data-panel-badge="${index+1}"`),
      centeredText(center(badge)[0],badge.y+side*.76,String(index+1),Math.round(side*(index>=9 ? .6 : .74)),'white'));
  }
  return parts.join('')+'</g>';
}

export function buildLayoutAtlases(layouts: Record<MangaOrientation, ResolvedLayout[]>): LayoutAtlas[] {
  const result: LayoutAtlas[]=[];
  for (const orientation of ['portrait','landscape'] as const) {
    const entries=layouts[orientation], wide=orientation==='landscape';
    for (let start=0;start<entries.length;start+=4) {
      const batch=entries.slice(start,start+4), single=batch.length===1;
      const columns=single?1:2, rows=Math.ceil(batch.length/columns);
      const width=single?1056:1440, cardW=(width-48-16*(columns-1))/columns;
      const cardH=wide?(single?1150:848):(single?820:574);
      const height=104+rows*(cardH+16)+60;
      const keys=new Set(batch.flatMap(layout=>layout.panels.flatMap(panel=>Object.keys(panel.slots).map(slotType))));
      const sides=['L','R'].filter(k=>keys.has(k)).join(' / ');
      const parts=[`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Arial, Microsoft YaHei, sans-serif">`,
        `<rect width="${width}" height="${height}" fill="#edf2f8"/>`,
        text(26,39,`版式图册   ·   ${wide?'横版':'竖版'}   ·   ${start/4+1} / ${Math.ceil(entries.length/4)}`,26,navy),
        text(26,80,'F  外框',17,navy),sides && text(120,80,sides+'  侧主体',17,blue),
        keys.has('S') ? text(258,80,'S  主体',17,teal) : '',keys.has('O') ? text(348,80,'O  物件',17,purple) : '',
        text(450,80,'文字区',17,amber),text(560,80,'数字 = item.panel     两视图对应同一页',17,navy)];
      batch.forEach((layout,cell)=>{
        const x=24+(cell%columns)*(cardW+16), y=104+Math.floor(cell/columns)*(cardH+16);
        const order=mangaPanelReadingOrder(layout).map(i=>i+1).join(' → ');
        const name=layout.label && layout.label!==layout.id ? layout.label : '';
        const id='ID '+layout.id;
        const idWidth=Math.min(210,Math.max(68,Array.from(id).reduce((n,c)=>n+(c.charCodeAt(0)>127?20:13),16)));
        parts.push(rect({x,y,w:cardW,h:cardH},'rx="15" fill="white" stroke="#cbd5e1"'),
          rect({x:x+14,y:y+9,w:idWidth,h:30},`rx="6" fill="${navy}"`),
          centeredText(x+14+idWidth/2,y+31,id,Math.min(18,Math.max(1,Math.floor((idWidth-8)/id.length))),'white'),
          text(x+26+idWidth,y+31,Array.from(name).slice(0,Math.min(12,Math.floor((cardW-idWidth-298)/18))).join(''),18,navy),
          `<g text-anchor="end">${text(x+cardW-15,y+30,`${layout.canvas.width}×${layout.canvas.height}   读序 ${order}`,Math.min(16,Math.floor(335/(order.length+12))),navy)}</g>`);
        const w=(cardW-40)/(wide?1:2),h=wide?(cardH-132)/2:cardH-94;
        parts.push(drawView(layout,'subject',{x:x+14,y:y+76,w,h},cell),
          drawView(layout,'text',{x:wide?x+14:x+w+26,y:wide?y+h+114:y+76,w,h},cell));
      });
      parts.push(centeredText(width/2,height-27,'小格精简标注，嵌入格按层级遮挡。完整槽位与 G1–G9 可用范围以逐格文字清单为准。',17,navy),'</svg>');
      result.push({orientation,ids:batch.map(layout=>layout.id),svg:parts.join('\n')});
    }
  }
  return result;
}

/** Browser-native PNG conversion; no upload, external renderer or new dependency. */
export async function rasterizeLayoutAtlas(svg: string): Promise<string> {
  const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}));
  try {
    const image=new Image();
    await new Promise<void>((resolve,reject)=>{ image.onload=()=>resolve(); image.onerror=()=>reject(new Error('版式拼图渲染失败')); image.src=url; });
    const canvas=document.createElement('canvas'); canvas.width=image.naturalWidth; canvas.height=image.naturalHeight;
    const context=canvas.getContext('2d'); if (!context) throw new Error('浏览器不支持版式拼图渲染');
    context.drawImage(image,0,0);
    return canvas.toDataURL('image/png');
  } finally { URL.revokeObjectURL(url); }
}
