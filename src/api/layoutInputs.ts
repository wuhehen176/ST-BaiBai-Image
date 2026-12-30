import type { ChatMsg } from './client';
import type { LayoutSelection } from '@/autoTag/layoutCooldown';
import { buildMangaCatalog } from '@/manga/layouts';

interface Source {
  selection: LayoutSelection;
  source: string;
  library: string;
  min: number;
  max: number;
}
interface Part {hash:string; text?:string}
export interface LayoutInputs {
  version:1;
  source:string;
  available:string;
  turn:{mode:'single'|'manga';size?:'portrait'|'landscape';'min-images':number;'max-images':number;'allow-fallback':boolean};
  atlas:Part;
  library:Part;
}

// Keep transport data out of messages, prompt history and persisted bindings.
const sources=new WeakMap<ChatMsg[],Source>();
const snapshots=new WeakMap<LayoutInputs,{key:string;atlas:string;library:string}>();
const confirmed=new Map<string,[string,string]>();

export function bindLayoutInputs(messages:ChatMsg[],selection:LayoutSelection,source:string,library:string,
  options:{minImages:number;maxImages:number}) {
  sources.set(messages,{selection,source,library,min:options.minImages,max:options.maxImages});
}

export async function digest(text:string) {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}

export async function layoutInputs(messages:ChatMsg[],key:string):Promise<LayoutInputs|undefined> {
  const data=sources.get(messages);
  if (!data) return;
  const {selection,source,library,min,max}=data;
  const header=messages.find(m=>m.role==='system' && m.content.startsWith('【本轮版式选择范围】'));
  const lines=header?.content.split('\n').filter(line=>/^(竖版（portrait）|横版（landscape）)：/.test(line));
  if (lines?.length!==2 || !source.trim() || !selection.layouts.portrait.length && !selection.layouts.landscape.length) return;
  const atlas=buildMangaCatalog(selection.layouts,selection.selectionNotes,true);
  const single=selection.singleImageMode===true;
  const upper=Math.max(1,Math.floor(Number(max)) || 1);
  const turn:LayoutInputs['turn']={mode:single?'single':'manga',...(selection.lockedSize?{size:selection.lockedSize}:{}),
    'min-images':Math.min(upper,Math.max(0,Math.floor(Number(min))||0)),'max-images':upper,'allow-fallback':!single && selection.released<selection.recent.length};
  const [a,b]=await Promise.all([digest(atlas),digest(library)]);
  const known=confirmed.get(key);
  const input:LayoutInputs={version:1,source,available:lines.join('\n'),turn,
    atlas:{hash:a,...(known?.[0]===a?{}:{text:atlas})},library:{hash:b,...(known?.[1]===b?{}:{text:library})}};
  snapshots.set(input,{key,atlas,library});
  return input;
}

export function confirmInputs(input?:LayoutInputs) {
  if (!input) return;
  const snapshot=snapshots.get(input);
  if (snapshot) {
    if (confirmed.size>=64) confirmed.clear();
    confirmed.set(snapshot.key,[input.atlas.hash,input.library.hash]);
  }
}

// At most one repair. Preserve the original request id, target, hashes and content.
export function restoreInputs(input?:LayoutInputs) {
  if (!input || input.atlas.text && input.library.text) return false;
  const snapshot=snapshots.get(input);
  if (!snapshot) return false;
  confirmed.delete(snapshot.key);
  input.atlas.text=snapshot.atlas;
  input.library.text=snapshot.library;
  return true;
}
