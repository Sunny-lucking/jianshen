<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { AuthButton } from '@peigexing/auth-kit/vue';

const route = useRoute();
// 页面滚动后顶栏渐显阴影与实底，增加层次感
const scrolled = ref(false);
function onScroll() {
  scrolled.value = window.scrollY > 6;
}
onMounted(() => {
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
});
onBeforeUnmount(() => window.removeEventListener('scroll', onScroll));

const navs = [
  { key: 'home', label: '今日', to: '/' },
  { key: 'calendar', label: '日历', to: '/calendar' },
  { key: 'leaderboard', label: '排行', to: '/leaderboard' },
  { key: 'stats', label: '统计', to: '/stats' },
];

const current = computed(() => String(route.meta.nav || 'home'));
</script>

<template>
  <header class="header" :class="{ scrolled }">
    <div class="container inner">
      <RouterLink to="/" class="logo" aria-label="每日健身打卡首页">
        <span class="mark">健</span>
        <span class="word">每日健身打卡</span>
      </RouterLink>

      <nav class="nav" aria-label="主导航">
        <RouterLink
          v-for="n in navs"
          :key="n.key"
          :to="n.to"
          class="nav-item"
          :class="{ active: current === n.key }"
        >
          {{ n.label }}
        </RouterLink>
      </nav>

      <div class="actions">
        <AuthButton />
      </div>
    </div>
  </header>
</template>

<style scoped>
.header {
  position: sticky;
  top: 0;
  z-index: 60;
  height: var(--header-h);
  background: rgba(255, 255, 255, 0.88);
  backdrop-filter: saturate(180%) blur(14px);
  border-bottom: 1px solid var(--line);
  transition: background 0.25s ease, box-shadow 0.25s ease, border-color 0.25s ease;
}

.header.scrolled {
  background: rgba(255, 255, 255, 0.96);
  border-bottom-color: transparent;
  box-shadow: 0 6px 20px rgba(20, 16, 24, 0.08);
}

.inner {
  height: 100%;
  display: flex;
  align-items: center;
  gap: 22px;
}

.logo {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.mark {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  background: var(--brand);
  color: #fff;
  font-size: 17px;
  font-weight: 700;
  display: grid;
  place-items: center;
  box-shadow: 0 4px 12px rgba(255, 43, 78, 0.28);
}

.word {
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.nav {
  display: flex;
  align-items: center;
  gap: 4px;
}

.nav-item {
  display: inline-flex;
  align-items: center;
  height: 34px;
  padding: 0 13px;
  border-radius: 999px;
  font-size: 14px;
  font-weight: 500;
  color: var(--ink-2);
  transition: background 0.15s ease, color 0.15s ease;
}

.nav-item:hover {
  background: var(--bg-3);
  color: var(--ink);
}

.nav-item.active {
  color: var(--brand);
  background: var(--brand-soft);
  font-weight: 600;
}

.actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

@media (max-width: 640px) {
  .header {
    background: rgba(255, 255, 255, 0.95);
  }

  /* 底部 Tab 栏承担导航，顶栏只留 Logo 和共享登录按钮 */
  .nav {
    display: none;
  }

  .inner {
    gap: 8px;
  }

  .mark {
    width: 26px;
    height: 26px;
    border-radius: 8px;
    font-size: 15px;
  }

  .word {
    font-size: 16px;
  }

  .logo {
    min-width: 0;
  }
}
</style>
