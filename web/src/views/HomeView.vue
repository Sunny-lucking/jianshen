<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useAuthStore } from '@peigexing/auth-kit/vue';
import { api, ApiError } from '@/api/client';
import type { Achievement, CheckinResult, FeedItem, MeResponse, MonthResponse, TodayResponse, TrainingType, UnlockedBadge } from '@/types';
import AppIcon from '@/components/AppIcon.vue';
import FeedCard from '@/components/FeedCard.vue';
import TodayCard from '@/components/TodayCard.vue';
import CheckinSheet from '@/components/CheckinSheet.vue';
import CelebrateDialog from '@/components/CelebrateDialog.vue';
import DailyTip from '@/components/DailyTip.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import ReportDialog from '@/components/ReportDialog.vue';
import { toast } from '@/stores/toast';
import { currentMonth, weekdayIndex } from '@/lib/format';
import { currentHm, localDateKey, remindSeenKey, showSystemNotification } from '@/lib/reminder';
import { getLastCheckin, saveLastCheckin } from '@/lib/lastCheckin';

const TYPE_LABELS: Record<string, string> = { strength: '力量', cardio: '有氧', stretch: '拉伸', other: '其他' };

const auth = useAuthStore();

const me = ref<MeResponse | null>(null);
const today = ref<TodayResponse | null>(null);
const homeLoading = ref(false);

const feed = ref<FeedItem[]>([]);
const nextCursor = ref<string | null>(null);
const feedLoading = ref(false);
const feedMore = ref(false);
const busyLike = ref<string | null>(null);

const sheetOpen = ref(false);
// 跟练同款的预填（对方的一项或多项运动）；普通打卡为 null
const sheetPreset = ref<{ exercises: { type: TrainingType; typeCustom?: string; durationMin: number }[] } | null>(null);
const confirmUndo = ref(false);
const undoing = ref(false);
const reportTarget = ref<FeedItem | null>(null);

// 连续里程碑（与成就体系 3/7/30/100 天呼应，另含 14/50/200/365 天的进阶里程碑）
const MILESTONES = [7, 14, 30, 50, 100, 200, 365];
// 打卡成功庆祝弹窗：命中里程碑或解锁新成就时出现（普通打卡只做卡片轻量动效）
const celebrate = ref<{
  milestone: number | null;
  streak: number;
  unlocked: UnlockedBadge[];
  checkin: { typeLabel: string; durationMin: number } | null;
} | null>(null);
// 打卡成功衔接：弹层收起 ~180ms 后再弹庆祝，避免两个弹层生硬切换
let celebrateTimer: ReturnType<typeof setTimeout> | null = null;

// 快速打卡：沿用上次记录（类型 + 时长），一键提交
const lastQuick = ref<{ typeLabel: string; durationMin: number } | null>(null);
const quickBusy = ref(false);
// 快捷回应：正在提交的打卡 id
const busyReact = ref<string | null>(null);

function refreshLast() {
  const last = getLastCheckin();
  if (!last) {
    lastQuick.value = null;
    return;
  }
  const exs = last.exercises;
  const first = exs[0];
  const firstLabel = first.type === 'other' && first.typeCustom ? first.typeCustom : TYPE_LABELS[first.type] || '其他';
  // 多项运动：按钮文案用「有氧 等 2 项 · 55 分钟」摘要，避免过长
  const label = exs.length > 1 ? `${firstLabel} 等 ${exs.length} 项` : firstLabel;
  lastQuick.value = { typeLabel: label, durationMin: last.durationMin };
}

// 桌面右侧栏
const month = ref<MonthResponse | null>(null);
const badges = ref<Achievement[]>([]);

const unlockedCount = computed(() => badges.value.filter((b) => b.unlocked).length);
const previewBadges = computed(() => badges.value.slice(0, 4));

const miniDays = computed(() => {
  if (!month.value) return [];
  const m = month.value.month;
  const map = new Map(month.value.days.map((d) => [d.date, d]));
  const [y, mm] = m.split('-').map(Number);
  const total = new Date(Date.UTC(y, mm, 0)).getUTCDate();
  const res: { date: string; day: number; cls: string; title: string }[] = [];
  for (let i = 1; i <= total; i += 1) {
    const date = `${m}-${String(i).padStart(2, '0')}`;
    const rec = map.get(date);
    let cls = '';
    if (date === month.value.today) cls = rec ? 'done today' : 'today';
    else if (rec) cls = rec.isMakeup ? 'mk' : 'done';
    else if (date > month.value.today) cls = 'dim';
    res.push({
      date,
      day: i,
      cls,
      title: rec ? `${rec.typeLabel} ${rec.durationMin} 分钟${rec.isMakeup ? '（补卡）' : ''}` : date,
    });
  }
  return res;
});

