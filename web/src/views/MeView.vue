<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@peigexing/auth-kit/vue';
import { api, ApiError } from '@/api/client';
import type { Achievement, Goal, MeResponse } from '@/types';
import AppIcon from '@/components/AppIcon.vue';
import CountUp from '@/components/CountUp.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import { toast } from '@/stores/toast';
import { requestNotifyPermission } from '@/lib/reminder';

const auth = useAuthStore();
const router = useRouter();

const me = ref<MeResponse | null>(null);
const badges = ref<Achievement[]>([]);
// 进度条入场动画开关：数据渲染时先以 0% 挂载，下一帧置 true 让宽度过渡到真实百分比
const armed = ref(false);
const loading = ref(false);
const busyKey = ref<string | null>(null);
const loggingOut = ref(false);

// 主站个人页（线上同域 /me；本地开发主站在 5173）
const mainMeUrl = import.meta.env.DEV ? 'http://localhost:5173/me' : '/me';

const GOALS: { code: Goal; label: string }[] = [
  { code: 'lose_fat', label: '减脂' },
  { code: 'muscle_gain', label: '增肌' },
  { code: 'keep_fit', label: '保持' },
  { code: 'endurance', label: '耐力' },
];
const GOAL_LABEL: Record<string, string> = { lose_fat: '减脂', muscle_gain: '增肌', keep_fit: '保持', endurance: '耐力' };

const unlockedCount = computed(() => badges.value.filter((b) => b.unlocked).length);
const unlockedPct = computed(() => (badges.value.length ? Math.round((unlockedCount.value / badges.value.length) * 100) : 0));
/** 当前有效连续天数（头像旁连续徽章 / 个人主页头部用） */
const streak = computed(() => Number(me.value?.stats?.currentStreak) || 0);

/* ---------- 成就墙（100 枚 / 10 个分类） ---------- */
// 当前筛选的分类（'all' = 全部，按分类分组展示；其余为单个分类）
const achCat = ref('all');
// 服务端返回的分类顺序与文案（累计打卡 / 连续打卡 / 训练时长 / ...）
const badgeCategories = ref<{ key: string; label: string }[]>([]);
const achGroups = computed(() => {
  const cats = badgeCategories.value.length
    ? badgeCategories.value
    : Array.from(new Set(badges.value.map((b) => b.category || 'other'))).map((key) => ({ key, label: key }));
  return cats
    .map((c) => {
      const items = badges.value.filter((b) => (b.category || 'other') === c.key);
      return { key: c.key, label: c.label, items, done: items.filter((b) => b.unlocked).length };
    })
    .filter((g) => g.items.length > 0);
});
const visibleAchGroups = computed(() =>
  achCat.value === 'all' ? achGroups.value : achGroups.value.filter((g) => g.key === achCat.value),
);

function achPct(b: Achievement): number {
  const cur = b.progress?.current ?? 0;
  const target = b.progress?.target ?? 0;
  if (target <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((cur / target) * 100)));
}

/**
 * 目标体重进度条：起点体重（startWeightKg）→ 当前体重（weightKg）→ 目标体重（targetWeightKg）
 * - 服务端维护：在「统计」记录体重后，当前体重自动同步为最新一条记录；第一次记录体重前的资料体重会记为起点
 *   （先填 79 再记录 78.5 → 起点 79，进度立刻可见；后续每次记录都会推动进度条）
 * - 手动编辑健身资料的「体重」也会参与计算（还没记录过体重时，把体重从 A 改成 B 会把 A 记为起点）
 */
const weightProgress = computed(() => {
  const p = me.value?.profile;
  if (!p || p.weightKg == null || p.targetWeightKg == null) return null;
  const cur = Number(p.weightKg);
  const target = Number(p.targetWeightKg);
  const diff = cur - target;
  const curText = cur.toFixed(1);
  const targetText = target.toFixed(1);
  if (Math.abs(diff) < 0.05) {
    return { pct: 100, cur: curText, target: targetText, caption: '已达成目标体重', note: '继续保持，稳住状态', reached: true };
  }
  const absDiff = Math.abs(diff).toFixed(1);
  const caption = diff > 0 ? `还差 ${absDiff} kg 减到目标` : `还差 ${absDiff} kg 增到目标`;
  const start = p.startWeightKg != null ? Number(p.startWeightKg) : null;
  let pct = 0;
  if (start != null && Math.abs(start - target) >= 0.05) {
    const totalSpan = Math.abs(start - target);
    const movedRightWay = (start > target && cur < start) || (start < target && cur > start);
    if (movedRightWay) pct = Math.max(0, Math.min(100, Math.round((Math.abs(start - cur) / totalSpan) * 100)));
  }
  let note: string;
  if (start == null) note = '在「统计」记录一次体重后，这里会自动显示进度';
  else if (pct <= 0) note = `起点 ${start.toFixed(1)} kg · 再记录一次体重就会开始推进`;
  else note = `起点 ${start.toFixed(1)} kg`;
  return { pct, cur: curText, target: targetText, caption, note, reached: false };
});

async function load() {
  if (!auth.user) {
    me.value = null;
    badges.value = [];
    return;
  }
  loading.value = true;
  try {
    const [m, b] = await Promise.all([api.me(), api.achievements()]);
    me.value = m;
    badges.value = b.badges;
    badgeCategories.value = b.categories || [];
    // 若当前选中的分类已不存在（例如服务端分类调整），回到「全部」
    if (achCat.value !== 'all' && !b.categories.some((c) => c.key === achCat.value)) achCat.value = 'all';
    armed.value = false;
    await nextTick();
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        armed.value = true;
      });
    });
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 401)) toast('加载失败，请稍后重试', 'error');
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  if (auth.user) void load();
});

