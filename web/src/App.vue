<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue';
import { useRoute } from 'vue-router';
import { AppHeader, LoginSheet, MessageDialog, useAuthStore, useMessagesStore, type HeaderBrand } from '@peigexing/auth-kit/vue';
import MobileTabBar from '@/components/MobileTabBar.vue';
import ToastStack from '@/components/ToastStack.vue';

const route = useRoute();
const showFooter = computed(() => !route.meta.bare);

// 共享头部（@peigexing/auth-kit/vue 的 AppHeader，与「小账本」同款；左上角培歌行标识参考「黄金矿工 / 来找茬」）：
// 左品牌 = 字标「健」+ 培歌行 / 每日健身打卡 · FITNESS，点击回主站；右任意门 / 登录 / 头像
const brand: HeaderBrand = {
  mark: '健',
  name: '培歌行',
  sub: '每日健身打卡 · FITNESS',
  ariaLabel: '培歌行首页',
  to: 'https://123.249.108.2',
};
const auth = useAuthStore();
const messages = useMessagesStore();
const navs = computed(() => [
  { key: 'home', label: '今日', to: '/' },
  { key: 'calendar', label: '日历', to: '/calendar' },
  { key: 'leaderboard', label: '排行', to: '/leaderboard' },
  { key: 'stats', label: '统计', to: '/stats' },
  {
    key: 'messages',
    label: '消息',
    to: '/messages',
    badge: messages.unread > 0 ? messages.unread : undefined,
  },
]);
// 未读消息轮询：登录后开始，退出清零
watch(
  () => auth.user?.id,
  (id) => {
    if (id) messages.startPolling();
    else {
      messages.stopPolling();
      messages.unread = 0;
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => messages.stopPolling());
// 统计页 route.meta.nav 是 'me'（底部 Tab 归属我的），桌面顶栏按路径单独点亮「统计」
const current = computed(() => (route.path.startsWith('/stats') ? 'stats' : String(route.meta.nav || 'home')));
</script>

<template>
  <AppHeader :brand="brand" :nav="navs" :current="current" guide-key="fit" />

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
  <MessageDialog app-name="每日健身打卡" />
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
