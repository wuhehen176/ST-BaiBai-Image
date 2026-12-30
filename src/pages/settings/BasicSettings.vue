<script setup lang="ts">
import BbiSelect from '@/components/BbiSelect.vue';
import Collapsible from '@/components/Collapsible.vue';
import PanelModeControls from '@/pages/settings/PanelModeControls.vue';
import {
  BACKENDS,
  IMAGE_DISPLAY_SIZES,
  settings,
  type BackendId,
  type ImageDisplaySize,
} from '@/state/settings';
import {
  ORB_SHAPES,
  THEMES,
  ui,
  type NavPosition,
  type OrbShape,
  type ThemeName,
} from '@/state/ui';
import { computed } from 'vue';
const NAV_OPTIONS: { value: NavPosition; label: string }[] = [
  { value: 'auto', label: '自动' },
  { value: 'top', label: '顶部' },
  { value: 'bottom', label: '底部' },
];

// 出图后端可选项:与渠道页页签同口径,藏掉未开放的 webui
const BACKEND_OPTIONS = BACKENDS.filter(b => b.value !== 'webui');
/* —— 自绘下拉(BbiSelect)的 v-model 适配:组件按 string 收发,这里收窄回具体联合类型 —— */
const themeSel = computed<string>({
  get: () => ui.theme,
  set: v => (ui.theme = v as ThemeName),
});
const navSel = computed<string>({
  get: () => ui.navPosition,
  set: v => (ui.navPosition = v as NavPosition),
});
// 楼层卡片主题不再提供设置项:卡片无边框化后恒跟随 ST 主题。
// settings.ui.cardTheme 字段与 hydrate 读取保留(旧用户已改的值继续生效,无害)。
const orbShapeSel = computed<string>({
  get: () => ui.orbShape,
  set: v => (ui.orbShape = v as OrbShape),
});
const backendSel = computed<string>({
  get: () => settings.defaultBackend,
  set: v => (settings.defaultBackend = v as BackendId),
});
const imageDisplaySel = computed<string>({
  get: () => settings.ui.imageDisplaySize,
  set: v => (settings.ui.imageDisplaySize = v as ImageDisplaySize),
});
const IMAGE_DISPLAY_OPTIONS = IMAGE_DISPLAY_SIZES.map(o => ({ value: o.value, label: o.label }));

const summary = computed(() => [
  BACKEND_OPTIONS.find(b => b.value === backendSel.value)?.label,
  settings.ui.floatingImagePanel ? '悬浮看图' : '正文插图',
  settings.storage.saveAsJpeg ? 'JPG' : '原格式',
].join(' · '));

</script>

<template>
  <Collapsible title="基本与显示" :summary="summary" :open="false">
    <div class="bbi-select-row">
      <span class="bbi-field-label">出图后端</span>
      <BbiSelect v-model="backendSel" :options="BACKEND_OPTIONS" aria-label="出图后端" />
    </div>

    <label class="bbi-switch-row">
      <span class="bbi-field-label">新图保存为 JPG</span>
      <input v-model="settings.storage.saveAsJpeg" type="checkbox" class="bbi-checkbox" />
    </label>
    <p class="bbi-field-hint">
      体积约为 PNG 的一到两成;代价是图片不再内嵌生成参数(提示词与种子仍留在聊天记录里)。
    </p>

    <PanelModeControls />
    <Collapsible title="阅读与显示" :open="false">
      <label class="bbi-switch-row">
        <span class="bbi-field-label">楼层图片默认折叠</span>
        <input v-model="settings.ui.autoCollapseImages" type="checkbox" class="bbi-checkbox" />
      </label>
      <p class="bbi-field-hint">
        开启后图片默认收成一条细条,点击才展开,适合在外面玩时防窥。在卡片上手动展开/折叠过的以手动状态为准(刷新页面后重置)。
      </p>

      <div class="bbi-select-row">
        <span class="bbi-field-label">楼层图片显示大小</span>
        <BbiSelect v-model="imageDisplaySel" :options="IMAGE_DISPLAY_OPTIONS" aria-label="楼层图片显示大小" />
      </div>
      <p class="bbi-field-hint">
        只管图片在聊天里显示多大,主要针对电脑宽屏;不改出图分辨率与横竖,也不改图片文件本身。
        手机等窄屏本来就由宽度限住,基本不受影响。「铺满楼层宽度」即旧版效果。
      </p>

      <!-- 悬浮球外观:配置项多,开启后才收进小分组 -->
      <Collapsible v-if="ui.showOrb || settings.ui.floatingImagePanel" title="悬浮球外观" :open="false">
        <div class="bbi-select-row">
          <span class="bbi-field-label">形状</span>
          <BbiSelect v-model="orbShapeSel" :options="ORB_SHAPES" aria-label="悬浮球形状" />
        </div>

        <div class="bbi-field">
          <div class="bbi-field-head">
            <span class="bbi-field-label">大小</span>
            <span class="bbi-field-value">{{ ui.orbSize }}px</span>
          </div>
          <input class="bbi-range" type="range" min="32" max="80" step="1" v-model.number="ui.orbSize" />
        </div>

        <div class="bbi-field">
          <div class="bbi-field-head">
            <span class="bbi-field-label">静止透明度</span>
            <span class="bbi-field-value">{{ ui.orbOpacity }}%</span>
          </div>
          <input class="bbi-range" type="range" min="20" max="100" step="1" v-model.number="ui.orbOpacity" />
          <p class="bbi-field-hint">悬浮球静止时的不透明度;唤起 / 拖动时一律全显。</p>
        </div>

        <div class="bbi-field">
          <div class="bbi-field-head">
            <span class="bbi-field-label">自定义图标</span>
          </div>
          <input class="bbi-input" type="text" v-model="ui.orbImage" placeholder="ST 服务器图片路径" spellcheck="false" />
          <p class="bbi-field-hint">留空用默认画笔图标。</p>
        </div>
      </Collapsible>
    </Collapsible>
    <Collapsible title="界面偏好" :open="false">
      <div class="bbi-select-row">
        <span class="bbi-field-label">主题</span>
        <BbiSelect v-model="themeSel" :options="THEMES" aria-label="主题" />
      </div>

      <div class="bbi-select-row">
        <span class="bbi-field-label">导航位置</span>
        <BbiSelect v-model="navSel" :options="NAV_OPTIONS" aria-label="导航位置" />
      </div>

      <label class="bbi-switch-row">
        <span class="bbi-field-label">移动端点当前页导航关窗</span>
        <input v-model="ui.navTapClose" type="checkbox" class="bbi-checkbox" />
      </label>
      <p class="bbi-field-hint">移动端再点一下当前所在页的导航按钮即可关闭整个窗口,省得去够右上角的 ×。怕误触可关。</p>

      <label class="bbi-switch-row">
        <span class="bbi-field-label">在 ST 顶栏显示按钮</span>
        <input v-model="ui.showTopBar" type="checkbox" class="bbi-checkbox" />
      </label>
      <p class="bbi-field-hint">在酒馆顶部导航栏加一个快速打开柏宝绘的按钮。左下角魔杖入口照旧保留。</p>
    </Collapsible>
  </Collapsible>
</template>
