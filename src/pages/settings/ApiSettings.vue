<script setup lang="ts">
import BbiSelect from '@/components/BbiSelect.vue';
import BbiTextarea from '@/components/BbiTextarea.vue';
import Collapsible from '@/components/Collapsible.vue';
import Icon from '@/components/Icon.vue';
import {
  DEFAULT_DSH_SKILL_REQUEST,
  getTagGenChannel,
  settings,
} from '@/state/settings';
import { computed, ref } from 'vue';
import ChannelEditor from './ChannelEditor.vue';
import { showDshOptions, ruleSource } from './modeSummary';
const editor = ref<InstanceType<typeof ChannelEditor>>();
const summary = computed(() => {
  const channel = getTagGenChannel();
  return channel ? [channel.name || '未命名渠道', channel.model, showDshOptions.value ? ruleSource.value : ''].filter(Boolean).join(' · ') : '跟随主 API';
});
const dshSkillEnabled = computed({
  get: () => settings.autoTag.dshRuleSource === 'skill',
  set: (enabled: boolean) => { settings.autoTag.dshRuleSource = enabled ? 'skill' : 'plugin'; },
});
const dshSkillRequest = computed({
  get: () => settings.autoTag.dshSkillRequest ?? DEFAULT_DSH_SKILL_REQUEST,
  set: (text: string) => { settings.autoTag.dshSkillRequest = text; },
});

// 副 API「生成 tag 使用」:空串 = 跟随主 API,其余为渠道 id。
// 渠道增删改名要实时反映到选项里,故用 computed 而非静态常量。
const tagGenSel = computed<string>({
  get: () => settings.assignments.tagGen,
  set: v => (settings.assignments.tagGen = v),
});
const TAG_GEN_OPTIONS = computed(() => [
  { value: '', label: '跟随主 API' },
  ...settings.channels.map(c => ({ value: c.id, label: c.name || '未命名渠道' })),
]);

</script>

<template>
  <Collapsible title="副 API 与渠道" :summary="summary" :open="false">
    <!-- 任务指派:只有一个任务——生成 tag -->
    <div class="bbi-field bbi-assign">
      <div class="bbi-assign-row">
        <span class="bbi-field-label">生成 tag 使用</span>
        <BbiSelect v-model="tagGenSel" :options="TAG_GEN_OPTIONS" aria-label="生成 tag 使用的 API 渠道" />
      </div>
    </div>
    <p class="bbi-field-hint">不指派渠道时跟随主 API:直接借用你主界面当前正在用的 API(聊天补全/文本补全)来生成画图 tag,无需额外配置。想用不同模型再在下方建副渠道指派。渠道列表与柏宝书共享,任一端改动都会自动同步到另一端。</p>

    <template v-if="showDshOptions">
      <p class="bbi-field-hint">会话设置和重建请在 ST-bridge 管理。</p>
      <label class="bbi-switch-row">
        <span class="bbi-field-label">以 USER 消息发送</span>
        <input v-model="settings.autoTag.dshUserMessages" type="checkbox" class="bbi-checkbox" aria-label="以 USER 消息发送" />
      </label>
      <p class="bbi-field-hint">柏宝绘发往 DSH 的消息统一使用 user，便于在会话中查看。</p>
      <label class="bbi-switch-row">
        <span class="bbi-field-label">每轮请求指定 Skill</span>
        <input v-model="dshSkillEnabled" type="checkbox" class="bbi-checkbox" aria-label="每轮请求指定 Skill" />
      </label>
      <p class="bbi-field-hint">仅用于 DSH 漫画 Layout。开启后每轮调用入口绑定的 Skill，关闭后使用插件规范。</p>
      <Collapsible v-if="dshSkillEnabled" title="Skill 请求文案" :open="false">
        <BbiTextarea v-model="dshSkillRequest" :rows="4" :max-rows="12" :placeholder="DEFAULT_DSH_SKILL_REQUEST" aria-label="Skill 请求文案" />
        <p class="bbi-field-hint"><code v-text="'{{skill_id}}'"></code> 自动替换为绑定的 Skill；KEEP 保护自动添加。留空使用默认文案。</p>
        <button type="button" class="bbi-btn bbi-btn-sm" @click="dshSkillRequest=DEFAULT_DSH_SKILL_REQUEST">恢复默认文案</button>
      </Collapsible>
    </template>

    <hr class="bbi-rule" />

    <!-- 渠道:顶部添加按钮 + 紧凑只读列表(点行进弹窗编辑),不再一长列表平铺 -->
    <div class="bbi-channel-bar">
      <span class="bbi-field-label">渠道</span>
      <button class="bbi-btn bbi-btn-primary bbi-btn-sm" type="button" @click="editor?.addChannel()">
        <Icon name="plus" /> 添加渠道
      </button>
    </div>

    <ul v-if="settings.channels.length" class="bbi-channel-list">
      <li v-for="ch in settings.channels" :key="ch.id" class="bbi-channel-item">
        <button class="bbi-channel-open" type="button" @click="editor?.openChannel(ch.id)">
          <span class="bbi-channel-item-name">{{ ch.name || '未命名渠道' }}</span>
          <span class="bbi-channel-item-model">{{ ch.model || '未设模型' }}</span>
        </button>
      </li>
    </ul>
    <p v-else class="bbi-field-hint">还没有渠道。点「添加渠道」配置生成 tag 要用的 API。</p>
  </Collapsible>
  <ChannelEditor ref="editor" />
</template>
<style scoped src="./settingsControls.css"></style>
<style scoped>
.bbi-assign {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.bbi-assign-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
/* 指派下拉:比全局 BbiSelect 更窄小一号,与右侧对齐、不撑满半行(柏宝书同款)。
   BbiSelect 自带 180px 固定宽,这里收窄并放开 max-width 以适应移动端。 */
.bbi-assign-row :deep(.bbi-select-box) {
  width: 160px;
  max-width: 60%;
}
.bbi-assign-row :deep(.bbi-select-trigger) {
  font-size: 12px;
}

/* 渠道:顶部操作条(标签 + 添加按钮) */
/* 渠道:紧凑只读列表,每渠道一行,点行进弹窗编辑 */
.bbi-channel-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.bbi-channel-item {
  display: flex;
  align-items: stretch;
  gap: 8px;
}
/* 行主体:整块可点,左名字右模型 */
.bbi-channel-open {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border: 1px solid var(--bbi-line);
  border-radius: var(--bbi-radius);
  background: var(--bbi-surface-2);
  color: var(--bbi-ink);
  font-family: var(--bbi-font-sans);
  cursor: pointer;
  text-align: left;
  transition: border-color var(--bbi-dur) var(--bbi-ease), background var(--bbi-dur) var(--bbi-ease);
}
.bbi-channel-open:hover {
  border-color: var(--bbi-accent);
  background: var(--bbi-surface);
}
/* 渠道名:完整显示,允许换行,占据剩余空间 */
.bbi-channel-item-name {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 14px;
  font-weight: 600;
  word-break: break-word;
}
/* 模型名:次要信息,过长则截断,不挤占名字 */
.bbi-channel-item-model {
  flex: 0 1 auto;
  min-width: 0;
  font-size: 12px;
  color: var(--bbi-ink-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}


@media (max-width: 640px) {
  .bbi-channel-item-name {
    font-size: 14px;
  }
  .bbi-channel-item-model {
    font-size: 12px;
  }
}
</style>
