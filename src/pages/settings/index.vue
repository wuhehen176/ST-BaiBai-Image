<script setup lang="ts">
import Collapsible from '@/components/Collapsible.vue';
import MangaSection from '@/pages/settings/MangaSection.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import Icon from '@/components/Icon.vue';
import { checkForUpdate, performUpdate, updateState } from '@/update';
import { computed, onMounted, ref } from 'vue';
import { settings } from '@/state/settings';
import BasicSettings from './BasicSettings.vue';
import ApiSettings from './ApiSettings.vue';
import AutoTagSettings from './AutoTagSettings.vue';
import ContextSettings from './ContextSettings.vue';
import PromptSettings from './PromptSettings.vue';
import { enabledCount, workflowMatch } from './layoutLibrary';
import { skillActive } from './modeSummary';

const mangaSummary = computed(() => {
  if (!settings.manga.enabled) return '已关闭';
  if (settings.defaultBackend !== 'comfyui') return '切换到 ComfyUI 后生效';
  const mode = settings.manga.singleImageMode ? '单图模式' : '漫画版式';
  return mode + ' · 已启用 ' + enabledCount.value + ' 套 · 匹配 ' + workflowMatch.value.ids.size + ' 套';
});

const updateConfirmOpen = ref(false);
onMounted(() => void checkForUpdate(true));

function openUpdateConfirm() {
  if (updateState.available) updateConfirmOpen.value = true;
}

async function confirmUpdate() {
  updateConfirmOpen.value = false;
  const toastr = (globalThis as Record<string, any>).toastr;
  try {
    await performUpdate();
    toastr?.success?.('更新成功,正在刷新页面…', '柏宝绘');
  } catch (error) {
    toastr?.error?.(`更新失败:${error instanceof Error ? error.message : String(error)}`, '柏宝绘');
  }
}
</script>

<template>
  <section class="bbi-page">
    <!-- 标题行右端显示版本号;有更新时旁边出现更新按钮。 -->
    <div class="bbi-page-head">
      <h2 class="bbi-title bbi-title-sub">设置</h2>
      <div class="bbi-ver-row">
        <button
          class="bbi-ver"
          type="button"
          :disabled="updateState.checking"
          :title="updateState.checking ? '正在检查更新' : '点击检查更新'"
          @click="checkForUpdate(true)"
        >
          v{{ updateState.current || '—' }}
        </button>
        <button
          v-if="updateState.available"
          class="bbi-btn bbi-btn-primary bbi-btn-sm"
          type="button"
          :disabled="updateState.updating"
          :title="`更新到 v${updateState.latest}`"
          @click="openUpdateConfirm"
        >
          {{ updateState.updating ? '更新中…' : '更新' }}
        </button>
      </div>
    </div>
    <hr class="bbi-rule" />

    <!-- 总开关:整个插件的主控。全页唯一的大号滑动开关,与下方各项的小复选框拉开层级。 -->
    <div class="bbi-master" :class="{ 'is-off': !settings.enabled }">
      <span class="bbi-master-title">启用柏宝绘</span>
      <button
        type="button"
        role="switch"
        class="bbi-toggle"
        :class="{ 'is-on': settings.enabled }"
        :aria-checked="settings.enabled"
        :title="settings.enabled ? '点击停用' : '点击启用'"
        @click="settings.enabled = !settings.enabled"
      >
        <span class="bbi-toggle-knob"></span>
      </button>
    </div>

    <div class="bbi-sections">
      <!-- 基本设置:主题 / 导航 / 入口 / 悬浮球等界面项,置于首位 -->
      <BasicSettings />
      <ApiSettings />
      <AutoTagSettings />
      <Collapsible title="漫画 Layout" :summary="mangaSummary" :open="false">
        <MangaSection :skill-active="skillActive" />
      </Collapsible>
      <ContextSettings />
      <PromptSettings />
    </div>
    <ConfirmDialog
      v-model:open="updateConfirmOpen"
      title="发现新版本"
      confirm-text="更新并刷新"
      busy-text="更新中…"
      :busy="updateState.updating"
      @confirm="confirmUpdate"
    >
      当前版本 v{{ updateState.current || '—' }},最新版本 v{{ updateState.latest }}。<br />
      现在更新吗?更新完成后会自动刷新页面生效。
    </ConfirmDialog>
  </section>
</template>

<style scoped>
.bbi-ver-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

/* —— 版本标签:实心强调底 + 反白字,点击可重新检查 —— */
.bbi-ver {
  border: 0;
  padding: 7px 12px;
  border-radius: var(--bbi-radius-pill);
  background: var(--bbi-accent);
  color: var(--bbi-accent-ink);
  cursor: pointer;
  font-family: var(--bbi-font-mono);
  font-size: 14px;
  font-weight: 600;
  line-height: 1;
}
.bbi-ver:disabled {
  cursor: wait;
  opacity: 0.7;
}

/* —— 总开关主控卡 —— */
/* 左缘一道强调色竖脊;停用时整卡褪色、竖脊转灰,状态一眼可辨 */
.bbi-master {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-bottom: 16px;
  padding: 12px 0 18px;
  border-bottom: 1px solid var(--bbi-line);
  transition: opacity var(--bbi-dur) var(--bbi-ease);
}
.bbi-master.is-off .bbi-master-title {
  opacity: 0.7;
}
.bbi-master-title {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--bbi-ink);
}

/* —— 滑动开关:全页仅总开关一处使用 —— */
.bbi-toggle {
  flex: 0 0 auto;
  position: relative;
  width: 46px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: var(--bbi-radius-pill);
  background: var(--bbi-line-strong);
  cursor: pointer;
  transition: background var(--bbi-dur) var(--bbi-ease);
}
.bbi-toggle.is-on {
  background: var(--bbi-accent);
}
.bbi-toggle:focus-visible {
  outline: 2px solid var(--bbi-accent);
  outline-offset: 2px;
}
.bbi-toggle-knob {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--bbi-surface);
  box-shadow: 0 1px 3px oklch(0 0 0 / 0.25);
  transition: transform var(--bbi-dur) var(--bbi-ease);
}
.bbi-toggle.is-on .bbi-toggle-knob {
  transform: translateX(20px);
}

</style>
