import { describe, expect, it } from 'vitest';
import { expandCatalog } from './slotDictionary.fixture';
import { buildMangaSpec, mangaDefaults, parseCustomLayout, resolveLayouts, type MangaSettings } from './layouts';

function settingsWith(patch: Partial<MangaSettings> = {}): MangaSettings {
  return { ...mangaDefaults(), enabled: true, ...patch };
}

describe('buildMangaSpec', () => {
  it('标题使用启用版式的实际画布尺寸，兼容混合尺寸', () => {
    const landscape = resolveLayouts(settingsWith(), 'landscape');
    const custom = resolveLayouts(settingsWith(), 'portrait').map(layout => ({
      id: layout.id, canvas: { width: 1152, height: 1728 }, portrait: layout.panels,
      landscape: landscape.find(other => other.id === layout.id)!.panels,
    }));
    const spec = buildMangaSpec(settingsWith({ custom }));
    expect(spec).toContain('portrait(1152×1728):');
    expect(spec).toContain('landscape(1728×1152):');
    expect(spec).not.toContain('portrait(1088×1920)');
    const mixed = buildMangaSpec(settingsWith({ custom: [custom[0]] }));
    expect(mixed).toContain('portrait(1152×1728 / 1088×1920):');
  });

  it('清单带格数、槽位与空间比例，不发送原始像素坐标表', () => {
    const spec = buildMangaSpec(settingsWith());
    expect(spec).toContain('balanced_1');
    expect(spec).toContain('main_inset_then_two');
    expect(spec.startsWith('【版式清单与挑选】')).toBe(true);
    expect(spec).toContain('portrait(1088×1920)');
    expect(spec).toContain('landscape(1920×1088)');
    expect(expandCatalog(spec)).toMatch(/1\(single\):[^\n]*槽位 F[^\n]*\bS\b/);
    expect(spec).not.toMatch(/1\(single\):[^\n]*\bX\b/);
    expect(spec).toContain('选择 layout');
    expect(spec).toContain('位置[');
    expect(expandCatalog(spec)).toMatch(/；槽位 [^；\n]*\bC\b/);
    expect(spec).not.toContain('[-924,-504,924,504]');
    // 每行带「用途」引导，读序统一加前缀
    expect(spec).toContain('整页只给一个瞬间；表情或接触点的满页特写');
    expect(spec).toContain('｜读序 上到下，同行左到右');
    expect(spec).toContain('上半一记大画面，下半两个反应或对话');

    // 设置页写的选择说明整段拼在第四节末尾
    const withNotes = buildMangaSpec({ ...mangaDefaults(), enabled: true, selectionNotes: '同一页不要连用两套满格' });
    expect(withNotes.trimEnd().endsWith('同一页不要连用两套满格')).toBe(true);
    expect(spec).not.toContain('同一页不要连用两套满格');
  });

  it('新增版式立即出现在清单里', () => {
    const added = parseCustomLayout(
      JSON.stringify({
        id: 'my_two',
        label: '自制双格',
        portrait: [
          { position: 'top', slots: { F: [-900, -500, -20, 500] } },
          { position: 'bottom', slots: { F: [20, -500, 900, 500] } },
        ],
      }),
    );
    const spec = buildMangaSpec(settingsWith({ custom: [added] }));
    expect(spec).toContain('my_two');
  });
});
