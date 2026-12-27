import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from '@peigexing/auth-kit/vue';

const router = createRouter({
  // 线上部署在子路径 /fit/：构建时 VITE_BASE=/fit/，import.meta.env.BASE_URL 即 /fit/
  history: createWebHistory(import.meta.env.BASE_URL),
  scrollBehavior() {
    return { top: 0 };
  },
  routes: [
    { path: '/', name: 'home', component: () => import('@/views/HomeView.vue'), meta: { nav: 'home' } },
    {
      path: '/calendar',
      name: 'calendar',
      component: () => import('@/views/CalendarView.vue'),
      meta: { nav: 'calendar', auth: true },
    },
    {
      path: '/stats',
      name: 'stats',
      component: () => import('@/views/StatsView.vue'),
      meta: { nav: 'me', auth: true },
    },
    {
      path: '/leaderboard',
      name: 'leaderboard',
      component: () => import('@/views/LeaderboardView.vue'),
      meta: { nav: 'leaderboard', auth: true },
    },
    {
      path: '/messages',
      name: 'messages',
      component: () => import('@/views/MessagesView.vue'),
      meta: { nav: 'messages', auth: true },
    },
    {
      path: '/messages/:id',
      name: 'message-thread',
      component: () => import('@/views/MessageThreadView.vue'),
      meta: { nav: 'messages', auth: true },
    },
    { path: '/me', name: 'me', component: () => import('@/views/MeView.vue'), meta: { nav: 'me', auth: true } },
    {
      path: '/terms',
      name: 'terms',
      component: () => import('@/views/TermsView.vue'),
      props: { kind: 'terms' },
      meta: { bare: true },
    },
    {
      path: '/privacy',
      name: 'privacy',
      component: () => import('@/views/TermsView.vue'),
      props: { kind: 'privacy' },
      meta: { bare: true },
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});

/**
 * 需要登录的页面：游客进入时先弹出共享登录弹窗（与主站 / 游戏同一套 LoginSheet），
 * 关闭弹窗后页面仍展示登录引导，登录成功后当前页通过 watch(auth.user) 自动加载。
 */
router.beforeEach((to) => {
  if (to.meta.auth) {
    try {
      const auth = useAuthStore();
      if (!auth.user && !auth.sheetOpen) auth.openLogin();
    } catch {
      /* pinia 尚未激活时忽略 */
    }
  }
  return true;
});

export default router;
