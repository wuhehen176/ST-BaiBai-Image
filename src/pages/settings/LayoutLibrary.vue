<script setup lang="ts">
import { computed, ref } from 'vue';
import { settings } from '@/state/settings';
import { useRowDrag } from '@/components/useRowDrag';
import { rows, enabledCount, workflowMatch } from './layoutLibrary';

defineEmits<{ toggle: [id: string]; create: []; newJson: [] }>();
const query = ref('');
const direction = ref<'portrait' | 'landscape' | ''>('');
const enabledOnly = ref(false);
const matchedOnly = ref(false);
const expanded = ref(new Set<string>());
const visible = computed(() => {
  const search = query.value.trim().toLowerCase();
  const matches = matchedOnly.value ? workflowMatch.value[direction.value || 'ids'] : null;
  return rows.value.filter(row =>
    (!search || (row.id + ' ' + row.label).toLowerCase().includes(search)) &&
    (!direction.value || row[direction.value]) &&
    (!enabledOnly.value || !row.disabled) &&
    (!matches || matches.has(row.id)));
});
function toggleAll(event: Event) {
  const ids = new Set(rows.value.map(row => row.id));
  const disabled = settings.manga.disabled;
  settings.manga.disabled = (event.target as HTMLInputElement).checked
    ? disabled.filter(id => !ids.has(id)) : [...new Set([...disabled, ...ids])];
}
function move(from: number, to: number) {
  const ids = visible.value.map(row => row.id);
  if (from < 0 || to < 0 || from >= ids.length || to >= ids.length || from === to) return;
  const selected = new Set(ids);
  ids.splice(to, 0, ids.splice(from, 1)[0]);
  let i = 0;
  settings.manga.order = rows.value.map(row => selected.has(row.id) ? ids[i++] : row.id);
}
const { dragging, start } = useRowDrag<string>('.layout-list', '.layout-row',
  id => visible.value.findIndex(row => row.id === id), move);
</script>

<template>
  <section class="library" aria-label="版式清单">
    <div class="tools">
      <strong>版式清单</strong>
      <label><input type="checkbox" class="bbi-checkbox" :disabled="!rows.length"
          :checked="!!rows.length && enabledCount === rows.length"
        :indeterminate="enabledCount > 0 && enabledCount < rows.length" @change="toggleAll" />
      全部启用（{{ enabledCount }}/{{ rows.length }}）</label>
      <button type="button" class="bbi-btn bbi-btn-sm" @click="$emit('create')">新建版式</button>
    </div>
    <details>
      <summary>批量管理与导入导出</summary>
      <div class="tools">
        <button type="button" class="bbi-btn bbi-btn-sm" @click="$emit('newJson')">新建 JSON 版式</button>
        <slot name="batch" />
      </div>
    </details>
    <slot name="status" />
    <div class="tools filters">
      <input class="bbi-input search" type="search" v-model="query" placeholder="搜索名称或 ID" aria-label="搜索版式" />
      <select class="bbi-input direction" v-model="direction" aria-label="筛选方向">
        <option value="">全部方向</option><option value="portrait">竖版</option><option value="landscape">横版</option>
      </select>
      <label><input class="bbi-checkbox" type="checkbox" v-model="enabledOnly" />仅启用</label>
      <label><input class="bbi-checkbox" type="checkbox" v-model="matchedOnly" />仅匹配</label>
    </div>
    <small :class="{ warn: !workflowMatch.ids.size }">
      ComfyUI {{ workflowMatch.canvas }} · 冷却前匹配 {{ workflowMatch.ids.size }} 套
      <template v-if="!workflowMatch.ids.size">，请检查尺寸、方向锁和{{ settings.manga.singleImageMode ? '全页单格' : '' }}版式启用状态。</template>
    </small>
    <div class="layout-list">
      <div v-for="(row,i) in visible" :key="row.id" class="layout-row" :class="{ dragging: dragging === row.id }">
        <div class="head">
          <button type="button" class="bbi-btn bbi-btn-sm grip" :aria-label="'拖动或用方向键排序 ' + row.id"
          @pointerdown="start($event,row.id)" @keydown.up.prevent="move(i,i-1)" @keydown.down.prevent="move(i,i+1)">⠿</button>
          <input type="checkbox" class="bbi-checkbox" :aria-label="'启用 ' + row.id" :checked="!row.disabled" @change="$emit('toggle',row.id)" />
          <button type="button" class="toggle" :aria-expanded="expanded.has(row.id)"
            @click="expanded.has(row.id) ? expanded.delete(row.id) : expanded.add(row.id)">
            <span><code>{{ row.id }}</code> {{ row.label }}</span>
            <small>{{ row.portrait ? '竖' + row.portrait + '格 ' : '' }}{{ row.landscape ? '横' + row.landscape + '格 ' : '' }}{{ row.sizes.join(' / ') }}{{ row.custom ? ' · 自定义' : '' }}</small>
            <span class="arrow">{{ expanded.has(row.id) ? '▾' : '▸' }}</span>
          </button>
        </div>
        <div v-if="expanded.has(row.id)" class="edit"><slot :row="row" /></div>
      </div>
      <small v-if="!visible.length">没有符合条件的版式。</small>
    </div>
  </section>
</template>

<style scoped>
.library,.edit { display:flex; flex-direction:column; gap:10px; min-width:0; }
.tools,.head,.tools label { display:flex; align-items:center; gap:8px; }
.tools { flex-wrap:wrap; }
.tools label,summary { font-size:14px; cursor:pointer; }
summary { padding:6px 0; }
.search { flex:1 1 145px; min-width:0; }
.direction { width:auto; }
.layout-row { border-bottom:1px solid var(--bbi-line); }
.dragging { background:var(--bbi-surface-2); }
.grip { touch-action:none; cursor:grab; padding:5px 8px; }
.toggle { display:grid; grid-template-columns:1fr auto auto; align-items:center; gap:6px; flex:1; min-width:0; padding:12px 0; border:0; background:none; cursor:pointer; color:inherit; font:inherit; font-size:14px; text-align:left; overflow-wrap:anywhere; }
.toggle:hover,.arrow { color:var(--bbi-accent); }
small { font-size:12px; color:var(--bbi-ink-muted); }
.warn { color:var(--bbi-danger); }
.edit { padding:4px 0 12px; }
@media(max-width:700px) {
  .filters { display:grid; grid-template-columns:minmax(0,1fr) auto; }
  .filters label { min-height:32px; }
  .grip { min-width:32px; min-height:38px; }
  .toggle { grid-template-columns:1fr auto; gap:3px; }
  .arrow { grid-column:2; grid-row:1/3; }
  .toggle small { grid-column:1; }
}
</style>