watch(
  () => auth.user?.id,
  (id, old) => {
    if (id) void load();
    else if (old) {
      me.value = null;
      badges.value = [];
      badgeCategories.value = [];
      achCat.value = 'all';
      armed.value = false;
      editOpen.value = false;
      feedbackOpen.value = false;
    }
  },
);

/* ------------------------------ 设置 ------------------------------ */
/** 在培歌行壳 App 里时，把提醒设置同步给壳（壳用本地通知做后台/关闭后的提醒） */
function syncShellReminder(s: { remindEnabled: boolean; remindTime: string }) {
  try {
    const bridge = (window as unknown as { PeigexingShell?: { setReminder?: (enabled: boolean, time: string, checkedToday: boolean, streak: number) => void } }).PeigexingShell;
    if (bridge && typeof bridge.setReminder === 'function') {
      bridge.setReminder(Boolean(s.remindEnabled), s.remindTime || '20:00', Boolean(me.value?.stats?.checkedInToday), Number(me.value?.stats?.currentStreak || 0));
    }
  } catch {
    /* 非壳环境：忽略 */
  }
}

async function toggleSetting(key: 'remindEnabled' | 'leaderboardVisible' | 'feedVisible') {
  if (!me.value?.settings || busyKey.value) return;
  const prev = me.value.settings[key];
  busyKey.value = key;
  // 开启提醒时先申请浏览器通知权限（必须在用户点击的调用链里尽早触发）；用户不允许也不影响保存，改为页面内提醒
  let notifyPerm: Awaited<ReturnType<typeof requestNotifyPermission>> | null = null;
  if (key === 'remindEnabled' && !prev) notifyPerm = await requestNotifyPermission();
  me.value.settings = { ...me.value.settings, [key]: !prev };
  try {
    const res = await api.updateSettings({ [key]: !prev });
    me.value.settings = res.settings;
    if (key === 'leaderboardVisible') toast(res.settings.leaderboardVisible ? '已开启公开上榜' : '已关闭公开上榜，不再进入任何榜单', 'success');
    if (key === 'feedVisible') toast(res.settings.feedVisible ? '已公开我的打卡到首页' : '已关闭：历史与未来的打卡都不再出现在「大家的打卡」', 'success');
    if (key === 'remindEnabled') {
      if (!res.settings.remindEnabled) toast('已关闭每日提醒', 'success');
      else if (notifyPerm === 'granted') toast(`已开启每日提醒（${res.settings.remindTime}）：到点会弹系统通知（需页面保持打开或后台运行）`, 'success');
      else toast(`已开启每日提醒（${res.settings.remindTime}）：未授权浏览器通知，将在你打开页面时到点提醒`, 'info');
      syncShellReminder(res.settings);
    }
  } catch (err) {
    if (me.value?.settings) me.value.settings = { ...me.value.settings, [key]: prev };
    toast(err instanceof ApiError ? err.message : '保存失败，请稍后重试', 'error');
  } finally {
    busyKey.value = null;
  }
}

async function onRemindTimeChange(e: Event) {
  const value = (e.target as HTMLInputElement).value;
  if (!me.value?.settings || !/^\d{2}:\d{2}$/.test(value)) return;
  if (value === me.value.settings.remindTime) return;
  const prev = me.value.settings.remindTime;
  busyKey.value = 'remindTime';
  me.value.settings = { ...me.value.settings, remindTime: value };
  try {
    const res = await api.updateSettings({ remindTime: value });
    me.value.settings = res.settings;
    toast(`提醒时间已改为 ${res.settings.remindTime}`, 'success');
    syncShellReminder(res.settings);
  } catch (err) {
    if (me.value?.settings) me.value.settings = { ...me.value.settings, remindTime: prev };
    toast(err instanceof ApiError ? err.message : '保存失败，请稍后重试', 'error');
  } finally {
    busyKey.value = null;
  }
}

/* ------------------------------ 意见反馈 ------------------------------ */
const feedbackOpen = ref(false);
const fbContent = ref('');
const fbContact = ref('');
const fbError = ref('');
const sendingFeedback = ref(false);

function openFeedback() {
  fbContent.value = '';
  fbContact.value = '';
  fbError.value = '';
  feedbackOpen.value = true;
}

async function submitFeedback() {
  if (sendingFeedback.value) return;
  const content = fbContent.value.trim();
  if (!content) {
    fbError.value = '请填写反馈内容';
    return;
  }
  fbError.value = '';
  sendingFeedback.value = true;
  try {
    await api.sendFeedback({ content, contact: fbContact.value.trim(), page: router.currentRoute.value.fullPath });
    feedbackOpen.value = false;
    toast('感谢反馈，我们已经收到啦！', 'success');
  } catch (err) {
    fbError.value = err instanceof ApiError ? err.message : '提交失败，请稍后重试';
  } finally {
    sendingFeedback.value = false;
  }
}

/* ------------------------------ 编辑健身资料 ------------------------------ */
const editOpen = ref(false);
const editError = ref('');
const savingProfile = ref(false);
const editForm = reactive({ heightCm: '', weightKg: '', targetWeightKg: '', goal: 'keep_fit' as Goal });

