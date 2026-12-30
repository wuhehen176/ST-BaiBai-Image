import { afterEach, expect, it, vi } from 'vitest';
import { newChannel } from '@/state/settings';
import type { STContext } from '@/st/context';
import { sessionBindings } from './dshBindings';
import { readDshCapabilities } from './dshImages';

afterEach(()=>vi.unstubAllGlobals());

it('queues independent chats separately, and shared or fixed chats together', async()=>{
  const channel={...newChannel(),url:'http://localhost/clients/baibaohui/v1'};
  const route=(id:string)=>sessionBindings(channel,{} as STContext,id,'manga',false,true,false);
  const a=await route('a'), b=await route('b');
  expect(a.queueKey({})).not.toBe(b.queueKey({}));
  expect(a.queueKey()).toBe(a.queueKey({}));
  for (const config of [{fixedChatId:'fixed'},{persistentSession:true}]) {
    expect(a.queueKey(config)).toBe(b.queueKey(config));
  }
});

it('coalesces concurrent probes only for matching credentials and isolates cancellation', async()=>{
  const channel={...newChannel(),url:'http://localhost/clients/baibaohui/v1',key:'first'};
  const fetchMock=vi.fn(async()=>Response.json({persistent_sessions:true}));
  vi.stubGlobal('fetch',fetchMock);
  const controller=new AbortController();
  const first=readDshCapabilities(channel,controller.signal);
  const second=readDshCapabilities(channel);
  const third=readDshCapabilities({...channel,key:'second'});
  controller.abort();
  await expect(first).rejects.toMatchObject({name:'AbortError'});
  await expect(second).resolves.toEqual({persistent_sessions:true});
  await third;
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await readDshCapabilities(channel);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});
