export type PanelPages = ReturnType<typeof createPanelWindow>['pages'];

// Each list shares one observer. Only the slots near its viewport mount real cards.
export function createPanelWindow() {
  const pages = new Map<string, { selected: string; latest: string }>();
  let chat = '';
  let observer: IntersectionObserver | undefined;
  const listeners = new Map<Element, (visible: boolean) => void>();

  function observe(element: HTMLElement, update: (visible: boolean) => void) {
    if (typeof IntersectionObserver === 'undefined') {
      update(true);
      return () => {};
    }
    observer ??= new IntersectionObserver(entries => {
      for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting);
    }, { root: element.closest('.image-panel-scroll'), rootMargin: '640px 0px' });
    const current = observer;
    listeners.set(element, update);
    current.observe(element);
    return () => {
      current.unobserve(element);
      listeners.delete(element);
      if (!listeners.size) {
        current.disconnect();
        observer = undefined;
      }
    };
  }

  function setChat(id: string) {
    if (id !== chat) pages.clear();
    chat = id;
  }
  return { observe, pages, setChat };
}

// Find the first row crossing the viewport, including when a scrollbar drag skips many floors.
function firstRow(parent: Element, top: number): HTMLElement | undefined {
  const rows = parent.children;
  let low = 0, high = rows.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (rows[mid].getBoundingClientRect().bottom <= top) low = mid + 1;
    else high = mid;
  }
  return rows[low] as HTMLElement | undefined;
}

export function savePanelPosition(list: HTMLElement) {
  const chat = list.dataset.chat;
  if (!chat || !list.clientHeight) return;
  const top = list.getBoundingClientRect().top;
  const group = firstRow(list, top);
  const first = group && firstRow(group, top);
  const row = first?.matches('h3') ? first.nextElementSibling : first;
  const id = row?.getAttribute('data-slot');
  try {
    localStorage.setItem('bbi.imagePanel.scroll.v1:' + chat, String(list.scrollTop));
    const key = 'bbi.imagePanel.anchor.v2:' + chat;
    if (row && id) localStorage.setItem(key, JSON.stringify([id, row.getBoundingClientRect().top - top]));
    else localStorage.removeItem(key);
  } catch { /* Storage is optional. */ }
}

export function restorePanelPosition(list: HTMLElement) {
  const chat = list.dataset.chat;
  try {
    const raw = localStorage.getItem('bbi.imagePanel.anchor.v2:' + chat);
    if (raw) {
      const [id, offset] = JSON.parse(raw);
      const row = /^\d+-\d+$/.test(id) && list.querySelector(`[data-slot="${id}"]`);
      if (row && Number.isFinite(offset)) {
        list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - offset;
        return;
      }
    }
  } catch { /* Ignore damaged anchors and fall back to the legacy pixel position. */ }
  try {
    const top = Number(localStorage.getItem('bbi.imagePanel.scroll.v1:' + chat));
    if (Number.isFinite(top)) list.scrollTop = top;
  } catch { /* Storage is optional. */ }
}