function openEdit() {
  const p = me.value?.profile;
  if (!p) return;
  editForm.heightCm = p.heightCm != null ? String(p.heightCm) : '';
  editForm.weightKg = p.weightKg != null ? String(p.weightKg) : '';
  editForm.targetWeightKg = p.targetWeightKg != null ? String(p.targetWeightKg) : '';
  editForm.goal = p.goal || 'keep_fit';
  editError.value = '';
  editOpen.value = true;
}

async function saveProfile() {
  if (savingProfile.value) return;
  editError.value = '';
  savingProfile.value = true;
  try {
    const res = await api.updateProfile({
      heightCm: editForm.heightCm === '' ? null : Number(editForm.heightCm),
      weightKg: editForm.weightKg === '' ? null : Number(editForm.weightKg),
      targetWeightKg: editForm.targetWeightKg === '' ? null : Number(editForm.targetWeightKg),
      goal: editForm.goal,
    });
    if (me.value) me.value.profile = res.profile;
    editOpen.value = false;
    toast('健身资料已保存', 'success');
  } catch (err) {
    editError.value = err instanceof ApiError ? err.message : '保存失败，请稍后重试';
  } finally {
    savingProfile.value = false;
  }
}

async function logout() {
  if (loggingOut.value) return;
  loggingOut.value = true;
  try {
    await auth.logout();
    toast('已退出登录', 'success');
    void router.push('/');
  } finally {
    loggingOut.value = false;
  }
}
</script>

