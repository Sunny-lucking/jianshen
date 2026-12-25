<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useAuthStore } from '@peigexing/auth-kit/vue';
import { api, ApiError } from '@/api/client';
import type { BoardType, LeaderboardResponse } from '@/types';
import AppIcon from '@/components/AppIcon.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import { toast } from '@/stores/toast';
import { formatDateCN, timeHM } from '@/lib/format';

const auth = useAuthStore();

const BOARDS: { key: BoardType; label: string }[] = [
  { key: 'week', label: '周榜' },
  { key: 'streak', label: '连续榜' },
  { key: 'total', label: '总榜' },
  { key: 'goal', label: '同目标榜' },
  { key: 'rookie', label: '新星榜' },
];

const board = ref<BoardType>('week');
const data = ref<LeaderboardResponse | null>(null);
const loading = ref(false);

const RULES = [
  '周榜：本周一 00:00 起正式打卡次数，次数相同比本周训练时长；每周一 00:00 清零重排。',
  '连续榜：当前连续天数（最近正式打卡日为今天或昨天），断签不上榜，相同比最长连续。',
  '总榜：累计正式打卡天数，相同比累计正式打卡总时长。',
  '同目标榜：和你健身目标（减脂 / 增肌 / 保持 / 耐力）相同的用户一起排本周榜，规则同周榜；改目标后榜单随之切换（我的 → 编辑健身资料）。',
  '新星榜：只统计注册 30 天内的用户累计正式打卡天数，相同比累计时长，给新朋友一个公平上榜的机会；注册超过 30 天后自动退出该榜。',
  '全站榜统一按北京时间（Asia/Shanghai）切周、切日；补卡不计入任何榜单；当天撤销立即扣回。',
  '名次为并列同名次、下一名跳号（如 1、2、2、4）；只展示昵称、头像、名次与成绩，可在「我的 → 公开上榜」关闭。',
];

const periodText = computed(() => {
  const p = data.value?.period;
  if (!p) return '';
  if (p.start) return `${formatDateCN(p.start)} – ${formatDateCN(p.end)} · ${p.label}`;
  return `截至 ${formatDateCN(p.end)} · ${p.label}`;
});

const boardHint = computed(() => {
  if (board.value === 'week') return '本周一 00:00 起正式打卡次数 · 相同比本周训练时长';
  if (board.value === 'streak') return '当前连续天数（最近正式打卡日为今天或昨天）· 相同比最长连续';
  if (board.value === 'goal') return '和你健身目标相同的用户 · 本周正式打卡次数（规则同周榜）';
  if (board.value === 'rookie') return '注册 30 天内的用户 · 累计正式打卡天数 · 相同比累计时长';
  return '累计正式打卡天数 · 相同比累计正式打卡总时长';
});

const emptyMeText = computed(() => {
  if (board.value === 'week') return '本周还没有正式打卡，完成 1 次正式打卡即可上榜';
  if (board.value === 'streak') return '当前没有有效连续，今天完成 1 次正式打卡即可上榜';
  if (board.value === 'goal') return '同目标本周还没有正式打卡，完成 1 次即可上榜';
  if (board.value === 'rookie') return '还没有正式打卡记录，完成首次打卡即可上榜';
  return '还没有正式打卡记录，完成首次打卡即可上榜';
});

const rookieCreatedText = computed(() => {
  const c = data.value?.rookie?.createdAt;
  return c ? formatDateCN(c) : '—';
});

async function load() {
  if (!auth.user) {
    data.value = null;
    return;
  }
  loading.value = true;
  try {
    data.value = await api.leaderboard(board.value, 50);
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 401)) toast('排行榜加载失败，请稍后重试', 'error');
  } finally {
    loading.value = false;
  }
}

function switchBoard(b: BoardType) {
  if (board.value === b) return;
  board.value = b;
  void load();
}

onMounted(() => {
  if (auth.user) void load();
});

watch(
  () => auth.user?.id,
  (id, old) => {
    if (id) void load();
    else if (old) data.value = null;
  },
);
</script>

