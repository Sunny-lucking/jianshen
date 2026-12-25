<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { LoginSheet } from '@peigexing/auth-kit/vue';
import AppHeader from '@/components/AppHeader.vue';
import MobileTabBar from '@/components/MobileTabBar.vue';
import ToastStack from '@/components/ToastStack.vue';

const route = useRoute();
const showFooter = computed(() => !route.meta.bare);
</script>

<template>
  <AppHeader />

  <router-view v-slot="{ Component, route: r }">
    <transition name="page" mode="out-in">
      <component :is="Component" :key="r.path" />
    </transition>
  </router-view>

  <MobileTabBar />

  <footer v-if="showFooter" class="site-foot">
    <div class="container foot-inner">
      <div class="row gap-8">
        <span class="mark">健</span>
        <span class="bold">每日健身打卡</span>
      </div>
      <p class="copy">© 2026 每日健身打卡 · 统一登录由培歌行提供</p>
    </div>
  </footer>

  <LoginSheet />
  <ToastStack />
</template>

<style scoped>
.site-foot {
  border-top: 1px solid var(--line);
  background: var(--bg-2);
  padding: 24px 0 32px;
}

.foot-inner {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.mark {
  width: 22px;
  height: 22px;
  border-radius: 7px;
  background: var(--brand);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  display: grid;
  place-items: center;
}

.copy {
  font-size: 12px;
  color: var(--muted);
}

@media (max-width: 640px) {
  .site-foot {
    display: none;
  }
}
</style>