<template>
  <div class="page me-page">
    <div class="container">
      <div class="page-head">
        <h1 class="page-title">我的</h1>
        <p class="page-desc">账号资料来自培歌行统一账号（只读）；健身资料、提醒、公开开关、成就与协议都在这里。</p>
      </div>

      <!-- 游客 -->
      <div v-if="!auth.user" class="empty-login card">
        <span class="mark">健</span>
        <h2>登录后进入「我的」</h2>
        <p>健身资料、提醒时间、公开上榜 / 公开打卡开关、成就墙与补卡券都跟随培歌行统一账号保存。</p>
        <button type="button" class="btn btn-primary btn-lg" @click="auth.openLogin()">立即登录</button>
      </div>

      <div v-else-if="loading && !me" class="skeleton" style="height: 420px" />

      <div v-else-if="me" class="me-grid">
        <!-- 上：账号资料 + 健身资料 -->
        <div class="me-col me-top">
          <!-- 个人主页头部：头像 + 连续徽章 + 身份标签 + 个人成绩速览 -->
          <section class="card profile-card me-hero">
            <div class="hero-top">
              <div class="avatar-wrap">
                <UserAvatar
                  :name="me.user?.name || '健'"
                  :color="me.user?.avatarColor"
                  :src="me.user?.avatar"
                  :size="64"
                />
                <span v-if="streak > 0" class="streak-pill" :title="`已连续打卡 ${streak} 天`">
                  <AppIcon name="flame" :size="11" />
                  {{ streak }} 天
                </span>
                <span v-else class="streak-pill off">今天动一动</span>
              </div>
              <div class="grow hero-copy">
                <b class="profile-name">{{ me.user?.name || '健身用户' }}</b>
                <div class="hero-tags">
                  <span class="tag tag-brand">{{ GOAL_LABEL[me.profile?.goal || 'keep_fit'] || '保持' }}</span>
                  <span class="tiny muted">培歌行统一账号</span>
                </div>
                <span v-if="streak > 0" class="hero-slogan">已连续打卡 {{ streak }} 天，{{ me.stats?.checkedInToday ? '今天已打卡，继续保持！' : '今天还没打卡哦' }}</span>
                <span v-else class="hero-slogan">今天还没有打卡，动 10 分钟也算数～</span>
              </div>
              <a :href="mainMeUrl" target="_blank" rel="noopener" class="link-btn hero-edit">去主站改资料</a>
            </div>
            <div class="hero-stats">
              <RouterLink to="/stats" class="hero-stat">
                <b><CountUp :value="me.stats?.currentStreak ?? 0" /><small> 天</small></b>
                <span>连续打卡</span>
              </RouterLink>
              <RouterLink to="/stats" class="hero-stat">
                <b><CountUp :value="me.stats?.totalCount ?? 0" /><small> 天</small></b>
                <span>累计打卡</span>
              </RouterLink>
              <RouterLink to="/stats" class="hero-stat">
                <b><CountUp :value="me.stats?.longestStreak ?? 0" /><small> 天</small></b>
                <span>最长连续</span>
              </RouterLink>
              <RouterLink to="/stats" class="hero-stat">
                <b><CountUp :value="me.stats?.totalMinutes ?? 0" :duration="520" /><small> 分</small></b>
                <span>总时长</span>
              </RouterLink>
            </div>
          </section>

          <!-- 健身资料 -->
          <section class="card fit-card">
            <div class="row between gap-10">
              <span class="card-title">健身资料</span>
              <button type="button" class="link-btn" @click="openEdit"><AppIcon name="edit" :size="13" /> 编辑</button>
            </div>
            <div class="fit-grid">
              <div class="fit-item"><span>身高</span><b>{{ me.profile?.heightCm != null ? `${me.profile.heightCm} cm` : '未填写' }}</b></div>
              <div class="fit-item"><span>体重</span><b>{{ me.profile?.weightKg != null ? `${me.profile.weightKg} kg` : '未填写' }}</b></div>
              <div class="fit-item"><span>目标体重</span><b>{{ me.profile?.targetWeightKg != null ? `${me.profile.targetWeightKg} kg` : '未填写' }}</b></div>
              <div class="fit-item"><span>目标</span><b>{{ GOAL_LABEL[me.profile?.goal || 'keep_fit'] || '保持' }}</b></div>
            </div>
            <!-- 目标体重进度条：现在 → 目标 -->
            <div v-if="weightProgress" class="weight-prog" :class="{ reached: weightProgress.reached, armed }">
              <div class="wp-head">
                <span class="wp-end">现在 <b>{{ weightProgress.cur }} kg</b></span>
                <span class="wp-cap">{{ weightProgress.caption }}</span>
                <span class="wp-end right">目标 <b>{{ weightProgress.target }} kg</b></span>
              </div>
              <div class="wp-track" role="progressbar" :aria-valuenow="weightProgress.pct" aria-valuemin="0" aria-valuemax="100" :aria-label="`目标体重进度 ${weightProgress.pct}%`">
                <i :style="{ width: armed ? `${Math.max(weightProgress.pct, weightProgress.pct > 0 ? 6 : 0)}%` : '0%' }" />
                <span v-if="weightProgress.pct > 0 && weightProgress.pct < 100" class="wp-flag" :class="{ show: armed }" :style="{ left: `${Math.max(weightProgress.pct, 6)}%` }" />
              </div>
              <div class="wp-foot">
                <span class="wp-note">{{ weightProgress.note }}</span>
                <b class="wp-pct"><CountUp :value="weightProgress.pct" :duration="720" />%</b>
              </div>
            </div>
            <div v-else class="fit-goal-empty">
              <AppIcon name="scale" :size="14" />
              <span>填写体重与目标体重后，会显示目标进度条</span>
              <button type="button" class="link-btn" @click="openEdit">去填写</button>
            </div>
          </section>

        </div>

        <!-- 中：成就墙 / 数据小计 / 说明（桌面端在右栏） -->
        <aside class="me-col me-side">
          <!-- 成就墙 -->
          <section class="card badge-card">
            <div class="row between">
              <span class="card-title">成就墙</span>
              <span class="tiny muted">已解锁 <b class="ach-count">{{ unlockedCount }}</b> / {{ badges.length || 100 }}</span>
            </div>
            <div class="badge-overall" role="progressbar" :aria-valuenow="unlockedPct" aria-valuemin="0" aria-valuemax="100" aria-label="成就解锁进度"><i :style="{ width: armed ? `${unlockedPct}%` : '0%' }" /></div>

            <!-- 分类筛选胶囊：全部 + 10 个分类（各带 已解锁/总数） -->
            <div class="ach-tabs" role="tablist" aria-label="成就分类">
              <button type="button" role="tab" class="ach-tab" :class="{ on: achCat === 'all' }" :aria-selected="achCat === 'all'" @click="achCat = 'all'">
                全部 <small>{{ unlockedCount }}/{{ badges.length }}</small>
              </button>
              <button
                v-for="g in achGroups"
                :key="g.key"
                type="button"
                role="tab"
                class="ach-tab"
                :class="{ on: achCat === g.key }"
                :aria-selected="achCat === g.key"
                @click="achCat = g.key"
              >
                {{ g.label }} <small>{{ g.done }}/{{ g.items.length }}</small>
              </button>
            </div>

            <!-- 分类分组：全部时显示每组标题，选中某分类时只显示该组 -->
            <div v-for="g in visibleAchGroups" :key="g.key" class="ach-group">
              <div v-if="achCat === 'all'" class="ach-group-head">
                <span class="ach-group-title">{{ g.label }}</span>
                <span class="tiny muted">{{ g.done }} / {{ g.items.length }}</span>
              </div>
              <div class="badges-grid">
                <div
                  v-for="(b, bi) in g.items"
                  :key="b.code"
                  class="ach"
                  :class="{ lock: !b.unlocked, done: b.unlocked }"
                  :style="{ '--i': Math.min(bi, 12) }"
                  :title="`${b.desc}${b.unlocked ? '（已解锁）' : `（进度 ${b.progress?.current ?? 0}/${b.progress?.target ?? 0}）`}`"
                >
                  <span class="ach-dot"><AppIcon :name="b.icon || 'trophy'" :size="19" /></span>
                  <span class="ach-name">{{ b.title }}</span>
                  <template v-if="!b.unlocked">
                    <span class="ach-prog"><i :style="{ width: armed ? `${achPct(b)}%` : '0%' }" /></span>
                    <span class="ach-num">{{ b.progress?.current ?? 0 }} / {{ b.progress?.target ?? 0 }}</span>
                  </template>
                  <span v-else class="ach-done"><AppIcon name="check" :size="10" /> 已解锁</span>
                </div>
              </div>
            </div>

            <span class="tiny muted">
              共 {{ badges.length || 100 }} 枚成就，分 {{ achGroups.length || 10 }} 类：累计打卡、连续打卡、训练时长、周期坚持、训练类型、习惯时刻、影像记录、足迹打卡、记录达人、多面手；解锁后永久保留，补卡不计入。
            </span>
          </section>

          <!-- 数据小计 -->
          <section class="card sum-card">
            <div class="row between">
              <span class="card-title">数据小计</span>
              <span class="tiny muted">截至 {{ me.today ? me.today : '' }}</span>
            </div>
            <div class="sum-grid">
              <div class="sum-item"><span>累计正式打卡</span><b>{{ me.stats?.totalDays ?? 0 }} 天</b></div>
              <div class="sum-item"><span>补卡</span><b>{{ me.stats?.makeupDays ?? 0 }} 天</b></div>
              <div class="sum-item"><span>最长连续</span><b>{{ me.stats?.longestStreak ?? 0 }} 天</b></div>
              <div class="sum-item"><span>总时长</span><b>{{ me.stats?.totalMinutes ?? 0 }} 分钟</b></div>
            </div>
          </section>
        </aside>

        <!-- 底：设置 + 协议 + 退出登录（手机上放到页面最底部） -->
        <div class="me-col me-bottom">
          <!-- 设置 -->
          <section class="card set-card">
            <div class="set-row">
              <div class="set-copy">
                <b class="set-title">每日提醒</b>
                <span class="tiny muted">默认 20:00；到点且今天还没打卡时提醒（页面打开时提醒，允许浏览器通知后可弹系统通知）</span>
              </div>
              <div class="row gap-8">
                <input
                  class="field time-input"
                  type="time"
                  :value="me.settings?.remindTime"
                  :disabled="busyKey === 'remindTime'"
                  aria-label="提醒时间"
                  @change="onRemindTimeChange"
                />
                <button
                  type="button"
                  class="switch"
                  :class="{ on: me.settings?.remindEnabled }"
                  role="switch"
                  :aria-checked="Boolean(me.settings?.remindEnabled)"
                  :disabled="busyKey === 'remindEnabled'"
                  @click="toggleSetting('remindEnabled')"
                />
              </div>
            </div>
            <div class="sep" />
            <div class="set-row">
              <div class="set-copy">
                <b class="set-title">公开上榜</b>
                <span class="tiny muted">开启后进入全站排行榜（周榜 / 连续榜 / 总榜），仅展示昵称头像与成绩</span>
              </div>
              <button
                type="button"
                class="switch"
                :class="{ on: me.settings?.leaderboardVisible }"
                role="switch"
                :aria-checked="Boolean(me.settings?.leaderboardVisible)"
                :disabled="busyKey === 'leaderboardVisible'"
                @click="toggleSetting('leaderboardVisible')"
              />
            </div>
            <div class="sep" />
            <div class="set-row">
              <div class="set-copy">
                <b class="set-title">公开我的打卡到首页</b>
                <span class="tiny muted">关闭后历史与未来打卡都不出现在「大家的打卡」，重新开启后恢复</span>
              </div>
              <button
                type="button"
                class="switch"
                :class="{ on: me.settings?.feedVisible }"
                role="switch"
                :aria-checked="Boolean(me.settings?.feedVisible)"
                :disabled="busyKey === 'feedVisible'"
                @click="toggleSetting('feedVisible')"
              />
            </div>
            <div class="sep" />
            <RouterLink to="/stats" class="set-row set-link">
              <div class="set-copy">
                <b class="set-title">统计与体重记录</b>
                <span class="tiny muted">查看 /stats 统计页，记录体重体脂</span>
              </div>
              <AppIcon name="chevron" :size="16" class="chev" />
            </RouterLink>
            <div class="sep" />
            <RouterLink to="/calendar" class="set-row set-link">
              <div class="set-copy">
                <b class="set-title">补卡券</b>
                <span class="tiny muted">余额 {{ me.settings?.makeupCards ?? 0 }} 张 · 每月 1 日发 1 张，上限 3 张 · 补卡入口在日历页</span>
              </div>
              <AppIcon name="chevron" :size="16" class="chev" />
            </RouterLink>
            <div class="sep" />
            <button type="button" class="set-row set-link set-btn" @click="openFeedback">
              <div class="set-copy">
                <b class="set-title">意见反馈</b>
                <span class="tiny muted">遇到问题或有建议？告诉我们</span>
              </div>
              <AppIcon name="chevron" :size="16" class="chev" />
            </button>
          </section>

          <!-- 协议 -->
          <nav class="legal-links" aria-label="协议与说明">
            <RouterLink to="/terms">用户协议</RouterLink>
            <span>·</span>
            <RouterLink to="/privacy">隐私政策</RouterLink>
            <span>·</span>
            <RouterLink to="/privacy#health">健康免责声明</RouterLink>
          </nav>

          <button type="button" class="btn btn-outline btn-block logout" :disabled="loggingOut" @click="logout">
            {{ loggingOut ? '退出中…' : '退出登录' }}
          </button>
        </div>
      </div>
    </div>

    <!-- 意见反馈 -->
    <Teleport to="body">
      <Transition name="overlay">
        <div v-if="feedbackOpen" class="overlay sheet-overlay" @click.self="feedbackOpen = false">
          <section class="sheet-panel fb-sheet" role="dialog" aria-modal="true" aria-label="意见反馈">
            <div class="sheet-handle" />
            <div class="sheet-head">
              <div>
                <h3>意见反馈</h3>
                <div class="sub">遇到的问题、想加的功能都可以说，我们会认真看每一条</div>
              </div>
              <button type="button" class="icon-btn" aria-label="关闭" @click="feedbackOpen = false"><AppIcon name="close" :size="18" /></button>
            </div>
            <div class="form-row">
              <label class="form-label" for="fb-content">反馈内容 <span class="fb-count">{{ fbContent.length }} / 500</span></label>
              <textarea id="fb-content" v-model="fbContent" class="field fb-textarea" rows="4" maxlength="500" placeholder="例如：定位获取不到 / 希望增加评论功能…" />
            </div>
            <div class="form-row">
              <label class="form-label" for="fb-contact">联系方式（选填）</label>
              <input id="fb-contact" v-model="fbContact" class="field" type="text" maxlength="80" placeholder="邮箱或微信，方便我们回复你" />
            </div>
            <div v-if="fbError" class="form-error">{{ fbError }}</div>
            <div class="row gap-10" style="margin-top: 16px">
              <button type="button" class="btn btn-ghost grow" :disabled="sendingFeedback" @click="feedbackOpen = false">取消</button>
              <button type="button" class="btn btn-primary grow" :disabled="sendingFeedback || !fbContent.trim()" @click="submitFeedback">
                {{ sendingFeedback ? '提交中…' : '提交反馈' }}
              </button>
            </div>
          </section>
        </div>
      </Transition>
    </Teleport>

    <!-- 编辑健身资料 -->
    <Teleport to="body">
      <Transition name="overlay">
        <div v-if="editOpen" class="overlay sheet-overlay" @click.self="editOpen = false">
          <section class="sheet-panel" role="dialog" aria-modal="true" aria-label="编辑健身资料">
            <div class="sheet-handle" />
            <div class="sheet-head">
              <div>
                <h3>编辑健身资料</h3>
                <div class="sub">身高、体重、目标用于展示与体重趋势参考</div>
              </div>
              <button type="button" class="icon-btn" aria-label="关闭" @click="editOpen = false"><AppIcon name="close" :size="18" /></button>
            </div>
            <div class="edit-grid">
              <div class="form-row">
                <label class="form-label" for="pf-height">身高（cm）</label>
                <input id="pf-height" v-model="editForm.heightCm" class="field" type="number" step="0.1" min="80" max="250" placeholder="如 175" />
              </div>
              <div class="form-row">
                <label class="form-label" for="pf-weight">体重（kg）</label>
                <input id="pf-weight" v-model="editForm.weightKg" class="field" type="number" step="0.1" min="25" max="300" placeholder="如 62.0" />
              </div>
              <div class="form-row">
                <label class="form-label" for="pf-target">目标体重（kg）</label>
                <input id="pf-target" v-model="editForm.targetWeightKg" class="field" type="number" step="0.1" min="25" max="300" placeholder="如 58.0" />
              </div>
              <div class="form-row">
                <label class="form-label" for="pf-goal">健身目标</label>
                <select id="pf-goal" v-model="editForm.goal" class="field">
                  <option v-for="g in GOALS" :key="g.code" :value="g.code">{{ g.label }}</option>
                </select>
              </div>
            </div>
            <div v-if="editError" class="form-error">{{ editError }}</div>
            <div class="row gap-10" style="margin-top: 16px">
              <button type="button" class="btn btn-ghost grow" :disabled="savingProfile" @click="editOpen = false">取消</button>
              <button type="button" class="btn btn-primary grow" :disabled="savingProfile" @click="saveProfile">
                {{ savingProfile ? '保存中…' : '保存' }}
              </button>
            </div>
          </section>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.page-head {
  margin-bottom: 16px;
}