async function loadFeed(reset = true) {
  if (reset) {
    if (feedLoading.value) return;
    feedLoading.value = true;
  } else {
    if (feedMore.value || !nextCursor.value) return;
    feedMore.value = true;
  }
  try {
    const res = await api.feed(reset ? null : nextCursor.value, 20);
    feed.value = reset ? res.items : [...feed.value, ...res.items];
    nextCursor.value = res.nextCursor;
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 401)) toast('动态流加载失败，请稍后重试', 'error');
  } finally {
    feedLoading.value = false;
    feedMore.value = false;
  }
}

async function loadSide() {
  if (!auth.user) {
    month.value = null;
    badges.value = [];
    return;
  }
  try {
    const m = today.value?.date ? today.value.date.slice(0, 7) : currentMonth();
    const [monthRes, badgeRes] = await Promise.all([api.monthCheckins(m), api.achievements()]);
    month.value = monthRes;
    badges.value = badgeRes.badges;
  } catch {
    /* 辅助信息加载失败不影响主流程 */
  }
}

async function loadHome() {
  if (!auth.user) {
    me.value = null;
    today.value = null;
    return;
  }
  homeLoading.value = true;
  try {
    const [meRes, todayRes] = await Promise.all([api.me(), api.today()]);
    me.value = meRes;
    today.value = todayRes;
    void loadSide();
    syncShellReminder();
    checkReminder();
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 401)) toast('数据加载失败，请稍后重试', 'error');
  } finally {
    homeLoading.value = false;
  }
}

/* ------------------------------ 每日提醒（页面打开期间生效） ------------------------------ */
// 到了用户设置的提醒时间、今天还没打卡 → 系统通知（已授权浏览器通知时）+ 站内提示；同一天只提醒一次
let remindTimer: ReturnType<typeof setInterval> | null = null;
let remindedKey = '';

function checkReminder() {
  const settings = me.value?.settings;
  const t = today.value;
  const uid = me.value?.user?.id;
  if (!settings?.remindEnabled || !t || t.checkedIn || !uid) return;
  const now = new Date();
  if (currentHm(now) < (settings.remindTime || '20:00')) return;
  const key = remindSeenKey(uid, localDateKey(now));
  if (remindedKey === key) return;
  try {
    if (localStorage.getItem(key)) {
      remindedKey = key;
      return;
    }
    localStorage.setItem(key, '1');
  } catch {
    /* 隐私模式等拿不到 localStorage：用内存里的 remindedKey 去重 */
  }
  remindedKey = key;
  const streak = me.value?.stats?.currentStreak || 0;
  const body = streak > 0 ? `今天还没打卡，连续 ${streak} 天别断了～` : '今天还没打卡，动 10 分钟也算数～';
  showSystemNotification('每日健身打卡', body);
  toast(body, 'info');
}

function onVisibilityChange() {
  if (document.visibilityState === 'visible') checkReminder();
}

/** 如果页面运行在培歌行壳 App 里（WebView 注入了 PeigexingShell 对象），把提醒设置同步给壳，由壳做后台/关闭后的本地通知 */
function syncShellReminder() {
  try {
    const bridge = (window as unknown as { PeigexingShell?: { setReminder?: (enabled: boolean, time: string, checkedToday: boolean, streak: number) => void } }).PeigexingShell;
    const s = me.value?.settings;
    const t = today.value;
    if (bridge && typeof bridge.setReminder === 'function' && s && t) {
      bridge.setReminder(Boolean(s.remindEnabled), s.remindTime || '20:00', Boolean(t.checkedIn), Number(me.value?.stats?.currentStreak || 0));
    }
  } catch {
    /* 非壳环境或桥接异常：忽略 */
  }
}

onMounted(() => {
  void loadFeed(true);
  refreshLast();
  if (auth.user) void loadHome();
  remindTimer = setInterval(checkReminder, 30 * 1000);
  document.addEventListener('visibilitychange', onVisibilityChange);
});

