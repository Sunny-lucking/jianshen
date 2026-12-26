<script setup lang="ts">
import { toasts } from '@/stores/toast';
</script>

<template>
  <div class="toasts" aria-live="polite">
    <TransitionGroup name="toast">
      <div v-for="t in toasts" :key="t.id" class="toast" :class="t.kind">{{ t.text }}</div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toasts {
  position: fixed;
  top: 18px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 200;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  pointer-events: none;
  width: max-content;
  max-width: calc(100vw - 32px);
}

.toast {
  padding: 9px 16px;
  border-radius: 999px;
  background: rgba(27, 27, 31, 0.92);
  color: #fff;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.5;
  box-shadow: var(--shadow-2);
  text-align: center;
  backdrop-filter: blur(8px);
}

.toast.success {
  background: rgba(22, 163, 74, 0.95);
}

.toast.error {
  background: rgba(225, 29, 72, 0.95);
}

.toast-enter-active {
  transition: opacity 0.22s ease, transform 0.3s cubic-bezier(0.2, 1.3, 0.4, 1);
}

.toast-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
  position: absolute;
}

.toast-enter-from {
  opacity: 0;
  transform: translateY(-16px) scale(0.9);
}

.toast-leave-to {
  opacity: 0;
  transform: translateY(-10px) scale(0.95);
}

.toast-move {
  transition: transform 0.24s ease;
}
</style>
