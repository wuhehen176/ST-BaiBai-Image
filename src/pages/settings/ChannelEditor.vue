<script setup lang="ts">
import BbiSelect from '@/components/BbiSelect.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import Icon from '@/components/Icon.vue';
import ModalMask from '@/components/ModalMask.vue';
import { fetchModels, testChannel } from '@/api/client';
import {
  newChannel,
  settings,
  type ApiChannel,
} from '@/state/settings';
import { computed, ref } from 'vue';
/**
 * 思考强度候选:各家取值的并集,**不是**某一家的官方列表。
 * auto 是显式选项(值为空串 = 不发送该参数),不是「留空」——
 * 用 BbiSelect 而非可输入的 BbiCombo:移动端点输入框会弹出输入法,很打扰。
 * 取值不做校验,原样发给端点(见 ApiChannel.reasoningEffort)。
 */
const REASONING_EFFORT_OPTIONS = [
  { value: '', label: 'auto' },
  { value: 'minimal', label: 'minimal' },
  { value: 'low', label: 'low' },
  { value: 'medium', label: 'medium' },
  { value: 'high', label: 'high' },
  { value: 'xhigh', label: 'xhigh' },
  { value: 'max', label: 'max' },
];

/* —— 渠道:列表只读展示,编辑/新建都在弹窗里进行,避免一长列表平铺误触。
   渠道列表与柏宝书共享(见 state/settings.ts 的共享存储),任一端改动自动同步。 —— */
// editingId:正在编辑的「已有渠道」id;新建时为 null。仅用于「完成」时定位写回目标。
const editingId = ref<string | null>(null);
// 编辑用「草稿副本」:v-model 全改在草稿上,只有点「完成」才写回 settings(避免每敲一字就触发存盘)。
// 弹窗开关也以它为准:草稿存在 = 弹窗打开。
const editingChannel = ref<ApiChannel | null>(null);
// 深拷贝渠道(纯数据,JSON 即可),切断与 settings 真身的引用
function cloneChannel(ch: ApiChannel): ApiChannel {
  return JSON.parse(JSON.stringify(ch)) as ApiChannel;
}
// 密钥默认隐藏;每次打开/关闭弹窗都复位,避免密钥意外保持明文
const showKey = ref(false);

// 排除参数:内部存 string[],编辑时用逗号分隔的单行文本承载,读/写两向转换。
const excludeParamsText = computed<string>({
  get: () => editingChannel.value?.excludeParams.join(', ') ?? '',
  set: v => {
    const ch = editingChannel.value;
    if (!ch) return;
    ch.excludeParams = v
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
  },
});

function addChannel() {
  showKey.value = false;
  editingId.value = null; // null = 新建,完成时 push
  editingChannel.value = newChannel(); // 草稿,尚未进 settings
}
function openChannel(id: string) {
  const src = settings.channels.find(c => c.id === id);
  if (!src) return;
  showKey.value = false;
  editingId.value = id;
  editingChannel.value = cloneChannel(src); // 编辑草稿副本,不动真身
}
/** 取消(× / 点遮罩):丢弃草稿,不写回 settings(无论新建还是编辑,改动都作废)。 */
function closeChannel() {
  showKey.value = false;
  editingId.value = null;
  editingChannel.value = null;
}
/** 完成:把草稿写回 settings —— 新建则 push,编辑则按 id 覆盖。此时才触发存盘。 */
function confirmChannel() {
  const draft = editingChannel.value;
  if (draft) {
    draft.timeoutSec =
      Number.isFinite(draft.timeoutSec) && draft.timeoutSec > 0
        ? Math.floor(draft.timeoutSec)
        : 180;
    const list = settings.channels;
    if (editingId.value) {
      const idx = list.findIndex(c => c.id === editingId.value);
      if (idx >= 0) list[idx] = draft;
      else list.push(draft); // 编辑期间原渠道被删等异常 → 兜底为新增
    } else {
      list.push(draft);
    }
  }
  showKey.value = false;
  editingId.value = null;
  editingChannel.value = null;
}
// 删除渠道前的二次确认:点删除先开确认弹窗,确认后才真正删。
const confirmDeleteOpen = ref(false);
function askRemoveChannel() {
  confirmDeleteOpen.value = true;
}
function confirmRemoveChannel() {
  confirmDeleteOpen.value = false;
  // 删除针对「已有渠道」(editingId);新建草稿尚未入库,等同直接丢弃草稿
  if (editingId.value) removeChannel(editingId.value);
  editingId.value = null;
  editingChannel.value = null;
}
function removeChannel(id: string) {
  const list = settings.channels;
  const idx = list.findIndex(c => c.id === id);
  if (idx >= 0) list.splice(idx, 1);
  // 清理指派:生成 tag 若指派了该渠道则清空(回落跟随主 API)
  if (settings.assignments.tagGen === id) settings.assignments.tagGen = '';
}

