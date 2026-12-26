<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { AppHeader, LoginSheet } from '@peigexing/auth-kit/vue';
import MobileTabBar from '@/components/MobileTabBar.vue';
import ToastStack from '@/components/ToastStack.vue';

const route = useRoute();
const showFooter = computed(() => !route.meta.bare);

// 共享头部（@peigexing/auth-kit/vue 的 AppHeader，与「小账本」同款）：品牌 + 桌面导航 + 任意门/头像
const brand = { mark: '健', name: '每日健身打卡', sub: '每天动一动，把健身变成习惯', ariaLabel: '每日健身打卡首页' };
const navs = [
  { key: 'home', label: '今日', to: '/' },
  { key: 'calendar', label: '日历', to: '/calendar' },
  { key: 'leaderboard', label: '排行', to: '/leaderboard' },
  { key: 'stats', label: '统计', to: '/stats' },
];
// 统计页 route.meta.nav 是 'me'（底部 Tab 归属我的），桌面顶栏按路径单独点亮「统计」
const current = computed(() => (route.path.startsWith('/stats') ? 'stats' : String(route.meta.nav || 'home')));
</script>

<template>
  <AppHeader :brand="brand" :nav="navs" :current="current" />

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
