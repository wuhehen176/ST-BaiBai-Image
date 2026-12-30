<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import Card from './Card.vue';
import type { createPanelWindow } from './panelWindow';
import { imagePanel, panelSeq } from './panelSlots';
import { historyEntries, latestStaleEntry, promptHash, readStore } from './storage';
import { getContext } from '@/st/context';
import { parseImageTagContent } from '@/st/imageTagRegex';

const props = defineProps<{
  viewport: ReturnType<typeof createPanelWindow>;
  chatId: string;
  floor: number;
  swipeId: number;
  index: number;
  tag: string;
}>();
const host = ref<HTMLElement>();
const active = ref(false);
const ratio = ref('');
let stop: (() => void) | undefined;
onMounted(() => {
  const el = host.value!;
  stop = props.viewport.observe(el, visible => {
    if (active.value === visible) return;
    if (!visible && el.offsetHeight) ratio.value = el.offsetWidth + ' / ' + el.offsetHeight;
    active.value = visible;
  });
});
onBeforeUnmount(() => stop?.());

// Avoid keeping parsed prompts and image history for offscreen slots.
const card = computed(() => {
  if (!active.value) return;
  void imagePanel.revision;
  const { chatId, floor, swipeId, index, tag } = props;
  const ctx = getContext();
  const message = ctx?.chat[floor];
  if (!message || ctx?.getCurrentChatId() !== chatId) return;
  const store = readStore(message);
  const seq = panelSeq(index);
  const hash = promptHash(tag);
  const { tag: prompt, ...content } = parseImageTagContent(tag);
  const history = historyEntries(store, swipeId, hash, seq);
  return {
    ...content, chatId, messageId: floor, swipeId, seq, prompt, tag, history,
    staleEntry: history.length ? null : latestStaleEntry(store, swipeId, hash, seq),
  };
});
</script>

<template>
  <div ref="host" class="panel-window" :style="{ '--slot-ratio': ratio || (tag.includes('<size>landscape</size>') ? '3 / 2' : '2 / 3') }">
    <Card v-if="card" v-bind="card" :panel-pages="viewport.pages" />
    <div v-else class="panel-placeholder" aria-hidden="true" />
  </div>
</template>

<style scoped>
.panel-placeholder { aspect-ratio: var(--slot-ratio); }
.panel-window :deep(.bbi-figure__img) { aspect-ratio: auto var(--slot-ratio); }
/* A capped fit-content stage has no intrinsic width until a lazy image loads. */
@media (max-width: 640px) {
  .panel-window :deep(.bbi-figure[data-capped='1'] .bbi-figure__stage[data-placeholder='']),
  .panel-window :deep(.bbi-figure[data-capped='1'] .bbi-figure__img) {
    width: 100%;
    object-fit: contain;
  }
}
</style>