const testing = ref<Record<string, string>>({});
async function doTest(ch: ApiChannel) {
  testing.value[ch.id] = '测试中…';
  const r = await testChannel(ch);
  testing.value[ch.id] = r.message;
}

// 各渠道拉取到的模型列表 + 拉取状态
const models = ref<Record<string, string[]>>({});
const loadingModels = ref<Record<string, boolean>>({});
async function pullModels(ch: ApiChannel) {
  loadingModels.value[ch.id] = true;
  testing.value[ch.id] = '';
  try {
    const list = await fetchModels(ch);
    models.value[ch.id] = list;
    if (list.length && !ch.model) ch.model = list[0];
    if (!list.length) testing.value[ch.id] = '未返回任何模型';
  } catch (e) {
    testing.value[ch.id] = e instanceof Error ? e.message : String(e);
  } finally {
    loadingModels.value[ch.id] = false;
  }
}
/* —— 模型可搜索下拉(combobox):输入框既是当前值也是过滤词,聚焦弹出过滤列表 —— */
const modelMenuOpen = ref(false);
const modelQuery = ref(''); // 聚焦后用户输入的过滤词;失焦时清空
// 已拉取到的当前渠道模型列表
const modelList = computed<string[]>(() => {
  const id = editingChannel.value?.id;
  return id ? models.value[id] ?? [] : [];
});
// 过滤:有 query 按子串(大小写不敏感)过滤;为空则显示全部。性能上限 200 条,避免超长列表卡顿。
const filteredModels = computed<string[]>(() => {
  const q = modelQuery.value.trim().toLowerCase();
  const list = modelList.value;
  const out = q ? list.filter(m => m.toLowerCase().includes(q)) : list;
  return out.slice(0, 200);
});
function openModelMenu() {
  modelQuery.value = '';
  modelMenuOpen.value = true;
}
function pickModel(m: string) {
  if (editingChannel.value) editingChannel.value.model = m;
  modelMenuOpen.value = false;
  modelQuery.value = '';
}
// 失焦延迟关闭,让 option 的 mousedown/click 先生效
function closeModelMenuSoon() {
  setTimeout(() => {
    modelMenuOpen.value = false;
    modelQuery.value = '';
  }, 150);
}

defineExpose({ addChannel, openChannel });

</script>

