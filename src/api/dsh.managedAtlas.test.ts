import { afterEach, expect, it, vi } from 'vitest';
import type { ChatMsg, DshSessionRequest, WireMessage } from './client';
import { requestDshCompletion } from './dsh';
import { layoutAtlasMessages } from '@/manga/atlas';
import * as atlas from '@/manga/atlas';
import { mangaDefaults } from '@/manga/layouts';
import { createLayoutSelection, prepareLayoutSelectionMessage } from '@/autoTag/layoutCooldown';
import { newChannel, settings } from '@/state/settings';
import type { STContext } from '@/st/context';

const options = { bridgeManaged: true, protocolKey: 'manga' };

function fixture(managed = false, initialGenerate = false) {
  const channel = { ...newChannel(), name: 'DSH', model: 'dsh-default', url: 'http://127.0.0.1:43121/clients/baibaohui/v1' };
  const state = {
    calls: [] as { session: DshSessionRequest; messages: WireMessage[] }[],
    lostAtlas: false, chatId: 'chat-a', remoteSession: 'existing', remoteRules: 'PREVIOUS_RULES', imageLimit: 1024,
  };
  const context = {
    chatMetadata: {}, name2: 'Story', getCurrentChatId: () => state.chatId,
    getRequestHeaders: () => ({}), saveMetadataDebounced() {},
  } as unknown as STContext;
  vi.stubGlobal('window', { SillyTavern: { getContext: () => context } });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/v1/bridge/capabilities')) return Response.json({
      managed_sessions: { initial_generate: initialGenerate },
      layout_atlas: { supported: true, mode: 'session-prefix-v1', ...(managed ? { managed } : {}) },
      skill_updates: { mode: 'per-request', toggle: 'skill_enabled', retry: 'frozen-version' },
      client_endpoints: [{ id: 'baibaohui', skillId: 'moss-layout-spec', persistentSession: true }],
      image_input: {
        supported: true, modes: ['data_url'], roles: ['user'], media_types: ['image/png'],
        max_images_per_message: 20, max_bytes_per_image: state.imageLimit, max_total_bytes: 1024,
      },
    });
    const body = JSON.parse(String(init?.body));
    const session: DshSessionRequest = JSON.parse(body.custom_include_body).dsh_session;
    state.calls.push({ session, messages: body.messages });
    const atlas = session.layout_atlas;
    if (state.lostAtlas && atlas?.message_indices.length === 0) {
      return Response.json({ error: { message: 'Gone' } }); // Legacy Tavern proxy wraps the 410.
    }
    state.lostAtlas = false;
    if (session.fixed_message_count) {
      const rules = JSON.stringify(body.messages.slice(0, session.fixed_message_count));
      if (session.action === 'generate' && !session.reuse_binding && session.session_id !== state.remoteSession && rules !== state.remoteRules) {
        state.remoteSession = 'unexpected-branch';
      }
      state.remoteRules = rules;
    }
    return Response.json({
      dsh_session: { session_id: state.remoteSession, shared: true, skill_id: session.skill_id, layout_atlas_hash: atlas?.hash },
      choices: session.action === 'generate' ? [{ message: { content: 'result' } }] : [],
    });
  });
  const send = (revision: string, whitelist: string, contract = 'HOST_CONTRACT') => {
    const messages: ChatMsg[] = [
      { role: 'system', purpose: 'contract', content: contract },
      { role: 'system', purpose: 'spec', content: 'LOCAL_SPEC' },
      { role: 'user', content: whitelist },
      ...layoutAtlasMessages(['data:image/png;base64,AAAA'], ['portrait'], 4, revision.repeat(64), 'SLOT_CATALOG'),
    ];
    return requestDshCompletion(channel, messages, context, options);
  };
  return { state, context, send, channel };
}

