<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useMessagesStore } from '@peigexing/auth-kit/vue';
import AppIcon from './AppIcon.vue';

const route = useRoute();
const messages = useMessagesStore();
// 聊天页有自己的输入区，底部 Tab 隐藏（与主站一致）
const hidden = computed(() => route.name === 'message-thread');

const tabs = [
  { key: 'home', to: '/', label: '今日', icon: 'home' },
  { key: 'calendar', to: '/calendar', label: '日历', icon: 'calendar' },
  { key: 'leaderboard', to: '/leaderboard', label: '排行', icon: 'trophy' },
  { key: 'messages', to: '/messages', label: '消息', icon: 'chat', badge: true },
  { key: 'me', to: '/me', label: '我的', icon: 'user' },
];

const current = computed(() => String(route.meta.nav || 'home'));
</script>

<template>
  <nav v-if="!hidden" class="tabbar" aria-label="底部导航">
    <RouterLink
      v-for="t in tabs"
      :key="t.key"
      :to="t.to"
      class="tab"
      :class="{ on: current === t.key }"
    >
      <AppIcon :name="t.icon" :size="22" />
      <span>{{ t.label }}</span>
      <i v-if="t.badge && messages.unread > 0" class="tab-badge">{{ messages.unread > 99 ? '99+' : messages.unread }}</i>
    </RouterLink>
  </nav>
</template>

<style scoped>
.tabbar {
  display: none;
}

@media (max-width: 640px) {
  .tabbar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 70;
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    align-items: center;
    height: calc(var(--tab-h) + env(safe-area-inset-bottom));
    padding-bottom: env(safe-area-inset-bottom);
    background: rgba(255, 255, 255, 0.97);
    border-top: 1px solid var(--line);
    backdrop-filter: saturate(180%) blur(14px);
  }

  .tab {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    height: 100%;
    font-size: 10.5px;
    color: var(--ink-3);
    transition: color 0.15s ease;
  }

  .tab.on {
    color: var(--ink);
    font-weight: 600;
  }

  .tab-badge {
    position: absolute;
    top: 2px;
    left: 50%;
    margin-left: 6px;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: 999px;
    background: var(--brand);
    color: #fff;
    font-size: 10px;
    font-style: normal;
    font-weight: 700;
    line-height: 16px;
    text-align: center;
    box-sizing: border-box;
  }

  .tab :deep(svg) {
    transition: transform 0.18s ease;
  }

  .tab:active :deep(svg) {
    transform: scale(0.88);
  }

  .tab.on :deep(svg) {
    color: var(--brand);
    animation: tab-pop 0.36s cubic-bezier(0.2, 1.5, 0.4, 1) both;
  }

  @keyframes tab-pop {
    0% { transform: translateY(0) scale(1); }
    45% { transform: translateY(-4px) scale(1.16); }
    100% { transform: translateY(0) scale(1); }
  }
}
</style>
