import { computed } from 'vue';
import { getTagGenChannel, settings } from '@/state/settings';
import { dshChannelMode } from '@/api/dsh';

export const showDshOptions = computed(() => !!dshChannelMode(getTagGenChannel()));
export const mangaActive = computed(() => settings.defaultBackend === 'comfyui' && settings.manga.enabled);
export const skillActive = computed(() => showDshOptions.value && mangaActive.value && settings.autoTag.dshRuleSource === 'skill');
export const ruleSource = computed(() => skillActive.value ? 'DSH Skill' : '插件规范');
