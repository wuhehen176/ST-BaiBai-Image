import type { ImageCharacterPrompt } from '@/autoTag/protocol';
import { effectiveOrientation, type Orientation } from '@/backends/size';
import { backendStatus, decideSeed, generateImage } from '@/generate';
import { beginGen, clearGen, failGen, getGenRecord, isCurrentGen, setGenPhase, setGenRetry, setQueueAhead, slotKey } from '@/floor/genState';
import { imagePanel, panelSeq, readPanelSlots, type PanelSlot } from '@/floor/panelSlots';
import { latestEntry, promptHash, readStore, saveImageResult } from '@/floor/storage';
import { beginImage, failImage, finishImage, safeHistory } from '@/state/history';
import { activeComfyPreset, activeOrientationLock, settings } from '@/state/settings';
import { getContext } from '@/st/context';
import { parseImageTagContent, parseImageTags } from '@/st/imageTagRegex';
import { isSameMessage } from '@/st/messageEdit';

interface SlotJob {
  chatId: string;
  messageId: number;
  swipeId: number;
  seq: number;
  tag: string;
  prompt: string;
  nl: string;
  negative: string;
  characters: ImageCharacterPrompt[];
  size: Orientation;
}

export async function generateSlot(job: SlotJob, onSaved?: (floor: number) => void): Promise<void> {
  const ctx = getContext();
  if (!ctx || ctx.getCurrentChatId() !== job.chatId || !backendStatus().configured) return;
  const original = ctx.chat[job.messageId];
  if (!original) return;
  const panelSlot = job.seq < 0;
  const key = slotKey(job.chatId, job.messageId, job.swipeId, job.seq);
  const phase = getGenRecord(key)?.phase;
  if (phase === 'queued' || phase === 'generating') return;
  const nai = settings.defaultBackend === 'nai';
  const task = beginGen(key, promptHash(job.tag), nai ? 'queued' : 'generating', original);
  const { signal, token } = task;
  const resolveFloor = () => {
    signal.throwIfAborted();
    const current = getContext();
    if (current?.getCurrentChatId() !== job.chatId) throw new DOMException('当前聊天已切换', 'AbortError');
    if (!isCurrentGen(task.key, token)) throw new DOMException('生图任务已被替换', 'AbortError');
    const message = current.chat[task.floor];
    if (!message || !isSameMessage(message, original)) throw new DOMException('目标楼层已删除或替换', 'AbortError');
    const activeSwipe = (message.swipe_id ?? 0) === job.swipeId;
    const tag = panelSlot
      ? readPanelSlots(activeSwipe ? message : message.swipe_info?.[job.swipeId])[panelSeq(job.seq)]?.tag
      : parseImageTags((activeSwipe ? message.mes : message.swipes?.[job.swipeId]) ?? '')[job.seq];
    if (tag !== job.tag) throw new DOMException('目标插图槽位已删除或提示词已更改', 'AbortError');
    return task.floor;
  };
  let historyId: number | null = null;
  try {
    const seed = decideSeed(settings.defaultBackend);
    const size = effectiveOrientation(activeOrientationLock(), job.size);
    historyId = safeHistory(() => beginImage({
      backend: nai ? 'nai' : 'comfyui',
      model: nai ? settings.nai.model : activeComfyPreset().name,
      prompt: job.prompt, nl: job.nl, negative: job.negative, characters: job.characters,
      seed, size, floor: job.messageId, seq: panelSlot ? panelSeq(job.seq) : job.seq,
    }));
    const { result, meta } = await generateImage({ ...job, size, seed }, signal, {
      onStart: () => setGenPhase(task.key, token, 'generating'),
      onQueue: ahead => setQueueAhead(task.key, token, ahead),
      onRetry: retry => setGenRetry(task.key, token, retry),
    });
    try {
      await saveImageResult(resolveFloor(), job.swipeId, job.seq, job.tag, seed, result, meta, resolveFloor);
    } finally {
      result.revoke();
    }
    if (historyId !== null) safeHistory(() => finishImage(historyId!));
    clearGen(task.key, token);
    if (panelSlot) imagePanel.revision++;
    else onSaved?.(task.floor);
  } catch (error) {
    const aborted = signal.aborted || (error instanceof DOMException && error.name === 'AbortError');
    const cause = signal.aborted ? signal.reason : error;
    const message = cause instanceof Error ? cause.message : String(cause);
    if (historyId !== null) safeHistory(() => failImage(historyId!, message, aborted));
    if (aborted) clearGen(task.key, token);
    else failGen(task.key, token, message);
  }
}

export function generatePanelSlot(chatId: string, messageId: number, swipeId: number,
                                  index: number, slot: PanelSlot, force = false): void {
  const ctx = getContext();
  if (!ctx || ctx.getCurrentChatId() !== chatId) return;
  const message = ctx.chat[messageId];
  if (!message || (message.swipe_id ?? 0) !== swipeId) return;
  const seq = panelSeq(index);
  if (!force && latestEntry(readStore(message), swipeId, promptHash(slot.tag), seq)) return;
  const { tag: prompt, ...fields } = parseImageTagContent(slot.tag);
  void generateSlot({ ...fields, chatId, messageId, swipeId, seq, tag: slot.tag, prompt });
}