<template>
  <div class="page board-page">
    <div class="container">
      <div class="page-head">
        <div>
          <h1 class="page-title">排行榜</h1>
          <p class="page-desc">全站公开榜：周榜 / 连续榜 / 总榜 / 同目标榜 / 新星榜；只统计正式打卡，补卡不上榜；排行榜需要登录。</p>
        </div>
        <div class="seg">
          <button v-for="b in BOARDS" :key="b.key" type="button" :class="{ on: board === b.key }" @click="switchBoard(b.key)">
            {{ b.label }}
          </button>
        </div>
      </div>

      <div v-if="!auth.user" class="empty-login card">
        <span class="mark">健</span>
        <h2>登录后查看排行榜</h2>
        <p>看看谁的连续天数最长、谁本周练得最勤；登录后还能看到自己的名次与差距。</p>
        <button type="button" class="btn btn-primary btn-lg" @click="auth.openLogin()">立即登录</button>
      </div>

      <template v-else>
        <!-- 同目标榜：展示我的当前目标 + 去改目标入口 -->
        <div v-if="board === 'goal' && data?.goal" class="card board-note">
          <span class="note-ic"><AppIcon name="flag" :size="16" /></span>
          <div class="note-copy">
            <b>你的健身目标是「{{ data.goal.label }}」</b>
            <span>同目标榜只和「{{ data.goal.label }}」的同路人比本周打卡；改目标后榜单随之切换。</span>
          </div>
          <RouterLink to="/me" class="btn btn-outline btn-sm">去改目标</RouterLink>
        </div>

        <!-- 新星榜：是否还在注册 30 天内 -->
        <div v-if="board === 'rookie' && data?.rookie" class="card board-note" :class="{ good: data.rookie.eligible }">
          <span class="note-ic"><AppIcon name="spark" :size="16" /></span>
          <div class="note-copy">
            <template v-if="data.rookie.eligible">
              <b>你还在「新星期」内</b>
              <span>注册于 {{ rookieCreatedText }}，新星榜只统计注册 30 天内的用户累计正式打卡天数，抓紧上榜～</span>
            </template>
            <template v-else>
              <b>新星榜只统计注册 30 天内的用户</b>
              <span>你注册于 {{ rookieCreatedText }}，已超过 30 天新星期；可以看看周榜或同目标榜。</span>
            </template>
          </div>
          <button v-if="!data.rookie.eligible" type="button" class="btn btn-outline btn-sm" @click="switchBoard('week')">看周榜</button>
        </div>

        <div class="board-meta row between gap-10 wrap">
          <span class="tiny muted">{{ boardHint }}</span>
          <span class="tiny muted">
            {{ periodText }}<template v-if="data"> · {{ data.total }} 人上榜 · 更新于 {{ timeHM(data.updatedAt) }}</template>
          </span>
        </div>

        <div v-if="loading && !data" class="skeleton" style="height: 420px" />

        <div v-else-if="data" class="board-grid">
          <!-- 榜单列表 -->
          <section class="card list-card">
            <div class="list-head">
              <span class="col-head">名次</span>
              <span class="col-head grow">用户</span>
              <span class="col-head">{{ board === 'streak' ? '当前连续' : board === 'week' || board === 'goal' ? '本周打卡' : '累计打卡' }}</span>
            </div>

            <div v-if="data.list.length === 0" class="empty" style="padding: 34px 10px">
              <span class="empty-icon"><AppIcon name="trophy" :size="24" /></span>
              <span class="empty-title">还没有人上榜</span>
              <span>完成 1 次正式打卡，成为第一个上榜的人。</span>
            </div>

            <div v-else class="lb-list">
              <div v-for="e in data.list" :key="e.user.id" class="lb-row" :class="{ me: e.isMe }">
                <span class="rk" :class="e.rank <= 3 ? `r${e.rank}` : ''">{{ e.rank }}</span>
                <UserAvatar :name="e.user.name" :color="e.user.avatarColor" :src="e.user.avatar" :size="34" />
                <span class="who grow">
                  <b class="who-name">{{ e.user.name }}</b>
                  <span v-if="e.isMe" class="tag tag-brand">我</span>
                </span>
                <span class="val">
                  <b>{{ e.value }} {{ data.unit }}</b>
                  <span>{{ e.secondary }} {{ data.secondaryUnit }}</span>
                </span>
              </div>
            </div>
          </section>

          <!-- 右侧：我的排名 + 规则 -->
          <aside class="side">
            <section v-if="!data.visible" class="card my-card hidden-card">
              <div class="row gap-8">
                <span class="my-icon"><AppIcon name="flag" :size="17" /></span>
                <b class="card-title">你已关闭「公开上榜」</b>
              </div>
              <span class="card-sub">关闭期间你不会出现在任何榜单中，自己的名次也不显示；重新开启后恢复上榜。</span>
              <RouterLink to="/me" class="btn btn-outline btn-sm">去「我的」开启</RouterLink>
            </section>

            <section v-else-if="data.me" class="card my-card">
              <div class="row between gap-10">
                <span class="card-title">我的排名</span>
                <span class="tag" :class="{ 'tag-brand': data.me.rank }">{{ data.me.rank ? `第 ${data.me.rank} 名` : '未上榜' }}</span>
              </div>
              <div class="my-main">
                <b class="my-value">{{ data.me.value }}<small> {{ data.unit }}</small></b>
                <span class="tiny muted">
                  {{
                    board === 'streak'
                      ? `最长连续 ${data.me.secondary} 天`
                      : board === 'week' || board === 'goal'
                        ? `本周训练 ${data.me.secondary} 分钟`
                        : `累计训练 ${data.me.secondary} 分钟`
                  }}
                </span>
              </div>
              <div class="my-gap">
                <AppIcon name="spark" :size="14" />
                <span>{{ data.me.gapText }}</span>
              </div>
              <div v-if="data.me.rank" class="row between">
                <span class="tiny muted">超过同榜多少人</span>
                <b class="tiny">超过 {{ data.me.percent ?? 0 }}% 的人 · 共 {{ data.total }} 人上榜</b>
              </div>
              <div v-else class="row between">
                <span class="tiny muted">当前上榜人数</span>
                <b class="tiny">{{ data.total }} 人</b>
              </div>
            </section>

            <section v-else class="card my-card">
              <div class="row between gap-10">
                <span class="card-title">我的排名</span>
                <span class="tag">未上榜</span>
              </div>
              <span class="card-sub">{{ emptyMeText }}</span>
              <RouterLink v-if="board !== 'streak'" to="/" class="btn btn-primary btn-sm">去首页打卡</RouterLink>
              <RouterLink v-else to="/" class="btn btn-primary btn-sm">去首页打卡</RouterLink>
            </section>

            <section class="card rules-card">
              <b class="card-title">榜单规则</b>
              <ul class="rule-list">
                <li v-for="(r, i) in RULES" :key="i">{{ r }}</li>
              </ul>
            </section>
          </aside>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.page-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  margin-bottom: 12px;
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
  max-width: 560px;
}