<template>
    <!-- ===== 渠道编辑弹窗 ===== -->
  <ModalMask :open="!!editingChannel" @close="closeChannel">
    <div v-if="editingChannel" class="bbi-modal" role="dialog" aria-modal="true" aria-label="编辑渠道">
      <header class="bbi-modal-head">
        <span class="bbi-modal-title">编辑渠道</span>
        <button class="bbi-icon-mini" type="button" title="关闭" @click="closeChannel"><Icon name="close" /></button>
      </header>

      <label class="bbi-modal-field">
        <span class="bbi-modal-label">渠道名</span>
        <input v-model="editingChannel.name" class="bbi-input" placeholder="渠道名" />
      </label>
      <label class="bbi-modal-field">
        <span class="bbi-modal-label">API 地址</span>
        <input v-model="editingChannel.url" class="bbi-input" placeholder="如 https://api.openai.com/v1" />
      </label>
      <label class="bbi-modal-field">
        <span class="bbi-modal-label">API 密钥</span>
        <div class="bbi-model-row">
          <input
            v-model="editingChannel.key"
            class="bbi-input"
            :type="showKey ? 'text' : 'password'"
            placeholder="API 密钥"
          />
          <button
            class="bbi-icon-mini"
            type="button"
            :title="showKey ? '隐藏密钥' : '显示密钥'"
            :aria-pressed="showKey"
            @click="showKey = !showKey"
            >
            <Icon :name="showKey ? 'eye-off' : 'eye'" />
          </button>
        </div>
      </label>
      <label class="bbi-modal-field">
        <span class="bbi-modal-label">模型</span>
        <div class="bbi-model-row">
          <!-- 可搜索 combobox:已拉取到模型列表时,聚焦弹出过滤菜单;没列表时就是普通输入框 -->
          <div class="bbi-combo">
            <input
              v-model="editingChannel.model"
              class="bbi-input"
              :placeholder="modelList.length ? '搜索或输入模型名…' : '模型名,如 gpt-4o-mini'"
              @focus="openModelMenu"
              @input="modelQuery = editingChannel.model; modelMenuOpen = true"
              @blur="closeModelMenuSoon"
            />
            <!-- 自绘下拉三角(纯装饰,pointer-events:none → 点击穿透到输入框照常聚焦展开);仅在有可选模型时显示 -->
            <span v-if="modelList.length" class="bbi-combo-caret" :class="{ 'is-open': modelMenuOpen }" aria-hidden="true" />
            <ul v-if="modelMenuOpen && modelList.length" class="bbi-combo-menu">
              <li v-if="!filteredModels.length" class="bbi-combo-empty">无匹配模型</li>
              <li
                v-for="m in filteredModels"
                :key="m"
                class="bbi-combo-item"
                :class="{ 'is-active': m === editingChannel.model }"
                @mousedown.prevent="pickModel(m)"
                >
                {{ m }}
              </li>
            </ul>
          </div>
          <button
            class="bbi-icon-mini"
            type="button"
            :title="loadingModels[editingChannel.id] ? '拉取中…' : '拉取模型'"
            :disabled="loadingModels[editingChannel.id]"
            @click="pullModels(editingChannel)"
            >
            <Icon name="refresh" />
          </button>
        </div>
      </label>
      <div class="bbi-channel-row">
        <label class="bbi-mini-field">
          <span>温度</span>
          <input v-model.number="editingChannel.temperature" class="bbi-input" type="number" step="0.1" min="0" max="2" />
        </label>
        <label class="bbi-mini-field">
          <span>最大 token</span>
          <input v-model.number="editingChannel.maxTokens" class="bbi-input" type="number" step="256" min="256" />
        </label>
        <label class="bbi-mini-field">
          <span>超时(秒)</span>
          <input v-model.number="editingChannel.timeoutSec" class="bbi-input" type="number" step="10" min="1" />
        </label>
        <!-- 思考强度用 BbiSelect(纯选择,不唤起输入法);它自带 180px 固定宽,
        这里要跟其余三个等分,故在 .bbi-mini-field 内用 :deep 放开宽度 -->
        <div class="bbi-mini-field">
          <span>思考强度</span>
          <BbiSelect
            v-model="editingChannel.reasoningEffort"
            :options="REASONING_EFFORT_OPTIONS"
            aria-label="思考强度"
          />
        </div>
      </div>
      <span class="bbi-field-hint">思考强度不知道的就选 auto，DS 系推荐 max</span>
      <label class="bbi-switch-row">
        <span class="bbi-modal-label">流式传输</span>
        <input v-model="editingChannel.stream" type="checkbox" class="bbi-checkbox" />
      </label>
      <label class="bbi-modal-field">
        <span class="bbi-modal-label">排除参数</span>
        <input
          v-model="excludeParamsText"
          class="bbi-input"
          type="text"
          placeholder="逗号分隔,如 temperature, max_tokens"
        />
        <span class="bbi-field-hint">这些参数会在发请求前从请求体里删除,用于规避不接受该参数的兼容端点报错。逗号分隔,留空则不排除。</span>
      </label>
      <p v-if="testing[editingChannel.id]" class="bbi-channel-test">{{ testing[editingChannel.id] }}</p>

      <footer class="bbi-modal-foot">
        <!-- 删除靠左、与右侧主操作拉开,破坏性动作不与「完成」相邻,降低误触。
        删除:始终显示文字;测试:PC 显「测试渠道」,移动端只显「测试」(短版,省版面) -->
        <button class="bbi-btn bbi-btn-danger" type="button" @click="askRemoveChannel">
          <Icon name="trash" /> 删除
        </button>
        <span class="bbi-modal-foot-spacer"></span>
        <button class="bbi-btn" type="button" title="测试渠道" @click="doTest(editingChannel)">
          <Icon name="plug" /> <span class="bbi-btn-label-full">测试渠道</span><span class="bbi-btn-label-short">测试</span>
        </button>
        <button class="bbi-btn bbi-btn-primary" type="button" @click="confirmChannel">完成</button>
      </footer>

      <!-- 删除渠道二次确认:叠在渠道弹窗之上。置于 v-if="editingChannel" 块内,
      渠道为 null 时整体不渲染——既合语义,也让 editingChannel.name 类型收窄。
      ConfirmDialog 自身 teleport + top-layer,放这儿不影响其渲染层级。 -->
      <ConfirmDialog
        v-model:open="confirmDeleteOpen"
        title="删除渠道"
        confirm-text="删除"
        confirm-icon="trash"
        tone="danger"
        top-layer
        @confirm="confirmRemoveChannel"
        >
        确定删除渠道「{{ editingChannel.name || '未命名渠道' }}」吗?此操作不可撤销,已指派该渠道的任务会被清空。
      </ConfirmDialog>
    </div>
  </ModalMask>
