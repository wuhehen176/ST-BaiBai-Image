import { regroupLayoutAtlasMessages } from '@/manga/atlas';
import { ApiError } from './errors';
import type { ChatMsg, DshSessionRequest } from './messages';
import type { DshCapabilities } from './dshImages';

/** One generate invocation. Recheck the current binding after sync, 410 or a session switch. */
export function planDshAtlas(messages: ChatMsg[], capabilities: DshCapabilities | undefined,
  dedicated: boolean, managed: boolean) {
  const revision = messages.find(message => message.atlasRevision)?.atlasRevision;
  const capability = capabilities?.layout_atlas;
  const supported = capability?.supported === true && capability.mode === 'session-prefix-v1';
  if (dedicated && revision && !supported) {
    throw new ApiError('当前 DSH 桥接不支持会话版式图保留，请更新 ST-bridge 至 0.15.0 或更新版本。');
  }
  const negotiated = dedicated || (managed && supported && capability.managed === true);
  const max = capabilities?.image_input?.max_images_per_message;
  const limit = typeof max === 'number' && Number.isSafeInteger(max) && max > 0 ? max : undefined;
  // Preflight and final assembly must see the same attachments, including after recovery.
  let prepared: ChatMsg[] | undefined;
  async function select(confirmed?: string): Promise<ChatMsg[]> {
    if (revision && confirmed === revision) return messages.filter(m => m.atlasRevision !== revision);
    if (prepared) return prepared;
    const index = messages.findIndex(m => m.renderAtlas);
    const render = messages[index]?.renderAtlas;
    if (!render) {
      prepared = limit ? regroupLayoutAtlasMessages(messages, limit) : messages;
    } else {
      const rendered = await render(limit ?? 4);
      prepared = [...messages.slice(0, index), ...rendered, ...messages.slice(index + 1)];
    }
    return prepared;
  }

  function describe(outgoing: ChatMsg[]) {
    if (!revision) return;
    const indices = outgoing.flatMap((message, index) => message.atlasRevision === revision ? [index] : []);
    const atlas: DshSessionRequest['layout_atlas'] = negotiated
      ? { hash: revision, message_indices: indices } : undefined;
    return { revision, sent: indices.length > 0, atlas };
  }
  return { select, describe };
}