onBeforeUnmount(() => {
  if (remindTimer) clearInterval(remindTimer);
  remindTimer = null;
  if (celebrateTimer) clearTimeout(celebrateTimer);
  celebrateTimer = null;
  document.removeEventListener('visibilitychange', onVisibilityChange);
});

watch(
  () => auth.user?.id,
  (id, old) => {
    if (id) {
      void loadHome();
      void loadFeed(true);
    } else if (old) {
      me.value = null;
      today.value = null;
      month.value = null;
      badges.value = [];
      void loadFeed(true);
    }
  },
);

function openSheet() {
  if (!auth.user) {
    auth.openLogin();
    return;
  }
  sheetPreset.value = null;
  sheetOpen.value = true;
}

function closeSheet() {
  sheetOpen.value = false;
  sheetPreset.value = null;
}

/** 跟练同款：用动态流里对方的一项或多项运动预填打卡弹层，确认后即可提交 */
function followSame(item: FeedItem) {
  if (!auth.user) {
    auth.openLogin();
    return;
  }
  const src =
    item.exercises && item.exercises.length
      ? item.exercises
      : [
          {
            type: item.type,
            typeCustom: item.type === 'other' && item.typeLabel && item.typeLabel !== '其他' ? item.typeLabel : '',
            typeLabel: item.typeLabel,
            durationMin: item.durationMin,
          },
        ];
  sheetPreset.value = {
    exercises: src.slice(0, 6).map((e) => ({ type: e.type, typeCustom: e.typeCustom || '', durationMin: e.durationMin })),
  };
  sheetOpen.value = true;
}

function onCheckinDone(result: CheckinResult) {
  sheetOpen.value = false;
  sheetPreset.value = null;
  const streak = result.stats.currentStreak;
  const milestone = MILESTONES.includes(streak) ? streak : null;
  // 记住这次正式打卡的运动列表 / 合计时长，供下次弹层预填（多项运动）和「快速打卡」
  if (!result.checkin.isMakeup) {
    const c = result.checkin;
    const exs =
      c.exercises && c.exercises.length
        ? c.exercises.map((e) => ({ type: e.type, typeCustom: e.typeCustom || '', durationMin: e.durationMin }))
        : [{ type: c.type, typeCustom: c.typeCustom || '', durationMin: c.durationMin }];
    saveLastCheckin({
      type: exs[0].type,
      typeCustom: exs[0].typeCustom || '',
      durationMin: exs.reduce((s, e) => s + e.durationMin, 0),
      exercises: exs,
    });
    refreshLast();
  }
  void loadHome();
  void loadFeed(true);
  if (milestone !== null || result.unlocked.length > 0) {
    // 命中里程碑或解锁新成就：等打卡弹层收起后再弹庆祝弹窗（内列新徽章 + 分享文案 / 分享图）
    if (celebrateTimer) clearTimeout(celebrateTimer);
    celebrateTimer = setTimeout(() => {
      celebrateTimer = null;
      celebrate.value = {
        milestone,
        streak,
        unlocked: result.unlocked,
        checkin: { typeLabel: result.checkin.typeLabel, durationMin: result.checkin.durationMin },
      };
    }, 200);
  } else {
    toast(`打卡成功，已连续 ${streak} 天`, 'success');
  }
}

/** 一键按上次快速打卡：沿用上次的类型、自定义类型名与时长，默认公开提交（可随时撤销） */
async function quickCheckin() {
  if (!auth.user || !today.value || today.value.checkedIn || quickBusy.value) return;
  const last = getLastCheckin();
  if (!last) return;
  quickBusy.value = true;
  try {
    const exs = last.exercises.map((e) => ({
      type: e.type,
      typeCustom: e.type === 'other' ? e.typeCustom || '' : '',
      durationMin: e.durationMin,
    }));
    const res = await api.createCheckin({
      exercises: exs,
      type: last.type,
      typeCustom: last.type === 'other' ? last.typeCustom || '' : '',
      durationMin: last.durationMin,
      note: '',
      calories: null,
      isPublic: true,
      photos: [],
      location: '',
    });
    onCheckinDone(res);
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 401)) toast(err instanceof ApiError ? err.message : '快速打卡失败，请稍后重试', 'error');
  } finally {
    quickBusy.value = false;
  }
}

