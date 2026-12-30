import { afterEach, expect, it, vi } from 'vitest';
import { historyEntries, promptHash, readStore, saveImageResult } from './storage';
import type { STMessage } from '@/st/context';

afterEach(() => vi.unstubAllGlobals());

function setup(saveChat: () => Promise<void>) {
  const message: STMessage = { name: 'Char', is_user: false, is_system: false, mes: 'Story' };
  const ctx = { chat: [message], saveChat, getRequestHeaders: () => ({}), getCurrentChatId: () => 'story' };
  vi.stubGlobal('window', { SillyTavern: { getContext: () => ctx } });
  vi.stubGlobal('fetch', async () => Response.json({ path: '/user/images/bbi_test.png' }));
  const tag = '<bbi_image>portrait</bbi_image>';
  const result = { url: 'data:image/png;base64,AAAA', filename: 'test.png', format: 'png', revoke() {} };
  return {
    save: (seed: number) => saveImageResult(0, 0, 0, tag, seed, result),
    seeds: () => historyEntries(readStore(message), 0, promptHash(tag), 0).map(entry => entry.seed),
  };
}

it('shows only the retried image after the first chat save fails', async () => {
  const chat = setup(vi.fn(async () => {}).mockRejectedValueOnce(new Error('offline')));
  await expect(chat.save(1)).rejects.toThrow('offline');
  expect(chat.seeds()).toEqual([]);
  await chat.save(2);
  expect(chat.seeds()).toEqual([2]);
});

it('keeps the newer saved image history when an earlier save fails late', async () => {
  let started!: () => void;
  let fail!: (error: Error) => void;
  const saving = new Promise<void>(resolve => { started = resolve; });
  const pending = new Promise<void>((_, reject) => { fail = reject; });
  const chat = setup(vi.fn(async () => {}).mockImplementationOnce(() => { started(); return pending; }));
  const earlier = chat.save(1);
  await saving;
  await chat.save(2);
  const saved = chat.seeds();
  expect(saved).toContain(2);
  fail(new Error('late failure'));
  await expect(earlier).rejects.toThrow('late failure');
  expect(chat.seeds()).toEqual(saved);
});
