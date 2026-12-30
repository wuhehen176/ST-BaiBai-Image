import { onBeforeUnmount, shallowRef } from 'vue';

/** Reorder visible rows by their centers. Keep identity and persistence in the caller. */
export function useRowDrag<T extends {}>(
  container: string, selector: string, indexOf: (key: T) => number,
  move: (from: number, to: number) => void,
) {
  const dragging = shallowRef<T | null>(null);
  let list: Element | null = null;
  let pointer: number | undefined;

  function stop() {
    if (!list) return;
    dragging.value = null;
    list = null;
    pointer = undefined;
    document.removeEventListener('pointermove', drag, true);
    document.removeEventListener('pointerup', finish, true);
    document.removeEventListener('pointercancel', finish, true);
    window.removeEventListener('blur', stop);
  }
  function finish(event: PointerEvent) {
    if (event.pointerId === pointer) stop();
  }
  function drag(event: PointerEvent) {
    if (!list || dragging.value == null || event.pointerId !== pointer) return;
    const from = indexOf(dragging.value);
    if (from < 0) return stop();
    let nearest = from, distance = Infinity;
    list.querySelectorAll(selector).forEach((row, index) => {
      const { top, height } = row.getBoundingClientRect();
      const delta = Math.abs(event.clientY - top - height / 2);
      if (delta < distance) { nearest = index; distance = delta; }
    });
    if (from !== nearest) move(from, nearest);
  }
  function start(event: PointerEvent, key: T) {
    if (event.button !== 0 || !event.isPrimary) return;
    stop();
    list = (event.currentTarget as HTMLElement).closest(container);
    if (!list) return;
    dragging.value = key;
    pointer = event.pointerId;
    document.addEventListener('pointermove', drag, true);
    document.addEventListener('pointerup', finish, true);
    document.addEventListener('pointercancel', finish, true);
    window.addEventListener('blur', stop);
    event.preventDefault();
  }
  onBeforeUnmount(stop);
  return { dragging, start, stop };
}