/** 快捷回应（预设标签，切换） */
async function react(item: FeedItem, code: string) {
  if (!auth.user) {
    auth.openLogin();
    return;
  }
  if (busyReact.value) return;
  busyReact.value = item.id;
  try {
    const res = await api.toggleReaction(item.id, code);
    item.reactions = res.reactions;
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 401)) toast(err instanceof ApiError ? err.message : '操作失败', 'error');
  } finally {
    busyReact.value = null;
  }
}

async function undoCheckin() {
  const id = today.value?.checkin?.id;
  if (!id || undoing.value) return;
  undoing.value = true;
  try {
    await api.deleteCheckin(id);
    confirmUndo.value = false;
    toast('已撤销今日打卡', 'success');
    void loadHome();
    void loadFeed(true);
  } catch (err) {
    toast(err instanceof ApiError ? err.message : '撤销失败，请稍后重试', 'error');
  } finally {
    undoing.value = false;
  }
}

async function like(item: FeedItem) {
  if (!auth.user) {
    auth.openLogin();
    return;
  }
  if (busyLike.value) return;
  busyLike.value = item.id;
  try {
    const res = item.likedByMe ? await api.unlike(item.id) : await api.like(item.id);
    item.likedByMe = res.liked;
    item.likeCount = res.likeCount;
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 401)) toast(err instanceof ApiError ? err.message : '操作失败', 'error');
  } finally {
    busyLike.value = null;
  }
}
</script>

