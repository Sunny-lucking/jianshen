import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { configureAuthKit, configureMessages, useAuthStore } from '@peigexing/auth-kit/vue';
import App from './App.vue';
import router from './router';
import { setUnauthorizedHandler } from './api/client';
import { toast } from './stores/toast';
import { installRipple } from './lib/motion';
import './styles/global.css';
import '@peigexing/auth-kit/vue/style.css';

const app = createApp(App);
const pinia = createPinia();
app.use(pinia);
installRipple();

// 共享登录：注入 API 前缀（同源，''）与 toast 适配；登录弹窗、登录态由 @peigexing/auth-kit 维护
configureAuthKit({
  baseUrl: '',
  toast: (text, kind) => toast(text, kind === 'success' ? 'success' : 'info'),
});
// 公共消息模块走主站接口（线上同源 /api，本地 Vite 代理到主站 8787）
configureMessages({ baseUrl: '/api' });

// 业务接口返回 401（会话失效 / 游客访问受限页）时自动弹共享登录弹窗
setUnauthorizedHandler(() => {
  const auth = useAuthStore(pinia);
  if (!auth.sheetOpen) auth.openLogin();
});

// 先用共享 Cookie 同步一次登录态（GET /api/auth/me），再安装路由并挂载：
// 这样直接打开 /me、/calendar 等需登录页面时，路由守卫不会在登录态还没同步完时误弹登录弹窗
const auth = useAuthStore(pinia);
auth
  .refresh()
  .catch(() => undefined)
  .finally(() => {
    app.use(router);
    app.mount('#app');
  });
