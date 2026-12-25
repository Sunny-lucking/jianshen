<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';

const props = withDefaults(
  defineProps<{ open: boolean; title: string; text?: string; confirmText?: string; danger?: boolean; busy?: boolean }>(),
  { text: '', confirmText: '确定', danger: false, busy: false },
);
const emit = defineEmits<{ (e: 'confirm'): void; (e: 'cancel'): void }>();

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open) emit('cancel');
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <Teleport to="body">
    <Transition name="overlay">
      <div v-if="open" class="overlay" @click.self="emit('cancel')">
        <section class="sheet-panel confirm" role="alertdialog" aria-modal="true" :aria-label="title">
          <h3>{{ title }}</h3>
          <p v-if="text">{{ text }}</p>
          <div class="actions">
            <button type="button" class="btn btn-ghost" :disabled="busy" @click="emit('cancel')">取消</button>
            <button type="button" class="btn" :class="danger ? 'btn-danger' : 'btn-primary'" :disabled="busy" @click="emit('confirm')">
              {{ busy ? '处理中…' : confirmText }}
            </button>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.overlay-enter-active,
.overlay-leave-active {
  transition: opacity 0.18s ease;
}

.overlay-enter-from,
.overlay-leave-to {
  opacity: 0;
}

.confirm {
  width: min(360px, 100%);
  padding: 22px 20px 18px;
}

.confirm h3 {
  font-size: 17px;
  font-weight: 700;
  line-height: 1.4;
}

.confirm p {
  margin-top: 8px;
  font-size: 13.5px;
  color: var(--ink-2);
  line-height: 1.65;
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 18px;
}
</style>