<template>
  <div class="page home">
    <div class="container">
      <!-- 游客：落地介绍 -->
      <section v-if="!auth.user" class="hero">
        <div class="hero-copy">
          <span class="hero-eyebrow"><AppIcon name="spark" :size="14" /> 使用培歌行统一账号登录</span>
          <h1>每天动一动，<br />把健身变成习惯。</h1>
          <p>练了就记一笔：类型、时长、消耗、照片与地点，还能看看全站的人今天都练了什么。</p>
          <div class="row gap-10 wrap">
            <button type="button" class="btn btn-primary btn-lg" @click="auth.openLogin()">登录 / 注册，开始今天的打卡</button>
          </div>
        </div>
        <div class="hero-art" aria-hidden="true">
          <div class="art-card a1"><span class="art-label">连续打卡</span><b>7</b><span class="art-label">天</span></div>
          <div class="art-card a2"><AppIcon name="flame" :size="22" /><b>+1</b><span class="art-label">今日打卡</span></div>
          <div class="art-card a3"><AppIcon name="heart" :size="18" /><b>12</b><span class="art-label">个赞</span></div>
        </div>
      </section>

      <div class="home-grid">
        <div class="home-main">
          <template v-if="auth.user">
            <TodayCard
              v-if="today"
              :today="today"
              :stats="me?.stats ?? null"
              :busy="homeLoading || undoing"
              :last="lastQuick"
              :quick-busy="quickBusy"
              @checkin="openSheet"
              @quick="quickCheckin"
              @undo="confirmUndo = true"
            />
            <div v-else class="skeleton" style="height: 248px" />
          </template>

          <!-- 今日小贴士（轻量内容）：登录与游客都展示 -->
          <DailyTip />

          <section class="feed-sec">
            <div class="feed-head">
              <div class="feed-head-copy">
                <h2 class="feed-title"><AppIcon name="flame" :size="18" /> 大家的打卡</h2>
                <span class="tiny muted">全站公开 · 只统计正式打卡 · 按最新提交</span>
              </div>
              <button type="button" class="btn btn-ghost btn-sm" :disabled="feedLoading" @click="loadFeed(true)">
                刷新
              </button>
            </div>

            <div v-if="feedLoading && feed.length === 0" class="feed-list">
              <div v-for="i in 2" :key="i" class="skeleton" style="height: 148px" />
            </div>
            <div v-else-if="feed.length === 0" class="card empty">
              <span class="empty-icon"><AppIcon name="flame" :size="24" /></span>
              <span class="empty-title">还没有人公开打卡</span>
              <span>{{ auth.user ? '成为第一个打卡的人吧' : '登录后打一张卡，让这里出现第一条记录' }}</span>
              <button v-if="!auth.user" type="button" class="btn btn-primary" @click="auth.openLogin()">登录开始打卡</button>
            </div>
            <div v-else class="feed-list">
              <FeedCard
                v-for="(item, idx) in feed"
                :key="item.id"
                :item="item"
                :style="{ '--i': Math.min(idx, 8) }"
                :busy="busyLike === item.id || busyReact === item.id"
                @like="like"
                @react="react"
                @report="reportTarget = $event"
                @follow="followSame"
              />
            </div>

            <div v-if="nextCursor && feed.length > 0" class="feed-more">
              <button type="button" class="btn btn-outline btn-sm" :disabled="feedMore" @click="loadFeed(false)">
                {{ feedMore ? '加载中…' : '加载更多' }}
              </button>
            </div>
            <div v-else-if="feed.length > 0" class="feed-end tiny muted">已经到底了</div>
          </section>
        </div>

        <!-- 桌面右侧栏 -->
        <aside v-if="auth.user" class="home-side">
          <div class="card side-card">
            <div class="row between">
              <span class="card-title">{{ month ? `${Number(month.month.slice(0, 4))} 年 ${Number(month.month.slice(5))} 月` : '本月' }}</span>
              <RouterLink to="/calendar" class="side-link">查看日历</RouterLink>
            </div>
            <div class="mini-cal">
              <span v-for="w in ['一', '二', '三', '四', '五', '六', '日']" :key="w" class="wd">{{ w }}</span>
              <span v-for="n in (month ? weekdayIndex(`${month.month}-01`) - 1 : 0)" :key="`b${n}`" class="cell blank" />
              <span v-for="d in miniDays" :key="d.date" class="cell" :class="d.cls" :title="d.title">{{ d.day }}</span>
            </div>
          </div>

          <div class="card side-card">
            <div class="row between"><span class="card-title">补卡券</span><b class="side-num">{{ me?.settings?.makeupCards ?? 0 }} 张</b></div>
            <span class="card-sub">每月 1 日发放 1 张（上限 3 张），可补最近 7 天内漏打的日期；补卡不计连续、不计成就。</span>
            <div><RouterLink to="/calendar" class="btn btn-outline btn-sm">去补卡</RouterLink></div>
          </div>

          <div class="card side-card">
            <div class="row between"><span class="card-title">成就</span><span class="tiny muted">已解锁 {{ unlockedCount }} / {{ badges.length || 13 }}</span></div>
            <div class="mini-badges">
              <div v-for="b in previewBadges" :key="b.code" class="mini-badge" :class="{ lock: !b.unlocked }" :title="b.desc">
                <span class="mini-dot"><AppIcon :name="b.unlocked ? 'check' : 'clock'" :size="15" /></span>
                <span class="mini-name">{{ b.title }}</span>
              </div>
            </div>
            <RouterLink to="/me" class="side-link">查看全部成就 ›</RouterLink>
          </div>
        </aside>
      </div>
    </div>

    <CheckinSheet
      :open="sheetOpen"
      mode="formal"
      :today="today"
      :makeup-cards="me?.settings?.makeupCards"
      :preset="sheetPreset"
      @close="closeSheet"
      @done="onCheckinDone"
    />
    <CelebrateDialog
      :open="Boolean(celebrate)"
      :milestone="celebrate?.milestone ?? null"
      :streak="celebrate?.streak ?? 0"
      :unlocked="celebrate?.unlocked ?? []"
      :checkin="celebrate?.checkin ?? null"
      @close="celebrate = null"
    />
    <ConfirmDialog
      :open="confirmUndo"
      title="撤销今日打卡？"
      text="撤销后今天的打卡记录、首页动态与点赞会一并删除，连续天数与累计会重新计算。仅当天创建的正式打卡可撤销。"
      confirm-text="撤销打卡"
      danger
      :busy="undoing"
      @cancel="confirmUndo = false"
      @confirm="undoCheckin"
    />
    <ReportDialog :open="Boolean(reportTarget)" :checkin-id="reportTarget?.id ?? null" @close="reportTarget = null" />
  </div>
</template>

<style scoped>
.home-grid {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.home-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

/* ---------- 游客 hero ---------- */
.hero {
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 8px 2px 22px;
}

.hero-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  align-self: flex-start;
  height: 28px;
  padding: 0 11px;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand-dark);
  font-size: 12px;
  font-weight: 600;
}

.hero-copy h1 {
  margin: 12px 0 10px;
  font-size: 30px;
  line-height: 1.24;
  letter-spacing: -0.02em;
  font-weight: 800;
}

