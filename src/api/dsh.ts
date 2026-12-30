import { confirmInputs, digest, layoutInputs, restoreInputs } from './layoutInputs';
import { ApiError, requestCompletion, type ChatMsg, type DshSessionRequest, type RequestOptions } from '@/api/client';
import { DEFAULT_DSH_SKILL_REQUEST, settings, type ApiChannel } from '@/state/settings';
import { getContext, type STContext } from '@/st/context';
import { assertDshImageSupport, readDshCapabilities, type DshCapabilities } from '@/api/dshImages';
import { planDshAtlas } from './dshAtlas';

import { dshChatId, dshEndpointId, serial, sessionBindings } from './dshBindings';
export { dshChatId, dshChannelMode } from './dshBindings';
interface Pending { rulesHash?: string; atlasHash?: string; atlasSent?: boolean; capabilities?: DshCapabilities; key: string; messages: ChatMsg[]; session: DshSessionRequest; channel: ApiChannel }
/** Kept by one runner invocation: ambiguous network retries reuse the exact request. */
export interface DshOperation { pending?: Pending; acknowledged?: boolean }
interface DshOptions extends RequestOptions {
  bridgeManaged?: boolean;
  action?: DshSessionRequest['action'];
  target?: DshSessionRequest['target'];
  operation?: DshOperation;
  /** Capture before asynchronous prompt preparation; ST's chat getter is live. */
  expectedChatId?: string;
  protocolKey?: string;
}

export function splitDshMessages(messages: ChatMsg[]): {fixed: ChatMsg[]; dynamic: ChatMsg[]} {
  return {fixed:messages.filter(message=>!!message.purpose),dynamic:messages.filter(message=>!message.purpose)};
}

function requestId(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map(value=>value.toString(16).padStart(2,'0')).join('');
}

