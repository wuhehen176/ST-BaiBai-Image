<script setup lang="ts">
import BbiTextarea from '@/components/BbiTextarea.vue';
import Collapsible from '@/components/Collapsible.vue';
import Icon from '@/components/Icon.vue';
import ModalMask from '@/components/ModalMask.vue';
import {
  DEFAULT_COMFY_SPEC,
  DEFAULT_COMFY_THINKING,
  DEFAULT_JAILBREAK_PROMPT,
  DEFAULT_NAI_V5_SPEC,
  DEFAULT_NAI_V5_THINKING,
  settings,
  type AutoTagPrompts,
} from '@/state/settings';
import { computed, ref } from 'vue';
import { ruleSource } from './modeSummary';
/* —— 自定义提示词(UI 照搬柏宝书):列表只读展示,编辑在弹窗里进行。
   空串 = 回落内置默认;是否已自定义按 trim 非空判定。 —— */
interface TagPromptMeta {
  key: keyof AutoTagPrompts;
  label: string;
  hint: string;
  builtin: string;
  macros: { token: string; desc: string }[];
}

// 规范与思维链按后端成对排列:两者必须配对使用(思维链槽位要填的字段,
// 得在同后端规范里有判据和词表),列在一起是为了改一个时能看见另一个。
// 不按当前后端过滤——过滤会让「现在用的是哪份」变成隐式状态,反而更难排查。
//
// ⚠ NAI 只列一对,存的是 naiV5Spec / naiV5Thinking(键名带 V5 是历史包袱,见 settings.ts)。
// 4.5 以下那套单串 tag 的 naiSpec / naiThinking 已随模型列表收窄一起下线,不再列出:
// 可选模型只剩 4.5/V5,那两份永远走不到,列出来只会让人以为还有第二种口径要维护。
//
// 自然语言条件段(autoTag/prompt.ts 的 expandNlSections)对两个后端的规范与思维链都展开,
// 故这四份都挂上这组宏;内置的 NAI 两份正是靠它一份文本兼顾「生成自然语言」开关两侧。
const NL_SECTION_MACROS = [
  { token: '{{#nl}}', desc: '条件段开头：到 {{/nl}} 为止的内容只在开启「生成自然语言」时保留。' },
  { token: '{{^nl}}', desc: '条件段开头：到 {{/nl}} 为止的内容只在关闭「生成自然语言」时保留。' },
  { token: '{{/nl}}', desc: '条件段结尾，与 {{#nl}} 或 {{^nl}} 配对使用；不支持嵌套。' },
];

