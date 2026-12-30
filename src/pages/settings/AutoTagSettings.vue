<script setup lang="ts">
import Collapsible from '@/components/Collapsible.vue';
import { computed } from 'vue';
import { settings } from '@/state/settings';
import { mangaActive, ruleSource } from './modeSummary';
const summary = computed(() => {
  const tag = settings.autoTag;
  const mode = tag.enabled ? (tag.autoGenerate ? '自动出图' : '仅生成 tag') : '已关闭';
  return mode + ' · 每楼 ' + tag.minImages + '–' + tag.maxImages + ' 张';
});
function normalizeAutoTagNumbers(changed?: 'minImages' | 'maxImages' | Event) {
  settings.autoTag.contextMessages = Math.max(1, Math.floor(Number(settings.autoTag.contextMessages) || 1));
  let minImages = Math.max(0, Math.floor(Number(settings.autoTag.minImages) || 0));
  let maxImages = Math.max(1, Math.floor(Number(settings.autoTag.maxImages) || 1));
  // 用户抬高下限时顺带抬高上限;用户压低上限时顺带压低下限。
  // 这样正在编辑的那一格始终保留用户意图,不会出现 min > max 的瞬时脏配置。
  if (changed === 'minImages') maxImages = Math.max(maxImages, minImages);
  else minImages = Math.min(minImages, maxImages);
  settings.autoTag.minImages = minImages;
  settings.autoTag.maxImages = maxImages;
  settings.autoTag.retryCount = Math.min(5, Math.max(0, Math.floor(Number(settings.autoTag.retryCount) || 0)));
}

</script>

<template>
  <Collapsible title="自动配图" :summary="summary" :open="false">
    <p class="bbi-field-hint">{{ mangaActive ? (settings.manga.singleImageMode ? '漫画单图' : '漫画版式') : '普通插画' }} · {{ ruleSource }} · {{ settings.ui.floatingImagePanel ? '悬浮看图' : '正文插图' }}</p>
    <label class="bbi-switch-row">
      <span class="bbi-field-label">自动生成 tag</span>
      <input v-model="settings.autoTag.enabled" type="checkbox" class="bbi-checkbox" />
    </label>
    <p class="bbi-field-hint">AI 正文生成后自动判断该楼是否需要插图,需要就写入生图 tag。</p>

    <label class="bbi-switch-row">
      <span class="bbi-field-label">自动生成图片</span>
      <input v-model="settings.autoTag.autoGenerate" type="checkbox" class="bbi-checkbox" />
    </label>
    <p class="bbi-field-hint">写入 tag 后立即按当前出图渠道自动出图;关闭则只写 tag,在卡片上手动生成。</p>

    <label class="bbi-num-row">
      <span class="bbi-field-label">单楼最少图片数</span>
      <input
        v-model.number="settings.autoTag.minImages"
        class="bbi-input bbi-num"
        type="number"
        min="0"
        :max="settings.autoTag.maxImages"
        step="1"
        @change="normalizeAutoTagNumbers('minImages')"
      />
    </label>

    <label class="bbi-num-row">
      <span class="bbi-field-label">单楼最多图片数</span>
      <input
        v-model.number="settings.autoTag.maxImages"
        class="bbi-input bbi-num"
        type="number"
        :min="Math.max(1, settings.autoTag.minImages)"
        step="1"
        @change="normalizeAutoTagNumbers('maxImages')"
      />
    </label>
    <p class="bbi-field-hint">最少设为 0 时允许不出图;最多数量始终受插件硬限制。</p>

    <Collapsible title="上下文与重试" :open="false">
      <label class="bbi-num-row">
        <span class="bbi-field-label">携带最近 AI 楼数</span>
        <input
          v-model.number="settings.autoTag.contextMessages"
          class="bbi-input bbi-num"
          type="number"
          min="1"
          step="1"
          @change="normalizeAutoTagNumbers"
        />
      </label>
      <p class="bbi-field-hint">按 AI 故事楼计数,中间的 user 楼一并携带。</p>

      <label class="bbi-num-row">
        <span class="bbi-field-label">失败自动重试次数</span>
        <input
          v-model.number="settings.autoTag.retryCount"
          class="bbi-input bbi-num"
          type="number"
          min="0"
          max="5"
          step="1"
          @change="normalizeAutoTagNumbers"
        />
      </label>
      <p class="bbi-field-hint">副 API 请求失败或返回无法解析时自动重试；0 = 不重试，最多 5 次。</p>
    </Collapsible>
  </Collapsible>
</template>