export async function requestDshCompletion(channel: ApiChannel, messages: ChatMsg[], context: STContext, options: DshOptions = {}): Promise<string> {
  const managed = options.bridgeManaged === true;
  const dedicated = !managed && settings.autoTag.dshDedicated === true;
  const origin = options.expectedChatId ?? (context.getCurrentChatId() ? dshChatId(context) : undefined);
  const action = options.action ?? 'generate';
  if ((!dedicated || action==='generate') && !origin) throw new ApiError('请先打开一个酒馆聊天。');
  const profile = options.protocolKey ?? (settings.defaultBackend==='comfyui' && settings.manga.enabled ? 'manga' : settings.defaultBackend);
  const skillMode = settings.autoTag.dshRuleSource==='skill' && profile==='manga';
  const clientId = dshEndpointId(channel.url) ?? 'baibai-image';
  const {chatId,operationKey,read,save,queueKey}=await sessionBindings(channel,context,origin,profile,skillMode,managed,dedicated);
  const operation=options.operation ?? {};
  let effectiveMessages=skillMode ? messages.filter(message=>message.purpose!=='spec' && message.purpose!=='check') : messages;
  // Preserve purpose/order/attachments; an ambiguous retry still uses pending.messages verbatim.
  if (settings.autoTag.dshUserMessages===true) effectiveMessages=effectiveMessages.map(message=>({...message,role:'user'}));
  const parts=splitDshMessages(effectiveMessages);
  const rulesHash=(dedicated || managed) && parts.fixed.length ? await digest(JSON.stringify(parts.fixed)) : undefined;
  const checkSource=() => {
    if (action!=='generate' && dedicated) return;
    const active=getContext();
    if (!active?.getCurrentChatId() || dshChatId(active)!==origin) throw new DOMException('聊天已切换，未发送 DSH 请求','AbortError');
  };
  checkSource();
  const retry=operation.pending?.key===operationKey && operation.pending.session.action==='generate' && !operation.acknowledged ? operation.pending : undefined;
  let skillId: string | undefined = retry?.session.skill_id;
  const imageMessages=retry?.messages ?? effectiveMessages;
  // A retained atlas retry has no images; keep its confirmed handshake with the frozen request.
  const needsCapabilities=!retry && skillMode && action!=='reset' || action==='generate' && (
    imageMessages.some(message=>message.images?.length || message.renderAtlas) || dedicated && (
      !!retry?.session.layout_atlas || effectiveMessages.some(message=>message.atlasRevision)));
  let capabilities=retry?.capabilities ?? (needsCapabilities
    ? await readDshCapabilities(retry?.channel ?? channel,options.signal) : undefined);
  // Text-only clients can still use older hosts without a capability endpoint.
  if (managed && !retry && !capabilities && action==='generate' && !read()?.rulesHash) {
    try { capabilities=await readDshCapabilities(channel,options.signal); }
    catch (error) { if (options.signal?.aborted) throw error; }
  }
  const entry=Array.isArray(capabilities?.client_endpoints)
    ? capabilities.client_endpoints.find(entry=>entry && typeof entry==='object' && entry.id===clientId && entry.enabled!==false)
    : undefined;
  const initialGenerate=managed && capabilities?.managed_sessions?.initial_generate===true;
  return serial(queueKey(entry),options.signal,async()=>{
    checkSource();
    let checkedAttachments: ChatMsg[] = [];
    const validateImages = async (target: ApiChannel, batch: ChatMsg[]) => {
      const attachments = batch.filter(message => message.images?.length);
      if (!attachments.length || (attachments.length === checkedAttachments.length &&
        attachments.every((message, index) => message === checkedAttachments[index]))) return;
      await assertDshImageSupport(target, attachments, options.signal, capabilities);
      checkedAttachments = attachments;
    };
    if (skillMode && !retry && capabilities) {
      if (capabilities.skill_updates?.mode!=='per-request' || capabilities.skill_updates.toggle!=='skill_enabled' || capabilities.skill_updates.retry!=='frozen-version') throw new ApiError('当前桥接不支持每轮更新 Skill 与请求版本冻结，请更新 ST-bridge 至 0.15.0 或更新版本。');
      if (typeof entry?.skillId!=='string' || !entry.skillId.trim()) throw new ApiError('当前 DSH 接入项未绑定 Skill。请在 DSH 为柏宝绘专属入口绑定 Skill，或将规范来源切回插件。');
      skillId=entry.skillId.trim();
    }
    checkSource();
    const atlasPlan=planDshAtlas(action==='generate' ? effectiveMessages : [],capabilities,dedicated,managed);
    if (action==='generate') {
      const binding=read();
      const batch=retry?.messages ?? await atlasPlan.select(binding?.session_id?.trim() ? binding.atlasHash : undefined);
      await validateImages(retry?.channel ?? channel,batch);
      checkSource();
    }
    const send=async(currentAction:DshSessionRequest['action']):Promise<string>=>{
      checkSource();
      const stored=read();
      const binding=typeof stored?.session_id==='string' && stored.session_id.trim() ? stored : undefined;
      if (!operation.pending || operation.acknowledged || operation.pending.key!==operationKey || operation.pending.session.action!==currentAction) {
        const sendFixed=currentAction==='sync_rules' || currentAction==='generate' && (managed || !binding?.initialized);
        if (sendFixed && !parts.fixed.length) throw new ApiError('DSH 未找到固定规范分组，已取消发送。');
        let outgoing=currentAction==='sync_rules' ? parts.fixed : [];
        if (currentAction==='generate') {
          outgoing=await atlasPlan.select(binding?.atlasHash);
          if (!sendFixed) outgoing=outgoing.filter(message=>!message.purpose);
        }
        const summary=currentAction==='generate' ? atlasPlan.describe(outgoing) : undefined;
        if (currentAction==='generate' && skillId) outgoing=[...outgoing,{role:'user',content:[
          '<<<STB-KEEP>>>',
          (settings.autoTag.dshSkillRequest?.trim() || DEFAULT_DSH_SKILL_REQUEST).replaceAll('{{skill_id}}',()=>skillId!),
          '<<<STB-/KEEP>>>',
        ].join('\n')}];
        if (currentAction==='generate') await validateImages(channel, outgoing);
        const fixed=sendFixed ? parts.fixed : [];
        operation.pending={rulesHash,...(summary ? {atlasHash:summary.revision,atlasSent:summary.sent} : {}),...(capabilities ? {capabilities} : {}),key:operationKey,channel:{...channel,excludeParams:[...(channel.excludeParams ?? [])]},messages:outgoing.map(({role,content,images})=>({role,content,...(images?.length ? {images:[...images]} : {})})),session:{
          protocol_version:1,chat_id:chatId,request_id:requestId(),action:currentAction,
          ...(dedicated ? {session_mode:'dedicated',client_id:clientId,task_id:profile,...(origin ? {source_chat_id:origin} : {})} : {}),
          ...(managed ? {client_id:clientId} : skillMode && !dedicated ? {client_id:clientId,task_id:`${profile}-skill`} : {}),
          ...(initialGenerate && currentAction==='generate' && !binding ? {reuse_binding:true} : {}),
          ...(skillId ? {skill_id:skillId} : {}),
          skill_enabled:skillMode,
          ...(summary?.atlas ? {layout_atlas:summary.atlas} : {}),
          ...(currentAction==='generate' && options.target && skillId==='moss-layout-spec' &&
            capabilities?.layout_inputs?.supported && capabilities.layout_inputs.version===1
            ? {layout_inputs:await layoutInputs(messages,operationKey)} : {}),
          ...(binding && !(managed && currentAction==='sync_rules') ? {session_id:binding.session_id} : {}),
          fixed_message_count:fixed.length,fixed_message_types:fixed.map(message=>message.purpose!),
          ...(currentAction==='generate' && options.target ? {target:options.target} : {}),
        }};
        operation.acknowledged=false;
      }
      checkSource();
      const pending=operation.pending;
      try {
        return await requestCompletion(pending.channel,pending.messages,{
          ...options,validate:currentAction==='generate' ? options.validate : undefined,dshSession:pending.session,
          source:currentAction!==action ? managed || skillMode ? 'DSH 宿主协议同步' : 'DSH 专属规范同步' : options.source,
          onDshResponse(data){
            const acknowledgement=(data as {dsh_session?:{session_id?:unknown;shared?:boolean;capabilities?:unknown;skill_id?:unknown;layout_atlas_hash?:unknown}} | null)?.dsh_session;
            const session=acknowledgement?.session_id;
            if (typeof session!=='string' || !session.trim()) throw new ApiError('DSH 响应缺少 dsh_session.session_id，未确认固定规范发送状态。');
            if (dedicated && (!Array.isArray(acknowledgement?.capabilities) || !acknowledgement.capabilities.includes('dedicated-v1'))) {
              throw new ApiError('当前 DSH 桥接未确认专属模式历史隔离能力，请更新 ST-bridge 或关闭专属模式。');
            }
            if (pending.session.skill_id && acknowledgement?.skill_id!==pending.session.skill_id) throw new ApiError('DSH 未确认加载所绑定的 Skill，未确认本次规则状态。请检查绑定或重建会话。');
            if (pending.session.skill_enabled===false && acknowledgement?.skill_id) throw new ApiError('已关闭每轮 Skill，但桥接仍注入了 Skill；请更新桥接以支持 skill_enabled:false。');
            if (pending.session.layout_atlas && acknowledgement?.layout_atlas_hash!==pending.session.layout_atlas.hash) throw new ApiError('DSH 未确认保留完整版式图册，未确认本次请求状态。');
            confirmInputs(pending.session.layout_inputs);
            // Ordinary bridges retain the catalog in conversation history; only the confirming session can reuse it.
            const hadDifferentSession=pending.session.session_id && session!==pending.session.session_id;
            const savedAtlas=currentAction==='generate'
              ? !dedicated && hadDifferentSession && !(managed && (pending.atlasSent || pending.session.layout_atlas))
                ? undefined : pending.atlasHash
              : currentAction==='sync_rules' && session===binding?.session_id ? binding.atlasHash : undefined;
            save({session_id:session,initialized:currentAction!=='reset',...(savedAtlas ? {atlasHash:savedAtlas} : {}),...((dedicated || managed) && currentAction!=='reset' ? {rulesHash:pending.session.fixed_message_count ? pending.rulesHash : binding?.rulesHash} : {})},acknowledgement?.shared);
            operation.acknowledged=true;
            if (managed && pending.atlasHash && !savedAtlas) {
              throw new ApiError('DSH 已换绑会话，正在补发版式图册。', undefined, 'atlas_session_changed');
            }
          },
        });
      } catch(error) {
        if (error instanceof ApiError && error.code==='layout_inputs_required' && restoreInputs(pending.session.layout_inputs)) return send(currentAction);
        if (error instanceof ApiError && error.status===410) {
          save();operation.pending=undefined;operation.acknowledged=false;
          if (managed && currentAction==='generate' && pending.session.session_id) return send(currentAction);
        }
        if (error instanceof ApiError && error.code==='atlas_session_changed') return send(currentAction);
        throw error;
      }
    };
    const binding=read();
    const needsSync=managed ? !binding?.rulesHash && !(initialGenerate && !binding)
      : dedicated && (!binding?.initialized || binding.rulesHash!==rulesHash);
    // Resume an ambiguous generate verbatim even if settings changed in the meantime.
    if (action==='generate' && !retry && needsSync) {
      try { await send('sync_rules'); }
      catch (error) {
        // A missing remote session can be recreated through a full generate request.
        if (!managed || !(error instanceof ApiError && error.status===410)) throw error;
      }
    }
    const result=await send(action);
    return skillMode && action==='sync_rules' ? '宿主协议已发送（主规范与检查由 DSH Skill 提供）' : result;
  });
}
