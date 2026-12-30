import { expect, it } from 'vitest';
import { buildMangaCatalog, mangaDefaults, resolveLayouts } from './layouts';
import { expandCatalog } from './slotDictionary.fixture';

for (const visual of [true,false]) {
  it('retains every original panel, in order, in '+(visual?'visual':'text')+' catalogs',()=>{
    const settings=mangaDefaults();
    const portrait=resolveLayouts(settings,'portrait');
    const landscape=resolveLayouts(settings,'landscape');
    const layouts={portrait,landscape};
    const before=JSON.stringify(layouts);
    const notes='Custom note: ；槽位 F C S\nSecond paragraph';
    const catalog=buildMangaCatalog(layouts,notes,visual);
    const expanded=expandCatalog(catalog);
    expect(catalog).toContain('【槽位字典 v8.2】');
    expect(catalog).toContain(notes);
    expect(catalog.length).toBeLessThan(expanded.length);
    const panels=(text:string)=>text.split('\n').filter(line=>/^  \d+.*；槽位 /.test(line));
    const expected:string[]=[];
    for (const dir of ['portrait','landscape'] as const) {
      for (const layout of layouts[dir]) {
        const single=buildMangaCatalog({portrait:[],landscape:[],[dir]:[layout]},'',visual);
        expected.push(...panels(expandCatalog(single)));
      }
    }
    expect(panels(expanded)).toEqual(expected);
    expect(expected).toHaveLength([...portrait,...landscape].reduce((n,l)=>n+l.panels.length,0));
    expect(JSON.stringify(layouts)).toBe(before);
  });
}

it('keeps different ordered slot keys, exceptions and local geometry distinct',()=>{
  const [base]=resolveLayouts(mangaDefaults(),'portrait');
  const panel=base.panels[0];
  const reversed=Object.fromEntries(Object.entries(panel.slots).reverse());
  const changed={...panel,slots:reversed,slotNotes:{F:'local note'}};
  const panels=[...Array(10).fill(panel),changed];
  const catalog=buildMangaCatalog({portrait:[{...base,panels}],landscape:[]});
  expect(catalog.match(/；槽位 @S1/g)).toHaveLength(10);
  expect(catalog).toContain('local note');
  expect(catalog).toContain('；槽位 '+Object.keys(reversed).filter(k=>k!=='X').join(' '));
  expect(buildMangaCatalog({portrait:[base],landscape:[]})).not.toContain('【槽位字典');
});
