<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import AppIcon from './AppIcon.vue';

withDefaults(defineProps<{ photos: string[]; size?: 'sm' | 'md' }>(), { size: 'md' });

const preview = ref('');

function open(url: string) {
  preview.value = url;
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') preview.value = '';
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <div v-if="photos.length" class="pg" :class="[`n-${Math.min(photos.length, 3)}`, size]">
    <button
      v-for="(url, i) in photos.slice(0, 3)"
      :key="url"
      type="button"
      class="pg-item"
      :title="`查看第 ${i + 1} 张照片`"
      @click="open(url)"
    >
      <img :src="url" alt="打卡照片" loading="lazy" />
    </button>
  </div>

  <Teleport to="body">
    <Transition name="pgf">
      <div v-if="preview" class="pg-viewer" role="dialog" aria-modal="true" aria-label="照片预览" @click="preview = ''">
        <button type="button" class="pg-close" aria-label="关闭预览" @click.stop="preview = ''">
          <AppIcon name="close" :size="18" />
        </button>
        <img :src="preview" alt="打卡照片" @click.stop />
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.pg {
  display: grid;
  gap: 6px;
  max-width: 100%;
}

.pg.n-1 {
  grid-template-columns: minmax(0, 260px);
}

.pg.n-2 {
  grid-template-columns: repeat(2, minmax(0, 104px));
}

.pg.n-3 {
  grid-template-columns: repeat(3, minmax(0, 104px));
}

.pg.sm.n-1 {
  grid-template-columns: minmax(0, 200px);
}

.pg.sm.n-2 {
  grid-template-columns: repeat(2, minmax(0, 88px));
}

.pg.sm.n-3 {
  grid-template-columns: repeat(3, minmax(0, 88px));
}

.pg-item {
  position: relative;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: 12px;
  overflow: hidden;
  background: var(--bg-3);
  aspect-ratio: 1 / 1;
  cursor: zoom-in;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}

.pg-item:hover {
  box-shadow: var(--shadow-2);
}

.pg-item:active {
  transform: scale(0.98);
}

.pg.n-1 .pg-item {
  aspect-ratio: 4 / 3;
  border-radius: 14px;
}

.pg-item img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  animation: pg-img-in 0.42s ease both;
}

@keyframes pg-img-in {
  from {
    opacity: 0;
    transform: scale(1.05);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

.pgf-enter-active,
.pgf-leave-active {
  transition: opacity 0.18s ease;
}

.pgf-enter-from,
.pgf-leave-to {
  opacity: 0;
}

.pg-viewer {
  position: fixed;
  inset: 0;
  z-index: 300;
  background: rgba(12, 12, 16, 0.86);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 28px;
  cursor: zoom-out;
  backdrop-filter: blur(4px);
}

.pg-viewer img {
  max-width: min(92vw, 980px);
  max-height: 86vh;
  width: auto;
  height: auto;
  border-radius: 14px;
  object-fit: contain;
  box-shadow: var(--shadow-3);
  cursor: default;
  background: #111;
  animation: pg-zoom 0.28s cubic-bezier(0.2, 0.9, 0.3, 1.04) both;
}

@keyframes pg-zoom {
  from {
    opacity: 0;
    transform: scale(0.84);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

.pg-close {
  position: absolute;
  top: 18px;
  right: 18px;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.16);
  color: #fff;
  display: grid;
  place-items: center;
  backdrop-filter: blur(6px);
  transition: background 0.15s ease;
}

.pg-close:hover {
  background: rgba(255, 255, 255, 0.28);
}

.pg-viewer .pg-close {
  animation: pg-zoom 0.3s ease 0.08s both;
}

@media (max-width: 640px) {
  .pg.n-1 {
    grid-template-columns: minmax(0, 230px);
  }

  .pg.n-2 {
    grid-template-columns: repeat(2, minmax(0, 96px));
  }

  .pg.n-3 {
    grid-template-columns: repeat(3, minmax(0, 92px));
  }
}
</style>
