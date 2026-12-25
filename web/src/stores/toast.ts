import { reactive } from 'vue';

export interface ToastItem {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
}

export const toasts = reactive<ToastItem[]>([]);

let seq = 0;

export function toast(text: string, kind: ToastItem['kind'] = 'info', ms = 2600): void {
  const id = ++seq;
  toasts.push({ id, text, kind });
  window.setTimeout(() => {
    const idx = toasts.findIndex((t) => t.id === id);
    if (idx >= 0) toasts.splice(idx, 1);
  }, ms);
}