.hero-copy p {
  margin: 0 0 18px;
  font-size: 15px;
  color: var(--ink-2);
  max-width: 460px;
}

.hero-art {
  display: none;
}

.side-link {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--brand);
  white-space: nowrap;
}

/* ---------- 动态流 ---------- */
.feed-sec {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.feed-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
}

.feed-head-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.feed-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 18px;
  font-weight: 800;
  letter-spacing: -0.01em;
  line-height: 1.3;
}

.feed-title :deep(svg) {
  color: var(--brand);
}

.feed-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.feed-more {
  display: flex;
  justify-content: center;
  padding-top: 2px;
}

.feed-end {
  text-align: center;
  padding: 2px 0 0;
}

/* ---------- 桌面右侧栏 ---------- */
.home-side {
  display: none;
}

.side-card {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.side-num {
  font-size: 15px;
  font-weight: 700;
}

.mini-cal {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px 2px;
  text-align: center;
}

.mini-cal .wd {
  font-size: 11px;
  color: var(--muted);
  padding: 2px 0;
}

.mini-cal .cell {
  height: 27px;
  display: grid;
  place-items: center;
  border-radius: 8px;
  font-size: 11.5px;
  color: var(--ink-2);
}

.mini-cal .cell.done {
  background: var(--ink);
  color: #fff;
  font-weight: 600;
}

.mini-cal .cell.mk {
  color: var(--brand);
  font-weight: 700;
  background: repeating-linear-gradient(45deg, #fff 0 3px, var(--brand-soft-2) 3px 6px);
  border: 1px solid var(--brand-soft-2);
}

.mini-cal .cell.today {
  border: 2px solid var(--brand);
  color: var(--brand);
  font-weight: 700;
}

.mini-cal .cell.today.done {
  border-color: var(--brand);
  color: #fff;
}

.mini-cal .cell.dim {
  color: #c4c4ce;
}

.mini-badges {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px 4px;
  text-align: center;
}

.mini-badge {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.mini-dot {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--brand);
  color: #fff;
  display: grid;
  place-items: center;
  box-shadow: 0 4px 10px rgba(255, 43, 78, 0.22);
}

.mini-badge.lock .mini-dot {
  background: var(--bg-3);
  color: var(--muted);
  box-shadow: none;
}

.mini-name {
  font-size: 10.5px;
  color: var(--ink-2);
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

.mini-badge.lock .mini-name {
  color: var(--muted);
}

@media (min-width: 960px) {
  .home-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 300px;
    align-items: start;
    gap: 22px;
  }

  .home-side {
    display: flex;
    flex-direction: column;
    gap: 14px;
    position: sticky;
    top: calc(var(--header-h) + 18px);
  }
}

@media (min-width: 860px) {
  .hero {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 36px;
    padding: 26px 6px 34px;
  }

  .hero-copy h1 {
    font-size: 40px;
  }

  .hero-art {
    position: relative;
    display: block;
    width: 320px;
    height: 220px;
    flex: none;
  }

  .art-card {
    position: absolute;
    display: flex;
    align-items: center;
    gap: 6px;
    background: #fff;
    border: 1px solid var(--line);
    border-radius: 18px;
    box-shadow: var(--shadow-2);
    padding: 14px 18px;
  }

  .art-card b {
    font-size: 28px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--brand);
    line-height: 1;
  }

  .art-label {
    font-size: 12px;
    color: var(--ink-3);
  }

  .art-card.a1 {
    top: 18px;
    left: 12px;
    padding: 18px 22px;
    transform: rotate(-3deg);
  }

  .art-card.a1 b {
    font-size: 46px;
  }

  .art-card.a2 {
    top: 112px;
    left: 128px;
    transform: rotate(2deg);
    color: var(--brand);
  }

  .art-card.a3 {
    top: 26px;
    right: 0;
    transform: rotate(5deg);
    color: var(--brand);
  }
}

@media (max-width: 640px) {
  .hero {
    padding: 6px 2px 4px;
  }

  .hero-copy h1 {
    font-size: 26px;
    margin: 10px 0 8px;
  }

  .hero-copy p {
    font-size: 14px;
    margin-bottom: 14px;
  }

  .hero-copy .btn {
    flex: 1;
    height: 44px;
    padding: 0 14px;
    font-size: 14px;
  }

  .feed-title {
    font-size: 17px;
  }
}
</style>