</template>
<style scoped src="./settingsControls.css"></style>
<style scoped>
.bbi-model-row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.bbi-model-row .bbi-input {
  flex: 1;
}
/* —— 模型可搜索 combobox —— */
.bbi-combo {
  position: relative;
  flex: 1;
  min-width: 0;
}
.bbi-combo .bbi-input {
  width: 100%;
  padding-right: 26px; /* 给右侧自绘三角让位,文字不压到箭头 */
}
/* 自绘下拉三角:与原生 <select> 同款 SVG,贴右侧居中;展开时翻转。装饰元素不拦点击 */
.bbi-combo-caret {
  position: absolute;
  top: 50%;
  right: 8px;
  width: 14px;
  height: 14px;
  transform: translateY(-50%);
  pointer-events: none;
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23888' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M6 9.5 12 15.5 18 9.5'/></svg>");
  background-repeat: no-repeat;
  background-position: center;
  background-size: 14px;
  transition: transform 0.15s ease;
}
.bbi-combo-caret.is-open {
  transform: translateY(-50%) rotate(180deg);
}
/* 过滤菜单:绝对定位贴在输入框下方,限高滚动,长列表不撑爆弹窗 */
.bbi-combo-menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  z-index: 6;
  list-style: none;
  margin: 0;
  padding: 4px;
  max-height: 220px;
  overflow-y: auto;
  background: var(--bbi-surface);
  border: 1px solid var(--bbi-line-strong);
  border-radius: var(--bbi-radius-sm);
  box-shadow: var(--bbi-shadow);
}
.bbi-combo-item {
  padding: 7px 9px;
  border-radius: var(--bbi-radius-sm);
  font-size: 12px;
  color: var(--bbi-ink);
  cursor: pointer;
  word-break: break-all;
}
.bbi-combo-item:hover {
  background: var(--bbi-surface-2);
}
.bbi-combo-item.is-active {
  color: var(--bbi-accent);
  font-weight: 600;
}
.bbi-combo-empty {
  padding: 7px 9px;
  font-size: 12px;
  color: var(--bbi-ink-muted);
}

/* 温度/最大 token/超时/思考强度:四个短控件并排,窄屏落到 2×2(见媒体查询) */
.bbi-channel-row {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
}
.bbi-mini-field {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--bbi-ink-muted);
}
/* BbiSelect 自带 180px 固定宽(为设置页的行布局设计),这里要跟其余三个等分 */
.bbi-mini-field :deep(.bbi-select-box) {
  width: 100%;
}
/* 与相邻 number 输入等高:触发器默认 padding 比 .bbi-input 略小 */
.bbi-mini-field :deep(.bbi-select-trigger) {
  padding: 7px 10px;
}
.bbi-channel-test {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--bbi-ink-soft);
  word-break: break-all;
}
/* 测试按钮文字:默认(PC)显完整版,短版藏起;窄屏在媒体查询里互换 */
.bbi-btn-label-short {
  display: none;
}

@media (max-width: 640px) {
  /* 渠道参数四连:窄屏一行四个每个只剩几十 px,落成 2×2 */
  .bbi-channel-row {
    grid-template-columns: repeat(2, 1fr);
  }
  /* 渠道弹窗底部:测试按钮窄屏只显短版「测试」,PC 显完整「测试渠道」 */
  .bbi-btn-label-full {
    display: none;
  }
  .bbi-btn-label-short {
    display: inline;
  }
}
</style>
