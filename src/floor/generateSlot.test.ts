import { afterEach, expect, it, vi } from 'vitest';
import { generateImage } from '@/generate';
import { clearAllGen, rebaseGenAfterDeletion } from './genState';
import { generateSlot } from './generateSlot';
import { promptHash, latestEntry, readStore } from './storage';
import { records, resetHistory } from '@/state/history';
import type { STMessage } from '@/st/context';

vi.mock('@/generate', () => ({
  backendStatus: () => ({ configured: true }),
  decideSeed: () => 7,
  generateImage: vi.fn(),
}));

const tag = '<bbi_image>portrait</bbi_image>';
function message(mes: string): STMessage {
  return { name: 'Test', is_user: false, is_system: false, mes, extra: {} };
}

function start() {
  const target = message(tag);
  const chat = [message('Other floor'), target, message(tag)];
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  vi.mocked(generateImage).mockImplementationOnce(async () => {
    await pending;
    return {
      result: { url: 'data:image/jpeg;base64,AAAA', filename: 'test.jpg', format: 'jpg', revoke() {} },
      seed: 7, size: 'portrait', backend: 'comfyui', charactersApplied: false,
      meta: { backend: 'comfyui', model: 'test', width: 512, height: 768, positive: 'portrait',
        negative: '', artist: null, vibes: [], params: {} },
    };
  });
  const fetch = vi.fn(async (url: string) => url.startsWith('data:')
    ? new Response(new Uint8Array([255, 216, 255, 217]))
    : Response.json({ path: '/user/images/Test/image.jpg' }));
  vi.stubGlobal('fetch', fetch);
  const ctx = { chat, getCurrentChatId: () => 'chat', getRequestHeaders: () => ({}), saveChat: vi.fn(async () => {}) };
  vi.stubGlobal('window', { SillyTavern: { getContext: () => ctx } });
  const job = generateSlot({
    chatId: 'chat', messageId: 1, swipeId: 0, seq: 0, tag, prompt: 'portrait',
    nl: '', negative: '', characters: [], size: 'portrait',
  });
  return { chat, target, finish, job };
}

afterEach(() => {
  clearAllGen();
  resetHistory();
  vi.unstubAllGlobals();
});

it('attaches the image to the original message when an earlier floor is deleted', async () => {
  const { chat, target, finish, job } = start();
  chat.shift();
  rebaseGenAfterDeletion(chat);
  finish();
  await job;
  expect(latestEntry(readStore(target), 0, promptHash(tag), 0)?.path).toBe('/user/images/Test/image.jpg');
  expect(readStore(chat[1])).toBeNull();
  expect(records[0].status).toBe('ok');
});

it('reports that the target floor was deleted and leaves the replacement floor untouched', async () => {
  const { chat, finish, job } = start();
  chat.splice(1, 1);
  rebaseGenAfterDeletion(chat);
  finish();
  await job;
  expect(readStore(chat[1])).toBeNull();
  expect(records[0]).toMatchObject({ status: 'aborted', error: '目标楼层已删除' });
});