.page-title {
  font-size: 24px;
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.3;
}

.page-desc {
  margin-top: 4px;
  font-size: 13px;
  color: var(--ink-3);
  max-width: 580px;
}

.me-grid {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* 手机端单列顺序：账号资料 + 健身资料 → 成就墙 / 数据小计 / 说明 → 设置 / 协议 / 退出登录（页面最底部） */
.me-col {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.profile-card.me-hero {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 16px 12px;
  background: linear-gradient(160deg, #fff5f2 0%, #ffffff 48%);
  border-color: #ffe1da;
  overflow: hidden;
}

.me-hero::after {
  content: '';
  position: absolute;
  right: -44px;
  top: -56px;
  width: 160px;
  height: 160px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 43, 78, 0.16) 0%, rgba(255, 43, 78, 0) 70%);
  pointer-events: none;
}

.hero-top {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: flex-start;
  gap: 14px;
}

.avatar-wrap {
  position: relative;
  flex: none;
  margin-bottom: 10px;
}

.streak-pill {
  position: absolute;
  left: 50%;
  bottom: -10px;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  border: 2px solid #fff;
  background: linear-gradient(135deg, #ff7a3d, var(--brand));
  color: #fff;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
  box-shadow: 0 3px 8px rgba(255, 43, 78, 0.32);
}

.streak-pill :deep(svg) {
  color: #ffe08a;
}

.streak-pill.off {
  background: #fff;
  color: var(--ink-3);
  border: 1px solid var(--line);
  box-shadow: none;
  font-weight: 600;
}

.hero-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding-top: 2px;
}

.profile-name {
  display: block;
  font-size: 19px;
  font-weight: 800;
  letter-spacing: -0.01em;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hero-tags {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.hero-slogan {
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.5;
}

.hero-edit {
  align-self: flex-start;
  font-size: 12px;
  margin-top: 1px;
}

.hero-stats {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
  padding-top: 11px;
  border-top: 1px dashed #ffd9d0;
}

.hero-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  padding: 4px 2px;
  border-radius: 10px;
  transition: background 0.15s ease;
}

.hero-stat:hover {
  background: rgba(255, 43, 78, 0.07);
}

.hero-stat b {
  font-size: 19px;
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.25;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.hero-stat b small {
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-3);
  letter-spacing: 0;
}

.hero-stat span {
  font-size: 11px;
  color: var(--ink-3);
  white-space: nowrap;
}

.link-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--brand);
  white-space: nowrap;
}