const TAG_PROMPT_METAS: TagPromptMeta[] = [
  {
    key: 'jailbreak',
    label: '破限词',
    hint: '作为置顶 system 附加在自动 tag 请求里，降低副 API 拒答率。留空则用内置默认（与柏宝书同款文本）。全后端通用。',
    builtin: DEFAULT_JAILBREAK_PROMPT,
    macros: [],
  },
  {
    key: 'naiV5Spec',
    label: 'NAI \u89c4\u8303',
    hint: '\u9ed8\u8ba4\u540e\u7aef\u4e3a NAI \u65f6\u62fc\u8fdb\u81ea\u52a8 tag \u8bf7\u6c42\uff0c\u5b9a\u4e49 Base Prompt\u3001\u539f\u751f Character Prompts \u4e0e\u82f1\u6587\u81ea\u7136\u8bed\u8a00\uff08nl \u4e00\u5f8b\u5199\u82f1\u6587\uff09\u30024.5 \u4e0e V5 \u5171\u7528\u8fd9\u4e00\u4efd\uff1achar_captions \u672c\u5c31\u662f v4 \u65f6\u4ee3\u7684\u534f\u8bae\uff0c\u4e24\u4ee3\u5199\u6cd5\u53e3\u5f84\u76f8\u540c\u3002{{#nl}}\u2026{{/nl}} \u4e4b\u95f4\u7684\u5185\u5bb9\u53ea\u5728 NAI \u9762\u677f\u5f00\u542f\u300c\u751f\u6210\u81ea\u7136\u8bed\u8a00\u300d\u65f6\u4fdd\u7559\uff0c{{^nl}}\u2026{{/nl}} \u4e4b\u95f4\u7684\u53ea\u5728\u5173\u95ed\u65f6\u4fdd\u7559\u3002\u7559\u7a7a\u7528\u5185\u7f6e\u9ed8\u8ba4\u3002',
    builtin: DEFAULT_NAI_V5_SPEC,
    macros: NL_SECTION_MACROS,
  },
  {
    key: 'naiV5Thinking',
    label: 'NAI 思维链',
    hint: '默认后端为 NAI 时使用的输出前思考清单，作为 system 压在任务消息之后（解析时会自动剥掉思考块）。槽位块是「Base 块 + 每角色一块」，对应 characters[] 协议，与 ComfyUI 那份的单串形态不通用。与「NAI 规范」配套，同样按 {{#nl}}…{{/nl}} / {{^nl}}…{{/nl}} 条件段取舍。留空用内置默认。',
    builtin: DEFAULT_NAI_V5_THINKING,
    macros: NL_SECTION_MACROS,
  },
  {
    key: 'comfySpec',
    label: 'ComfyUI 规范',
    hint: '默认后端为 ComfyUI 时拼进自动 tag 请求，约束 tag / nl 的书写规范。也可用 {{#nl}}…{{/nl}} / {{^nl}}…{{/nl}} 条件段，按当前工作流的「生成自然语言」开关取舍。留空用内置默认。',
    builtin: DEFAULT_COMFY_SPEC,
    macros: [
      {
        token: '{{nl}}',
        desc: '自然语言规范；ComfyUI 面板开启「生成自然语言」时展开，关闭时置空。不写此宏时，开启开关会自动追加到末尾。',
      },
      ...NL_SECTION_MACROS,
    ],
  },
  {
    key: 'comfyThinking',
    label: 'ComfyUI 思维链',
    hint: '默认后端为 ComfyUI 时使用的输出前思考清单，作为 system 压在任务消息之后（解析时会自动剥掉思考块）。与「ComfyUI 规范」配套，同样支持 {{#nl}}…{{/nl}} / {{^nl}}…{{/nl}} 条件段。留空用内置默认。',
    builtin: DEFAULT_COMFY_THINKING,
    macros: NL_SECTION_MACROS,
  },
];

// 正在编辑的提示词;draft 是草稿,点「完成」才写回 settings(取消则丢弃)。
const editingTagPrompt = ref<TagPromptMeta | null>(null);
const tagPromptDraft = ref('');
const tagPromptArea = ref<InstanceType<typeof BbiTextarea> | null>(null);

// 该条是否已自定义(非空即视为已覆盖内置)
function isTagPromptCustom(key: keyof AutoTagPrompts): boolean {
  return settings.autoTag.prompts[key].trim().length > 0;
}

function openTagPrompt(meta: TagPromptMeta) {
  editingTagPrompt.value = meta;
  // 已自定义→载入用户内容;未自定义→预填内置模板,方便直接在其上改
  tagPromptDraft.value = settings.autoTag.prompts[meta.key].trim() || meta.builtin;
}
function closeTagPrompt() {
  editingTagPrompt.value = null;
  tagPromptDraft.value = '';
}
function saveTagPrompt() {
  const meta = editingTagPrompt.value;
  if (!meta) return;
  // 草稿与内置完全一致→存空串(回落内置),避免把模板冗余存进设置、也便于显示「默认」
  const v = tagPromptDraft.value.trim();
  settings.autoTag.prompts[meta.key] = v === meta.builtin.trim() ? '' : tagPromptDraft.value;
  closeTagPrompt();
}
// 「恢复默认」:把草稿重置回内置模板(保存后即回落内置)
function resetTagPromptDraft() {
  if (editingTagPrompt.value) tagPromptDraft.value = editingTagPrompt.value.builtin;
}
// 点宏标签 → 插入到文本框光标处(无焦点则追加到末尾);光标定位由组件内部处理
function insertTagMacro(token: string) {
  tagPromptArea.value?.insertAtCursor(token);
}

const summary = computed(() => ruleSource.value + ' · 已自定义 ' + TAG_PROMPT_METAS.filter(m => isTagPromptCustom(m.key)).length + ' 项');

</script>

