<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{ name?: string; color?: string | null; src?: string | null; size?: number }>(),
  { name: '', color: null, src: null, size: 34 },
);

const initial = computed(() => (props.name || '健').trim().slice(0, 1));
const style = computed(() => ({
  width: `${props.size}px`,
  height: `${props.size}px`,
  fontSize: `${Math.max(11, Math.round(props.size * 0.42))}px`,
  background: props.src ? '#f1f1f4' : props.color || 'var(--brand)',
}));
</script>

<template>
  <span class="avatar" :style="style">
    <img v-if="src" :src="src" :alt="name" />
    <template v-else>{{ initial }}</template>
  </span>
</template>

<style scoped>
.avatar {
  display: inline-grid;
  place-items: center;
  border-radius: 50%;
  color: #fff;
  font-weight: 700;
  overflow: hidden;
  flex: none;
  line-height: 1;
  user-select: none;
}

.avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
