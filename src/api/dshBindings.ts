import { digest } from './layoutInputs';
import { ApiError } from '@/api/client';
import { settings, type ApiChannel } from '@/state/settings';
import { getContext, type STContext } from '@/st/context';

const STORE='baibai_dsh_sessions';
interface Binding { session_id: string; initialized: boolean; rulesHash?: string; atlasHash?: string }
const independentRoutes=new Set<string>();
const sharedBindings = new Map<string, Binding>();
export function dshChatId(context: STContext): string {
  const id=context.getCurrentChatId();
  if (!id) throw new ApiError('请先打开一个酒馆聊天。');
  const owner=context.groupId ? ['group',context.groupId] : ['character',context.characters?.[Number(context.characterId)]?.avatar ?? context.name2];
  return JSON.stringify([...owner,id]);
}

export function dshEndpointId(url: string): string | undefined {
  try {
    return new URL(url).pathname.match(/^\/clients\/([a-z][a-z0-9_-]{0,63})\/v1(?:\/chat\/completions)?\/*$/)?.[1];
  } catch {
    return undefined;
  }
}

export function dshChannelMode(channel: ApiChannel | null): 'bridge' | 'legacy' | undefined {
  if (!channel) return;
  if (dshEndpointId(channel.url)) return 'bridge';
  if (settings.autoTag.dshSession === true && channel.model.trim() === 'dsh-default') return 'legacy';
}

function bindingKey(channel: ApiChannel): string {
  // Keep routing identities, never the channel's API key, in chat metadata.
  const url=new URL(channel.url);
  return JSON.stringify([channel.id,url.origin+url.pathname.replace(/\/+$/,''),channel.model]);
}

function bindings(context: STContext): Record<string, Binding> {
  const value=context.chatMetadata[STORE];
  if (value && typeof value==='object' && !Array.isArray(value)) return value as Record<string,Binding>;
  return {};
}

function saveBinding(context: STContext, chatId: string, key: string, value?: Binding): void {
  const stored=bindings(context);
  if (JSON.stringify(stored[key])===JSON.stringify(value)) return;
  const values={...stored};
  if (value) values[key]=value; else delete values[key];
  context.chatMetadata[STORE]=values;
  const active=getContext();
  if (active?.getCurrentChatId() && dshChatId(active)===chatId) context.saveMetadataDebounced();
}

const queues=new Map<string,Promise<void>>();
async function waitForTurn(previous: Promise<void>, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new DOMException('请求已取消','AbortError');
  if (!signal) return previous;
  await new Promise<void>((resolve,reject)=>{
    const abort=()=>{signal.removeEventListener('abort',abort);reject(new DOMException('请求已取消','AbortError'));};
    signal.addEventListener('abort',abort,{once:true});
    void previous.then(()=>{signal.removeEventListener('abort',abort);resolve();});
  });
}

/** Serialize one conversation locally; the bridge must also serialize across browser tabs. */
export async function serial<T>(key: string, signal: AbortSignal | undefined, task:()=>Promise<T>): Promise<T> {
  const previous=queues.get(key) ?? Promise.resolve();
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const tail=previous.then(()=>gate);
  queues.set(key,tail);
  void tail.then(()=>{if (queues.get(key)===tail) queues.delete(key);});
  try { await waitForTurn(previous,signal);return await task(); }
  finally { release(); }
}


function legacyRoute(route: string, origin: string | undefined, profile: string, skillMode: boolean) {
  const key=JSON.stringify([origin,route,...(skillMode ? ['skill',profile] : [])]);
  return { key, chatId:origin!, scopeKey:JSON.stringify([origin,route,...(skillMode ? [profile,'skill'] : [])]) };
}

async function dedicatedRoute(route: string, profile: string, skillMode: boolean) {
  settings.autoTag.dshDedicatedState ??= {instanceId:crypto.randomUUID(),bindings:{}};
  const state=settings.autoTag.dshDedicatedState;
  const key=JSON.stringify([profile,route,...(skillMode ? ['skill'] : [])]);
  const chatId=`baibai-dedicated:${state.instanceId}:${(await digest(key)).slice(0,24)}`;
  return { state, key, chatId, scopeKey:JSON.stringify([chatId,route]) };
}

export async function sessionBindings(channel: ApiChannel, context: STContext, origin: string | undefined,
  profile: string, skillMode: boolean, managed: boolean, dedicated: boolean) {
  const route=bindingKey(channel);
  const local: { key:string; chatId:string; scopeKey:string; state?:typeof settings.autoTag.dshDedicatedState }=managed
    ? { key:JSON.stringify([origin,route,'bridge-atlas',profile]), chatId:origin!, scopeKey:JSON.stringify([route,'bridge']) }
    : dedicated ? await dedicatedRoute(route,profile,skillMode) : legacyRoute(route,origin,profile,skillMode);
  const { chatId, scopeKey, state }=local;
  const sharedKey=JSON.stringify([route,'bridge-shared-atlas']);
  let shared=managed && sharedBindings.has(sharedKey);
  const operationKey=JSON.stringify([scopeKey,origin ?? null]);
  function selectSharing(enabled?: boolean) {
    if (!managed || typeof enabled!=='boolean') return;
    shared=enabled;
    if (shared) independentRoutes.delete(route);
    if (!shared) sharedBindings.delete(sharedKey);
  }
  function read(): Binding | undefined {
    if (shared) return sharedBindings.get(sharedKey) ?? bindings(context)[sharedKey];
    return state ? state.bindings[local.key] : bindings(context)[local.key];
  }
  function save(value?: Binding, confirmedShared?: boolean) {
    selectSharing(confirmedShared);
    if (state) {
      if (value) state.bindings[local.key]=value; else delete state.bindings[local.key];
      return;
    }
    if (shared) {
      if (value) sharedBindings.set(sharedKey,value); else sharedBindings.delete(sharedKey);
    }
    if (managed) {
      const active=getContext();
      if (!active?.getCurrentChatId() || dshChatId(active)!==origin) return;
      // A change in sharing policy invalidates the opposite binding in this chat.
      saveBinding(context,origin!,shared ? local.key : sharedKey);
    }
    saveBinding(context,origin!,shared ? sharedKey : local.key,value);
  }
  function queueKey(entry?: { persistentSession?: boolean; fixedChatId?: string }) {
    if (managed && entry) {
      selectSharing(entry.persistentSession===true);
      if (!shared && !entry.fixedChatId) independentRoutes.add(route);
      else independentRoutes.delete(route);
    }
    return managed && independentRoutes.has(route) ? operationKey : scopeKey;
  }
  return { chatId, operationKey, read, save, queueKey };
}
