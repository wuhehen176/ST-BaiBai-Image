import { computed } from 'vue';
import { settings, activeComfyPreset, effectiveComfyConn } from '@/state/settings';
import { parseSize, pickSize } from '@/backends/size';
import { matchingLayouts } from '@/autoTag/layoutCooldown';
import { orientationOf, orderMangaLayouts, resolveLayouts, type MangaSettings, type MangaOrientation } from '@/manga/layouts';

const ORIENTATIONS: MangaOrientation[] = ['portrait', 'landscape'];
interface Row {
  id: string;
  label: string;
  usage: string;
  portrait: number;
  landscape: number;
  custom: boolean;
  sizes: string[];
  disabled: boolean;
}

/** 管理列表要看全部版式(含停用),所以传一份 disabled 为空的探针设置进 resolveLayouts。 */
export const rows = computed<Row[]>(() => {
  const probe: MangaSettings = { ...settings.manga, disabled: [] };
  const byId = new Map<string, Row>();
  const order: string[] = [];
  for (const orientation of ORIENTATIONS) {
    for (const layout of resolveLayouts(probe, orientation)) {
      if (!byId.has(layout.id)) {
        byId.set(layout.id, {
          id: layout.id,
          label: layout.label,
          usage: layout.usage ?? '',
          sizes: [],
          portrait: 0,
          landscape: 0,
          custom: settings.manga.custom.some(entry => entry.id === layout.id),
          disabled: false,
        });
        order.push(layout.id);
      }
      const row = byId.get(layout.id)!;
      row.sizes.push(layout.canvas.width + '×' + layout.canvas.height);
      if (orientation === 'portrait') row.portrait = layout.panels.length;
      else row.landscape = layout.panels.length;
    }
  }
  return orderMangaLayouts(order.map(id => ({ ...byId.get(id)!, disabled: settings.manga.disabled.includes(id) })), settings.manga.order);
});

export const enabledCount = computed(() => rows.value.filter(row => !row.disabled).length);
export const workflowMatch = computed(() => {
  const conn = effectiveComfyConn();
  const lock = activeComfyPreset().orientationLock;
  const sizes = { portrait: parseSize(pickSize(conn, 'portrait')), landscape: parseSize(pickSize(conn, 'landscape')) };
  const layouts = matchingLayouts(settings.manga, sizes, lock === 'auto' ? null : lock);
  const canvas = ORIENTATIONS.filter(dir => lock === 'auto' || lock === dir).map(dir => {
    const size = sizes[dir];
    return size ? size.width + '×' + size.height : '尺寸无效';
  }).join(' / ');
  const matched = Object.values(layouts).flat();
  const idsFor = (direction: MangaOrientation) => new Set(matched
    .filter(item => orientationOf(item.canvas.width, item.canvas.height) === direction)
    .map(item => item.id));
  return {
    canvas,
    ids: new Set(matched.map(item => item.id)),
    portrait: idsFor('portrait'),
    landscape: idsFor('landscape'),
  };
});
