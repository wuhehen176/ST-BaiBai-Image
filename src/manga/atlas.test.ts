import { describe, expect, it } from 'vitest';
import { buildLayoutAtlases } from './atlas';
import { buildMangaCatalog, mangaDefaults, mangaPanelReadingOrder, normalizeManga, resolveLayouts, type ResolvedLayout } from './layouts';

const layout=(id:string):ResolvedLayout=>({id,label:id,readingOrder:'',canvas:{width:100,height:200},panels:[
  {position:'panel-9',layer:2,slots:{F:[-100,-50,0,50],S:[-90,-40,-10,40],TR:[-90,0,-60,40]},shapes:{F:[[-50,-100],[50,-80],[50,0],[-50,-20]]}},
  {position:'panel-1',layer:0,slots:{F:[0,-50,100,50],S:[0,-40,90,40]}}
]});
describe('four-layout atlases',()=>{
  it('groups four at a time, separates orientation, retains original panel identity and layer order',()=>{
    const candidates={portrait:['a','b','c','d','e'].map(layout),landscape:[layout('wide')]};
    const before=JSON.stringify(candidates);
    const atlases=buildLayoutAtlases(candidates);
    expect(atlases.map(x=>x.ids)).toEqual([['a','b','c','d'],['e'],['wide']]);
    expect(atlases[0].svg.indexOf('data-panel-frame="2"')).toBeLessThan(atlases[0].svg.indexOf('data-panel-frame="1"'));
    expect(atlases[0].svg).toContain('>TR<');
    expect(atlases[0].svg).not.toContain('>panel 9<');
    expect(JSON.stringify(candidates)).toBe(before);
    candidates.portrait[0].panels[0].shapes!.F[0][0]=-30;
    expect(buildLayoutAtlases(candidates)[0].svg).not.toBe(atlases[0].svg);
    candidates.portrait.push(layout('new'));
    expect(buildLayoutAtlases(candidates)[1].ids).toEqual(['e','new']);
  });
  it('escapes labels, omits compatibility X, and yields no sheet for empty candidates',()=>{
    const item=layout('<script>&"'); item.panels[0].slots.X=[-100,-50,100,50];
    const [atlas]=buildLayoutAtlases({portrait:[item],landscape:[]});
    expect(atlas.svg).toContain('&lt;script&gt;&amp;&quot;');
    expect(atlas.svg).not.toContain('<script>'); expect(atlas.svg).not.toContain('>X<');
    expect(buildLayoutAtlases({portrait:[],landscape:[]})).toEqual([]);
  });
  it('normalizes the toggle without changing saved geometry or restoring deleted slots',()=>{
    const old={...mangaDefaults(),custom:[{id:'custom',portrait:layout('x').panels,canvas:{width:100,height:200}}]};
    const text=normalizeManga(old), image=normalizeManga({...old,catalogMode:'image'});
    expect(text.catalogMode).toBe('text'); expect(image.catalogMode).toBe('image');
    expect(resolveLayouts(image,'portrait').find(x=>x.id==='custom')!.panels).toEqual(old.custom[0].portrait);
  });
  it('keeps both views on one PNG and reduces annotations without removing catalog keys',()=>{
    const item=layout('insets');
    item.panels=[100,20,9].map((width,i)=>{
      const y=-100+i*60;
      const box:[number,number,number,number]=[y,-50,y+55,width-50];
      return {position:String(i),slots:{F:box,S:box,L:box,TR:box,G1:box}};
    });
    const catalog=buildMangaCatalog({portrait:[item],landscape:[]},'',true);
    const [sheet]=buildLayoutAtlases({portrait:[item],landscape:[]});
    const [subject,letters]=sheet.svg.split('data-view="text"');
    expect(subject).toContain('data-view="subject"');
    expect(subject).not.toContain('>TR<');
    expect(letters).not.toContain('>S<');
    expect(subject.match(/>L</g)).toHaveLength(1);
    expect(subject.match(/>S</g)).toHaveLength(2);
    expect(letters.match(/data-slot="TR"/g)).toHaveLength(2);
    expect(letters.match(/>TR</g)).toHaveLength(1);
    for (const view of [subject,letters]) expect(view.match(/data-panel-badge=/g)).toHaveLength(3);
    expect(sheet.svg).not.toContain('>G1<');
    expect(catalog).toContain('G1');
    expect(buildMangaCatalog({portrait:[item],landscape:[]},'',true)).toBe(catalog);
  });
  it('shows saved reading order separately from panel IDs in both views',()=>{
    const item=layout('ordered');item.readingOrder='panel-1 → panel-9';
    expect(mangaPanelReadingOrder(item)).toEqual([1,0]);
    const svg=buildLayoutAtlases({portrait:[item],landscape:[]})[0].svg;
    expect(svg).toContain('读序 2 → 1');
    for (const id of [1,2]) expect(svg.split(`data-panel-badge="${id}"`)).toHaveLength(3);
    item.readingOrder='free-form direction';expect(mangaPanelReadingOrder(item)).toEqual([0,1]);
    item.readingOrder='panel-1 → panel-1';expect(mangaPanelReadingOrder(item)).toEqual([0,1]);
  });
  it('keeps brief geometry and the same reading order in visual catalogs',()=>{
    const item=layout('geometry');item.readingOrder='panel-1 → panel-9';
    const catalog=buildMangaCatalog({portrait:[item],landscape:[]},'',true);
    expect(catalog).toContain('panel读序 2 → 1');
    expect(catalog).toMatch(/1:.*F 位置\[[\d.,]+\]% 宽高比[\d.]+ 面积[\d.]+%；槽位/);
    expect(catalog).toContain('均不保证文字容量');
    expect(catalog).not.toContain('斜四边形轮廓[');
    expect(catalog).not.toContain('排名');
  });
});
