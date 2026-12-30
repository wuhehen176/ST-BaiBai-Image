import {expect,it} from 'vitest';
import {mangaDefaults} from '@/manga/layouts';
import {createLayoutSelection,setLayoutSelectionMessage} from '@/autoTag/layoutCooldown';
import {bindLayoutInputs,confirmInputs,layoutInputs,restoreInputs} from './layoutInputs';
import type {ChatMsg} from './client';

it('preserves every layout across cooldown and repairs a missing file once',async()=>{
  const list:ChatMsg[]=[];
  const canvas={width:1024,height:1536};
  const selection=createLayoutSelection({chatMetadata:{}},{...mangaDefaults(),enabled:true,custom:['a','b','c'].map(id=>({id,canvas,
    portrait:[{position:'one',slots:{F:[-768,-512,768,512] as [number,number,number,number]}}]}))},
    {portrait:canvas,landscape:null},'portrait');
  const source='今天下雨。 ⟦P1⟧';
  const library='【角色固定外貌库】[system-maintained; currently empty]';
  list.push({role:'user',content:library+'\n'+source});
  expect(await layoutInputs(list,'scope')).toBeUndefined();
  bindLayoutInputs(list,selection,source,library,{minImages:0,maxImages:3});
  setLayoutSelectionMessage(list,selection);
  const first=(await layoutInputs(list,'scope'))!;
  expect(first.atlas.text).toContain('panel读序');
  expect(first.atlas.text?.match(/^- .+?｜\d+ 格/gm)?.length).toBe(selection.layouts.portrait.length);
  confirmInputs(first);
  selection.recent=[[selection.layouts.portrait[0].id]];
  setLayoutSelectionMessage(list,selection);
  const next=(await layoutInputs(list,'scope'))!;
  expect(next.available).not.toEqual(first.available);
  expect(next.turn['allow-fallback']).toBe(true);
  expect(next.atlas.hash).toBe(first.atlas.hash);
  expect(next.atlas.text).toBeUndefined();
  expect(next.library.text).toBeUndefined();
  expect(restoreInputs(next)).toBe(true);
  expect(next.atlas.text).toBe(first.atlas.text);
  expect(restoreInputs(next)).toBe(false);
  expect((await layoutInputs(list,'other'))?.library.text).toBe(library);
});

it('sends inputs only for capable generate requests and retries an evicted cache once',async()=>{
  const {requestDshCompletion}=await import('./dsh');
  const {settings,newChannel}=await import('@/state/settings');
  const {vi}=await import('vitest');
  const channel={...newChannel(),name:'DSH',model:'dsh-default',url:'http://127.0.0.1:43121/clients/baibaohui/v1'};
  const context={chatMetadata:{},name2:'Story',getCurrentChatId:()=> 'test-story',getRequestHeaders:()=>({}),saveMetadataDebounced(){}};
  const messages:ChatMsg[]=[{role:'system',purpose:'contract',content:'contract'}];
  const canvas={width:1024,height:1536};
  const sel=createLayoutSelection({chatMetadata:{}},{...mangaDefaults(),enabled:true,custom:[{id:'a',canvas,
    portrait:[{position:'one',slots:{F:[-768,-512,768,512]}}]}]},{portrait:canvas,landscape:null},'portrait');
  const source='下雨。 ⟦P1⟧', library='【角色固定外貌库】[system-maintained; currently empty]';
  setLayoutSelectionMessage(messages,sel);
  messages.push({role:'user',content:library+'\n'+source});
  bindLayoutInputs(messages,sel,source,library,{minImages:0,maxImages:3});
  const calls:import('./client').DshSessionRequest[]=[];
  let enabled=false;
  const previous=settings.autoTag.dshRuleSource;
  try {
    settings.autoTag.dshRuleSource='skill';
    vi.stubGlobal('window',{SillyTavern:{getContext:()=>context}});
    vi.stubGlobal('fetch',async(url:string,init:RequestInit)=>{
      if (url.endsWith('/capabilities')) return Response.json({
        skill_updates:{mode:'per-request',toggle:'skill_enabled',retry:'frozen-version'},
        client_endpoints:[{id:'baibaohui',skillId:'moss-layout-spec'}],
        ...(enabled?{layout_inputs:{supported:true,version:1}}:{})});
      const req=JSON.parse(JSON.parse(String(init.body)).custom_include_body).dsh_session;
      calls.push(req);
      if (req.layout_inputs && !req.layout_inputs.atlas.text)
        return Response.json({error:{code:'layout_inputs_required',message:'missing'}},{status:409});
      return Response.json({dsh_session:{session_id:'demo',skill_id:req.skill_id},choices:[{message:{content:'ok'}}]});
    });
    const send=()=>requestDshCompletion(channel,messages,context as unknown as import('@/st/context').STContext,
      {protocolKey:'manga',bridgeManaged:true,target:{floor:1,swipe_id:0,revision:'rev'}});
    await send();
    expect(calls.every(c=>!c.layout_inputs)).toBe(true);
    enabled=true;
    await send();
    await send();
    const rows=calls.filter(c=>c.layout_inputs);
    expect(rows).toHaveLength(3);
    expect(rows[0].layout_inputs?.source).toBe(source);
    expect(rows[1].layout_inputs?.atlas.text).toBeUndefined();
    expect(rows[2].request_id).toBe(rows[1].request_id);
    expect(rows[2].layout_inputs?.atlas.text).toBe(rows[0].layout_inputs?.atlas.text);
    expect(calls.filter(c=>c.action!=='generate').every(c=>!c.layout_inputs)).toBe(true);
  } finally {
    settings.autoTag.dshRuleSource=previous;
    vi.unstubAllGlobals();
  }
});
