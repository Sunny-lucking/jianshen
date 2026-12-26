/**
 * 全站点按反馈（ripple）：给 `.btn` 按钮加按下水波扩散。
 * 纯装饰、pointerdown 触发、600ms 自动清理；`prefers-reduced-motion: reduce` 时跳过。
 */
let installed = false;

function prefersReduced(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function installRipple(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (prefersReduced()) return;
      const target = e.target as HTMLElement | null;
      const btn = target?.closest?.('.btn') as HTMLElement | null;
      if (!btn || (btn as HTMLButtonElement).disabled) return;
      const rect = btn.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height) * 2.1;
      const ink = document.createElement('span');
      ink.className = 'ripple-ink';
      ink.style.width = `${size}px`;
      ink.style.height = `${size}px`;
      ink.style.left = `${e.clientX - rect.left - size / 2}px`;
      ink.style.top = `${e.clientY - rect.top - size / 2}px`;
      btn.appendChild(ink);
      window.setTimeout(() => ink.remove(), 620);
    },
    { passive: true },
  );
}