.board-meta {
  margin-bottom: 10px;
}

.board-note {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 13px;
  margin-bottom: 10px;
  background: var(--bg-2);
  box-shadow: none;
  flex-wrap: wrap;
}

.board-note.good {
  background: linear-gradient(180deg, #fff8f6 0%, #ffffff 70%);
  border-color: #ffe1da;
}

.note-ic {
  width: 30px;
  height: 30px;
  border-radius: 10px;
  background: var(--brand-soft);
  color: var(--brand);
  display: grid;
  place-items: center;
  flex: none;
}

.note-copy {
  flex: 1;
  min-width: 150px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.note-copy b {
  font-size: 13px;
  font-weight: 700;
  color: var(--ink);
  line-height: 1.4;
}

.note-copy span {
  font-size: 12px;
  color: var(--ink-3);
  line-height: 1.55;
}

/* 5 个榜单标签：小屏放不下时横向滚动，不换行、不出现孤行 */
.seg {
  max-width: 100%;
  overflow-x: auto;
  flex-wrap: nowrap;
  scrollbar-width: none;
}

.seg::-webkit-scrollbar {
  display: none;
}

.seg button {
  flex: none;
  padding: 0 12px;
}

.board-grid {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.list-card {
  padding: 6px 10px 8px;
}

.list-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 6px 6px;
  font-size: 11.5px;
  color: var(--ink-3);
  border-bottom: 1px solid var(--line);
}

.list-head .col-head:first-child {
  width: 32px;
  text-align: center;
  flex: none;
}

.list-head .col-head:last-child {
  width: 96px;
  text-align: right;
  flex: none;
}

.lb-list {
  display: flex;
  flex-direction: column;
}

.lb-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 6px;
  border-bottom: 1px dashed var(--line);
  border-radius: 12px;
}

.lb-row:last-child {
  border-bottom: 0;
}

.lb-row.me {
  background: var(--brand-soft);
}

.rk {
  width: 26px;
  flex: none;
  text-align: center;
  font-size: 14px;
  font-weight: 700;
  color: var(--ink-3);
}

.rk.r1,
.rk.r2,
.rk.r3 {
  display: inline-grid;
  place-items: center;
  height: 26px;
  border-radius: 8px;
  color: #fff;
  font-weight: 800;
}

.rk.r1 { background: linear-gradient(135deg, #ff3f60, var(--brand-dark)); box-shadow: 0 3px 8px rgba(255, 43, 78, 0.28); }
.rk.r2 { background: #ff8a5b; }
.rk.r3 { background: #f0a63a; }

.who {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.who-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.val {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  width: 96px;
  flex: none;
  line-height: 1.3;
}

.val b {
  font-size: 14px;
  font-weight: 700;
  color: var(--ink);
}

.val span {
  font-size: 11.5px;
  color: var(--ink-3);
}

.side {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

.my-card {
  display: flex;
  flex-direction: column;
  gap: 9px;
  align-items: flex-start;
}

.my-card .card-title {
  flex: 1;
}

.my-icon {
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: var(--brand-soft);
  color: var(--brand);
  display: grid;
  place-items: center;
  flex: none;
}

.my-main {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
}

.my-value {
  font-size: 30px;
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.1;
  color: var(--brand);
}

.my-value small {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-3);
}

.my-gap {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--bg-2);
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.5;
}

.my-gap :deep(svg) {
  color: var(--brand);
  flex: none;
}

.hidden-card {
  background: var(--bg-2);
  box-shadow: none;
}

.rules-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: var(--bg-2);
  box-shadow: none;
}

.rule-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.65;
}

.rule-list li {
  position: relative;
  padding-left: 13px;
}

.rule-list li::before {
  content: '';
  position: absolute;
  left: 2px;
  top: 0.72em;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--brand);
  opacity: 0.6;
}

@media (min-width: 900px) {
  .board-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr);
    align-items: start;
    gap: 18px;
  }
}

@media (max-width: 640px) {
  .page-title {
    font-size: 21px;
  }

  .page-head .seg {
    width: 100%;
  }

  .page-head .seg button {
    flex: 1;
  }
}
</style>