<template>
  <Collapsible title="提示词与高级设置" :summary="summary" :open="false">
    <ul class="bbi-prompt-list">
      <li v-for="m in TAG_PROMPT_METAS" :key="m.key" class="bbi-prompt-item">
        <button class="bbi-prompt-open" type="button" @click="openTagPrompt(m)">
          <span class="bbi-prompt-name">{{ m.label }}</span>
          <span class="bbi-prompt-state" :class="{ 'is-custom': isTagPromptCustom(m.key) }">
            {{ isTagPromptCustom(m.key) ? '已自定义' : '默认' }}
          </span>
          <Icon name="edit" class="bbi-prompt-edit" />
        </button>
      </li>
    </ul>
  </Collapsible>
    <!-- ===== 自定义提示词编辑弹窗(UI 照搬柏宝书) ===== -->
  <ModalMask :open="!!editingTagPrompt" @close="closeTagPrompt">
    <div
      v-if="editingTagPrompt"
      class="bbi-modal bbi-modal-wide"
      role="dialog"
      aria-modal="true"
      :aria-label="`编辑${editingTagPrompt.label}`"
      >
      <header class="bbi-modal-head">
        <span class="bbi-modal-title">编辑{{ editingTagPrompt.label }}</span>
        <button class="bbi-icon-mini" type="button" title="关闭" @click="closeTagPrompt"><Icon name="close" /></button>
      </header>

      <p class="bbi-modal-label">{{ editingTagPrompt.hint }}</p>

      <!-- 可用宏:点一下插入到光标处(规范与思维链四份都有自然语言条件段,ComfyUI 规范另有 {{nl}};
      无宏的条目不显示这一栏) -->
      <div v-if="editingTagPrompt.macros.length" class="bbi-macro-bar">
        <span class="bbi-macro-tip">点击插入宏:</span>
        <button
          v-for="mac in editingTagPrompt.macros"
          :key="mac.token"
          class="bbi-macro"
          type="button"
          :title="mac.desc"
          @click="insertTagMacro(mac.token)"
          >
          {{ mac.token }}
        </button>
      </div>

      <BbiTextarea
        ref="tagPromptArea"
        v-model="tagPromptDraft"
        class="bbi-prompt-area"
        :rows="12"
        :max-rows="28"
        mono
      />

      <footer class="bbi-modal-foot">
        <button class="bbi-btn bbi-btn-danger" type="button" @click="resetTagPromptDraft">
          <Icon name="refresh" /> 恢复默认
        </button>
        <span class="bbi-modal-foot-spacer"></span>
        <button class="bbi-btn" type="button" @click="closeTagPrompt">取消</button>
        <button class="bbi-btn bbi-btn-primary" type="button" @click="saveTagPrompt">完成</button>
      </footer>
    </div>
  </ModalMask>
</template>
<style scoped src="./settingsControls.css"></style>
<style scoped>
/* —— 自定义提示词列表(UI 照搬柏宝书) —— */
.bbi-prompt-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
/* 整行可点进弹窗编辑;布局沿用渠道列表的观感(描边、hover 显强调色) */
.bbi-prompt-open {
  width: 100%;
  display: flex;
  align-items: center;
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
.bbi-prompt-open:hover {
  border-color: var(--bbi-accent);
  background: var(--bbi-surface);
}
.bbi-prompt-name {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 14px;
  font-weight: 600;
}
/* 状态药丸(.bbi-prompt-state / .is-custom)已提到 base.css 全局:渠道页也用它 */
.bbi-prompt-edit {
  flex: 0 0 auto;
  font-size: 16px;
  color: var(--bbi-ink-muted);
}
.bbi-prompt-open:hover .bbi-prompt-edit {
  color: var(--bbi-accent);
}

/* —— 提示词弹窗:更宽 + 大文本框 —— */
.bbi-modal-wide {
  max-width: 680px;
}
/* 宏标签条:可横向裹行,每个宏点击插入 */
.bbi-macro-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.bbi-macro-tip {
  font-size: 12px;
  color: var(--bbi-ink-muted);
  margin-right: 2px;
}
.bbi-macro {
  padding: 3px 9px;
  border: 1px solid var(--bbi-line-strong);
  border-radius: var(--bbi-radius-pill);
  background: var(--bbi-surface-2);
  color: var(--bbi-ink-soft);
  font-family: var(--bbi-font-mono);
  font-size: 12px;
  cursor: pointer;
  transition: color var(--bbi-dur) var(--bbi-ease), border-color var(--bbi-dur) var(--bbi-ease),
    background var(--bbi-dur) var(--bbi-ease);
}
.bbi-macro:hover {
  color: var(--bbi-accent);
  border-color: var(--bbi-accent);
  background: var(--bbi-accent-soft);
}
.bbi-prompt-area {
  line-height: 1.6;
  font-size: 12px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  tab-size: 2;
}
</style>
