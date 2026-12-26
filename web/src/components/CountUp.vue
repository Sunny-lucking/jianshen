<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

/**
 * 数字滚动（count-up）：值变化时在 duration 内从旧值缓动到新值（easeOutCubic）。
 * - 首屏从 0 滚到目标值；后续值变化从旧值滚到新值
 * - `prefers-reduced-motion: reduce` 时直接显示目标值
 */
const props = withDefaults(defineProps<{ value: number; duration?: number }>(), { duration: 420 });

const display = ref(0);
let raf = 0;
let from = 0;
let to = 0;
let startAt = 0;
let dur = props.duration;

function reduced(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function tick(now: number) {
  const t = Math.min(1, (now - startAt) / dur);
  const eased = 1 - Math.pow(1 - t, 3);
  display.value = Math.round(from + (to - from) * eased);
  if (t < 1) raf = requestAnimationFrame(tick);
  else raf = 0;
}

function animate(next: number, instantFrom?: number) {
  cancelAnimationFrame(raf);
  raf = 0;
  to = Math.round(Number(next) || 0);
  if (reduced()) {
    display.value = to;
    return;
  }
  from = instantFrom != null ? instantFrom : display.value;
  if (from === to) {
    display.value = to;
    return;
  }
  dur = props.duration;
  startAt = performance.now();
  raf = requestAnimationFrame(tick);
}

onMounted(() => animate(props.value, 0));
watch(
  () => props.value,
  (v) => animate(v),
);
onBeforeUnmount(() => cancelAnimationFrame(raf));
</script>

<template>
  <span class="count-up">{{ display }}</span>
</template>

<style scoped>
.count-up {
  font-variant-numeric: tabular-nums;
}
</style>