.link-btn:hover {
  color: var(--brand-dark);
}

.fit-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.fit-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px 12px;
}

.fit-item {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.fit-item span {
  font-size: 11.5px;
  color: var(--ink-3);
}

/* ---------- 目标体重进度条 ---------- */
.weight-prog {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--bg-2);
  border: 1px solid var(--line);
}

.weight-prog.reached {
  background: var(--ok-soft);
  border-color: #c8f0d6;
}

.wp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
  color: var(--ink-3);
}

.wp-head b {
  font-size: 13px;
  font-weight: 700;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.wp-end {
  flex: none;
  white-space: nowrap;
}

.wp-cap {
  flex: 1;
  text-align: center;
  font-size: 12px;
  font-weight: 700;
  color: var(--brand);
  line-height: 1.4;
}

.weight-prog.reached .wp-cap {
  color: #15803d;
}

.wp-track {
  position: relative;
  height: 10px;
  border-radius: 999px;
  background: #f2e7e5;
}

.wp-track i {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #ff9a7a, var(--brand));
  transition: width 0.5s cubic-bezier(0.2, 0.8, 0.3, 1);
}

.weight-prog.reached .wp-track {
  background: #cdeed9;
}

.weight-prog.reached .wp-track i {
  background: linear-gradient(90deg, #34d17c, #16a34a);
}

.wp-flag {
  position: absolute;
  top: 50%;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  border: 3px solid var(--brand);
  transform: translate(-50%, -50%);
  box-shadow: 0 2px 6px rgba(255, 43, 78, 0.3);
  box-sizing: border-box;
}

.wp-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.wp-note {
  font-size: 11px;
  color: var(--ink-3);
  line-height: 1.45;
}

.wp-pct {
  flex: none;
  font-size: 13px;
  font-weight: 800;
  color: var(--brand);
  font-variant-numeric: tabular-nums;
}

.weight-prog.reached .wp-pct {
  color: #15803d;
}

.fit-goal-empty {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--bg-2);
  font-size: 12px;
  line-height: 1.5;
  color: var(--ink-3);
}

.fit-goal-empty :deep(svg) {
  color: var(--brand);
  flex: none;
}

.fit-item b {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.set-card {
  padding: 4px 16px;
}

.set-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 11px 0;
}

.set-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.set-title {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink);
}