afterEach(() => { settings.autoTag.dshRuleSource = 'plugin'; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it.each(['skill', 'plugin'] as const)('keeps the shared session on the rolled-back bridge and uploads atlas revisions with %s rules', async source => {
  settings.autoTag.dshRuleSource = source;
  const { state, context, send } = fixture();
  await send('a', 'ALLOW_A');
  state.chatId = 'chat-b';
  context.chatMetadata = {};
  await send('a', 'ALLOW_B', 'REVISED_HOST_CONTRACT');
  await send('b', 'ALLOW_C');

  const [sync, ...generated] = state.calls;
  expect(sync.session.action).toBe('sync_rules');
  expect(sync.session.session_id).toBeUndefined();
  expect(state.remoteSession).toBe('existing');
  expect(generated.map(({ session }) => session.session_id)).toEqual(['existing', 'existing', 'existing']);
  expect(generated.map(({ messages }) => JSON.stringify(messages).includes('SLOT_CATALOG'))).toEqual([true, false, true]);
  const second = generated[1];
  expect(second.messages.map(message => message.content)).toContain('ALLOW_B');
  expect(second.messages.map(message => message.content)).toContain('REVISED_HOST_CONTRACT');
  expect(second.messages.some(message => Array.isArray(message.content))).toBe(false);
  expect(second.session.skill_id).toBe(source === 'skill' ? 'moss-layout-spec' : undefined);
  expect(state.calls.every(({ session }) => !session.layout_atlas && !session.session_mode)).toBe(true);
});

it('resubmits a full catalog once if a shared session silently changes', async () => {
  const { state, send } = fixture();
  await send('a', 'ALLOW_A');
  state.remoteSession = 'replacement';
  await send('a', 'ALLOW_B');
  const [stale, resent] = state.calls.slice(2);
  expect(stale.session.session_id).toBe('existing');
  expect(stale.messages.every(message => typeof message.content === 'string')).toBe(true);
  expect(resent.session.session_id).toBe('replacement');
  expect(JSON.stringify(resent.messages)).toContain('SLOT_CATALOG');
  expect(resent.session.request_id).not.toBe(stale.session.request_id);
  expect(state.calls).toHaveLength(4);
});

it('uses retained-atlas metadata on compatible bridges and recovers the catalog after Gone', async () => {
  const { state, send } = fixture(true);
  await send('a', 'ALLOW_A');
  await send('a', 'ALLOW_B');
  state.lostAtlas = true;
  await send('a', 'ALLOW_C');
  const generated = state.calls.filter(({ session }) => session.action === 'generate');
  expect(generated.map(({ session }) => session.layout_atlas?.message_indices.length)).toEqual([1, 0, 0, 1]);
  expect(generated.map(({ messages }) => JSON.stringify(messages).includes('SLOT_CATALOG'))).toEqual([true, false, false, true]);
  expect(generated.at(-1)?.session.session_id).toBeUndefined();
});

it('checks the image limit if a hash-only request has to upload the atlas again', async () => {
  const { state, send } = fixture(true);
  await send('a', 'ALLOW_A');
  state.lostAtlas = true;
  state.imageLimit = 2;

  await expect(send('a', 'ALLOW_B')).rejects.toThrow('单张版式图片超过');
  expect(state.calls.map(({ session }) => session.layout_atlas?.message_indices.length)).toEqual([undefined, 1, 0]);
});

it('sends rules and atlas in one negotiated generate, then reuses the acknowledged session', async () => {
  const { state, send } = fixture(false, true);
  await send('a','FIRST');
  expect(state.calls).toHaveLength(1);
  expect(state.calls[0].session).toMatchObject({ action:'generate', reuse_binding:true });
  expect(state.calls[0].session.fixed_message_count).toBeGreaterThan(0);
  expect(state.calls[0].messages.some(message=>Array.isArray(message.content))).toBe(true);
  state.chatId='another';
  await send('a','SECOND');
  expect(state.calls[1].session.session_id).toBe('existing');
  expect(state.calls[1].session.reuse_binding).toBeUndefined();
});

it.each([true, false])('renders only on upload and restores missing images in the same turn (managed atlas %s)', async managed => {
  const { channel, state, context } = fixture(managed, true);
  const render = vi.spyOn(atlas, 'rasterizeLayoutAtlas').mockResolvedValue('data:image/png;base64,AAAA');
  const manga = mangaDefaults();
  manga.catalogMode = 'image';
  manga.enabled = true;
  const selection = createLayoutSelection(context, manga, {
    portrait: { width: 1088, height: 1920 }, landscape: null,
  }, 'portrait');
  const sheets = Math.ceil(selection.layouts.portrait.length / 4);
  expect(sheets).toBeGreaterThan(0);
  async function turn() {
    const messages: ChatMsg[] = [{ role: 'system', purpose: 'contract', content: 'HOST' }];
    await prepareLayoutSelectionMessage(messages, selection, true);
    messages.push({ role: 'user', content: 'STORY' });
    return requestDshCompletion(channel, messages, context, options);
  }
  await turn();
  expect(render).toHaveBeenCalledTimes(sheets);
  // A confirmed second turn must work even if the browser cannot allocate a canvas.
  render.mockRejectedValue(new Error('canvas unavailable'));
  await turn();
  expect(render).toHaveBeenCalledTimes(sheets);
  expect(state.calls.at(-1)?.messages.every(m => typeof m.content === 'string')).toBe(true);

  render.mockResolvedValue('data:image/png;base64,AAAA');
  if (managed) state.lostAtlas = true;
  else state.remoteSession = 'replacement';
  await turn();
  expect(render).toHaveBeenCalledTimes(2 * sheets);
  const restored = state.calls.at(-1)!;
  expect(restored.messages.some(m => Array.isArray(m.content))).toBe(true);
  expect(restored.messages.at(-1)?.content).toBe('STORY');
  if (managed) expect(restored.session.layout_atlas?.message_indices).toEqual([2]);

  selection.selectionNotes = 'updated catalog';
  await Promise.all([turn(), turn()]);
  expect(render).toHaveBeenCalledTimes(3 * sheets);
  expect(state.calls.slice(-2).map(c => JSON.stringify(c.messages).includes('updated catalog'))).toEqual([true, false]);
});