.set-link:hover .set-title {
  color: var(--brand);
}

/* 「意见反馈」是 button 形式的设置行：去掉按钮默认样式 */
.set-btn {
  width: 100%;
  border: 0;
  background: transparent;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.fb-count {
  float: right;
  font-weight: 400;
  color: var(--ink-3);
}

.fb-textarea {
  min-height: 104px;
  resize: vertical;
  line-height: 1.6;
}

.chev {
  color: var(--ink-3);
  flex: none;
}

.time-input {
  width: 104px;
  height: 34px;
  padding: 0 8px;
  font-size: 13px;
  border-radius: 10px;
  background: #fff;
}

.sep {
  height: 1px;
  background: var(--line);
}

.legal-links {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 12px;
  color: var(--ink-3);
  padding: 2px 0;
}

.legal-links a:hover {
  color: var(--brand);
}

.logout {
  color: var(--ink-2);
}

/* ---------- 右栏 ---------- */
.badge-card {
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.badge-overall {
  height: 6px;
  border-radius: 999px;
  background: var(--bg-3);
  overflow: hidden;
}

.badge-overall i {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #ff9a6a, var(--brand));
  transition: width 0.5s cubic-bezier(0.2, 0.8, 0.3, 1);
}

.ach-count {
  color: var(--brand);
  font-weight: 800;
}

/* 3 列徽章网格：已解锁彩色卡片 + 已解锁标记，未解锁灰态 + 进度条 + current/target */
.badges-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  text-align: center;
}

.ach {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 0;
  padding: 10px 6px 8px;
  border-radius: 12px;
}

.ach.done {
  background: linear-gradient(180deg, #fff7f5 0%, #ffffff 72%);
  border: 1px solid #ffe3dc;
}

.ach.lock {
  background: var(--bg-2);
  border: 1px solid var(--line);
}

.ach-dot {
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background: var(--bg-3);
  color: var(--muted);
  display: grid;
  place-items: center;
  flex: none;
  margin-bottom: 2px;
}

.ach.done .ach-dot {
  background: linear-gradient(140deg, #ff5a4e, var(--brand-dark));
  color: #fff;
  box-shadow: 0 5px 12px rgba(255, 43, 78, 0.26);
}

.ach-name {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--muted);
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

.ach.done .ach-name {
  color: var(--ink);
}

.ach-prog {
  width: 100%;
  max-width: 64px;
  height: 4px;
  border-radius: 999px;
  background: #e9e9ee;
  overflow: hidden;
  margin-top: 1px;
}

.ach-prog i {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #ffb7a8, #ff7a68);
}

.ach-num {
  font-size: 10px;
  color: var(--ink-3);
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}

.ach-done {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 10px;
  font-weight: 600;
  color: var(--brand);
  line-height: 1.2;
  margin-top: 1px;
}

.sum-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sum-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
}

.sum-item {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.sum-item span {
  font-size: 11.5px;
  color: var(--ink-3);
}

.sum-item b {
  font-size: 15px;
  font-weight: 700;
  white-space: nowrap;
}

/* ---------- 编辑弹层 ---------- */
.edit-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 12px;
}

.edit-grid .form-row {
  margin-bottom: 12px;
}

.overlay-enter-active,
.overlay-leave-active {
  transition: opacity 0.2s ease;
}

.overlay-enter-from,
.overlay-leave-to {
  opacity: 0;
}

@media (min-width: 920px) {
  /* 桌面端：左栏 = 上（账号 + 健身资料）+ 底（设置 / 协议 / 退出登录），右栏 = 成就墙 / 数据小计 / 说明 */
  .me-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
    grid-template-areas:
      'top side'
      'bottom side';
    align-items: start;
    gap: 12px 18px;
  }

  .me-top {
    grid-area: top;
  }

  .me-side {
    grid-area: side;
  }

  .me-bottom {
    grid-area: bottom;
  }
}

@media (max-width: 640px) {
  .page-title {
    font-size: 21px;
  }

  .fit-grid {
    grid-template-columns: repeat(3, 1fr);
    gap: 8px 10px;
  }

  .sum-grid {
    grid-template-columns: repeat(2, 1fr);
  }

  .set-row {
    align-items: center;
  }

  .time-input {
    width: 96px;
  }
}

/* ---------- v4.3 动效：头像/徽章弹入、火焰跳动、进度条填充 ---------- */
.avatar-wrap {
  animation: me-ava-in 0.46s cubic-bezier(0.2, 1.3, 0.4, 1) both;
}

@keyframes me-ava-in {
  from {
    opacity: 0;
    transform: scale(0.78);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

.streak-pill:not(.off) {
  animation: pill-in 0.4s cubic-bezier(0.2, 1.5, 0.4, 1) 0.18s both;
}

@keyframes pill-in {
  from {
    opacity: 0;
    transform: translateX(-50%) translateY(6px) scale(0.7);
  }
  to {
    opacity: 1;
    transform: translateX(-50%) translateY(0) scale(1);
  }
}

.streak-pill:not(.off) :deep(svg) {
  transform-origin: 50% 90%;
  animation: flame-flicker 1.9s ease-in-out 0.6s infinite;
}

@keyframes flame-flicker {
  0%, 100% { transform: scale(1) rotate(0); }
  30% { transform: scale(1.16, 1.1) rotate(-4deg); }
  60% { transform: scale(0.96, 1.04) rotate(3deg); }
}

.wp-flag {
  opacity: 0;
  transition: left 0.75s cubic-bezier(0.2, 0.85, 0.3, 1), opacity 0.3s ease 0.35s;
}

.wp-flag.show {
  opacity: 1;
}

.wp-track i {
  transition: width 0.75s cubic-bezier(0.2, 0.85, 0.3, 1);
}

.badge-overall i {
  transition: width 0.8s cubic-bezier(0.2, 0.85, 0.3, 1) 0.15s;
}

.ach {
  animation: ach-in 0.42s cubic-bezier(0.2, 1.22, 0.4, 1) both;
  animation-delay: calc(var(--i, 0) * 35ms);
}

@keyframes ach-in {
  from {
    opacity: 0;
    transform: translateY(10px) scale(0.86);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.ach-prog i {
  transition: width 0.55s cubic-bezier(0.2, 0.85, 0.3, 1);
  transition-delay: calc(0.18s + var(--i, 0) * 28ms);
}

/* 已解锁徽章：圆章扫光一次 */
.ach-dot {
  position: relative;
  overflow: hidden;
}

.ach.done .ach-dot::after {
  content: '';
  position: absolute;
  top: -30%;
  bottom: -30%;
  left: -70%;
  width: 46%;
  background: linear-gradient(100deg, transparent, rgba(255, 255, 255, 0.75), transparent);
  transform: skewX(-20deg);
  animation: badge-sheen 0.9s ease 0.55s both;
  pointer-events: none;
}

@keyframes badge-sheen {
  0% { left: -70%; }
  100% { left: 140%; }
}

/* ---------- 成就墙 100 枚：分类胶囊 + 分组 + 紧凑徽章 ---------- */
.ach-tabs {
  display: flex;
  flex-wrap: nowrap;
  gap: 6px;
  overflow-x: auto;
  padding: 2px 2px 4px;
  margin: 0 -2px;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}

.ach-tabs::-webkit-scrollbar {
  display: none;
}

.ach-tab {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 30px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--bg-2);
  color: var(--ink-2);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
}

.ach-tab small {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
}

.ach-tab:hover {
  border-color: var(--brand);
  color: var(--brand-dark);
}

.ach-tab:active {
  transform: scale(0.95);
}

.ach-tab.on {
  background: var(--brand-soft);
  border-color: var(--brand);
  color: var(--brand-dark);
}

.ach-tab.on small {
  color: var(--brand-dark);
  opacity: 0.75;
}

.ach-group + .ach-group {
  margin-top: 10px;
}

.ach-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 2px 2px 5px;
}

.ach-group-title {
  position: relative;
  padding-left: 8px;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--ink);
  line-height: 1.4;
}

.ach-group-title::before {
  content: '';
  position: absolute;
  left: 0;
  top: 50%;
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--brand);
  transform: translateY(-50%);
}

/* 100 枚徽章：卡片略紧凑，3 列网格 */
.badges-grid {
  gap: 7px;
}

.ach {
  padding: 8px 4px 7px;
  gap: 3px;
  border-radius: 11px;
}

.ach-dot {
  width: 36px;
  height: 36px;
  margin-bottom: 1px;
}

.ach-name {
  font-size: 11px;
}

.ach-num {
  font-size: 9.5px;
}
</style>
