<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useAuthStore, useChatDialogStore } from '@peigexing/auth-kit/vue';
import { api, ApiError } from '@/api/client';
import type { BoardType, LeaderboardResponse } from '@/types';
import AppIcon from '@/components/AppIcon.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import { toast } from '@/stores/toast';
import { formatDateCN, timeHM } from '@/lib/format';

const auth = useAuthStore();
const chat = useChatDialogStore();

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

/** 前三名领奖台：上榜 ≥3 人时展示（第 1 名居中最高，2 / 3 名两侧） */
const podium = computed(() => {
  const list = data.value?.list || [];
  if (list.length < 3 || list[0].rank !== 1) return null;
  return { first: list[0], second: list[1], third: list[2] };
});
/** 领奖台之外剩余的名次（避免前三名在列表里重复出现） */
const restList = computed(() => {
  const list = data.value?.list || [];
  return podium.value ? list.slice(3) : list;
});

/* ---------- 榜单 Tab 滑动指示条 ---------- */
const segRef = ref<HTMLElement | null>(null);
const ink = ref({ left: 0, width: 0, ready: false });
const inkStyle = computed(() => ({
  left: `${ink.value.left}px`,
  width: `${ink.value.width}px`,
  opacity: ink.value.ready ? 1 : 0,
}));
function updateInk() {
  const el = segRef.value;
  if (!el) return;
  const btns = el.querySelectorAll<HTMLElement>('button');
  const idx = BOARDS.findIndex((b) => b.key === board.value);
  const btn = btns[idx];
  if (!btn) return;
  ink.value = { left: btn.offsetLeft, width: btn.offsetWidth, ready: true };
}
watch(board, () => {
  void nextTick(updateInk);
});

/* ---------- 名次变化提示（同一榜单内名次上升 / 下降时在吸底条短暂显示） ---------- */
const rankDelta = ref<{ dir: 'up' | 'down'; text: string } | null>(null);
let deltaTimer: ReturnType<typeof setTimeout> | null = null;
let lastRank: { board: BoardType; rank: number | null } | null = null;
watch(data, (d) => {
  if (!d) return;
  const rank = d.visible && d.me ? d.me.rank : null;
  if (lastRank && lastRank.board === d.board && lastRank.rank != null && rank != null && rank !== lastRank.rank) {
    const diff = lastRank.rank - rank;
    rankDelta.value = { dir: diff > 0 ? 'up' : 'down', text: diff > 0 ? `↑${diff}` : `↓${-diff}` };
    if (deltaTimer) clearTimeout(deltaTimer);
    deltaTimer = setTimeout(() => {
      rankDelta.value = null;
    }, 2400);
  }
  lastRank = { board: d.board, rank };
  void nextTick(updateInk);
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
  window.addEventListener('resize', updateInk);
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateInk);
  if (deltaTimer) clearTimeout(deltaTimer);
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
      </div>

      <div v-if="!auth.user" class="empty-login card">
        <span class="mark">健</span>
        <h2>登录后查看排行榜</h2>
        <p>看看谁的连续天数最长、谁本周练得最勤；登录后还能看到自己的名次与差距。</p>
        <button type="button" class="btn btn-primary btn-lg" @click="auth.openLogin()">立即登录</button>
      </div>

      <template v-else>
        <!-- 5 个榜单 Tab：吸顶横向滑动 -->
        <div class="board-tabs">
          <div ref="segRef" class="seg board-seg" role="tablist" aria-label="榜单类型">
            <i class="seg-ink" :style="inkStyle" aria-hidden="true" />
            <button
              v-for="b in BOARDS"
              :key="b.key"
              type="button"
              role="tab"
              :aria-selected="board === b.key"
              :class="{ on: board === b.key }"
              @click="switchBoard(b.key)"
            >
              {{ b.label }}
            </button>
          </div>
        </div>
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

        <div v-else-if="data" :key="board + '|' + data.updatedAt" class="board-grid">
          <!-- 榜单列表：前三名领奖台 + 其余名次 -->
          <section class="card list-card">
            <div v-if="data.list.length === 0" class="empty" style="padding: 34px 10px">
              <span class="empty-icon"><AppIcon name="trophy" :size="24" /></span>
              <span class="empty-title">还没有人上榜</span>
              <span>完成 1 次正式打卡，成为第一个上榜的人。</span>
            </div>

            <template v-else>
              <!-- 前三名领奖台 -->
              <div v-if="podium" class="podium" aria-label="前三名领奖台">
                <div class="podium-item p2">
                  <component
                    :is="podium.second.isMe ? 'span' : 'button'"
                    class="pod-ava s2"
                    :class="{ 'pod-ava-chat': !podium.second.isMe }"
                    :title="podium.second.isMe ? undefined : `和 ${podium.second.user.name} 聊聊`"
                    @click="podium.second.isMe ? undefined : chat.openChat(podium.second.user)"
                  ><UserAvatar :name="podium.second.user.name" :color="podium.second.user.avatarColor" :src="podium.second.user.avatar" :size="44" /></component>
                  <b class="podium-name">{{ podium.second.user.name }}<span v-if="podium.second.isMe" class="tag tag-brand pod-me">我</span></b>
                  <span class="podium-val">{{ podium.second.value }} {{ data.unit }}<small> · {{ podium.second.secondary }} {{ data.secondaryUnit }}</small></span>
                  <span class="podium-base b2"><i>2</i></span>
                </div>
                <div class="podium-item p1">
                  <span class="podium-crown" aria-hidden="true" />
                  <component
                    :is="podium.first.isMe ? 'span' : 'button'"
                    class="pod-ava s1"
                    :class="{ 'pod-ava-chat': !podium.first.isMe }"
                    :title="podium.first.isMe ? undefined : `和 ${podium.first.user.name} 聊聊`"
                    @click="podium.first.isMe ? undefined : chat.openChat(podium.first.user)"
                  ><UserAvatar :name="podium.first.user.name" :color="podium.first.user.avatarColor" :src="podium.first.user.avatar" :size="54" /></component>
                  <b class="podium-name">{{ podium.first.user.name }}<span v-if="podium.first.isMe" class="tag tag-brand pod-me">我</span></b>
                  <span class="podium-val">{{ podium.first.value }} {{ data.unit }}<small> · {{ podium.first.secondary }} {{ data.secondaryUnit }}</small></span>
                  <span class="podium-base b1"><i>1</i></span>
                </div>
                <div class="podium-item p3">
                  <component
                    :is="podium.third.isMe ? 'span' : 'button'"
                    class="pod-ava s3"
                    :class="{ 'pod-ava-chat': !podium.third.isMe }"
                    :title="podium.third.isMe ? undefined : `和 ${podium.third.user.name} 聊聊`"
                    @click="podium.third.isMe ? undefined : chat.openChat(podium.third.user)"
                  ><UserAvatar :name="podium.third.user.name" :color="podium.third.user.avatarColor" :src="podium.third.user.avatar" :size="42" /></component>
                  <b class="podium-name">{{ podium.third.user.name }}<span v-if="podium.third.isMe" class="tag tag-brand pod-me">我</span></b>
                  <span class="podium-val">{{ podium.third.value }} {{ data.unit }}<small> · {{ podium.third.secondary }} {{ data.secondaryUnit }}</small></span>
                  <span class="podium-base b3"><i>3</i></span>
                </div>
              </div>

              <div v-if="restList.length" class="list-head">
                <span class="col-head">名次</span>
                <span class="col-head grow">用户</span>
                <span class="col-head">{{ board === 'streak' ? '当前连续' : board === 'week' || board === 'goal' ? '本周打卡' : '累计打卡' }}</span>
              </div>

              <div v-if="restList.length" class="lb-list">
                <div v-for="(e, ri) in restList" :key="e.user.id" class="lb-row" :class="{ me: e.isMe }" :style="{ '--i': ri }">
                  <span class="rk" :class="e.rank <= 3 ? `r${e.rank}` : ''">{{ e.rank }}</span>
                  <button
                    v-if="!e.isMe"
                    type="button"
                    class="ava-btn"
                    title="和 TA 聊聊"
                    :aria-label="`和 ${e.user.name} 聊天`"
                    @click="chat.openChat(e.user)"
                  >
                    <UserAvatar :name="e.user.name" :color="e.user.avatarColor" :src="e.user.avatar" :size="34" />
                  </button>
                  <UserAvatar v-else :name="e.user.name" :color="e.user.avatarColor" :src="e.user.avatar" :size="34" />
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
              <div v-else class="podium-only tiny muted">以上是全部上榜用户，完成 1 次正式打卡即可加入</div>
            </template>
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

    <!-- 手机端吸底条：我的排名 / 未上榜差距 / 已关闭公开上榜提醒（桌面端隐藏） -->
    <div v-if="auth.user && data && (!data.visible || data.me)" :key="board + '|' + data.updatedAt" class="my-bar">
      <template v-if="data.visible && data.me">
        <span class="bar-rank-wrap">
          <span class="bar-rk" :class="data.me.rank && data.me.rank <= 3 ? `r${data.me.rank}` : ''">{{ data.me.rank || '—' }}</span>
          <span v-if="rankDelta" class="bar-delta" :class="rankDelta.dir">{{ rankDelta.text }}</span>
        </span>
        <div class="bar-copy">
          <b class="bar-val">
            {{
              data.me.rank
                ? `第 ${data.me.rank} 名 · ${data.me.value} ${data.unit} · ${data.me.secondary} ${data.secondaryUnit}`
                : `暂未上榜 · ${data.me.value} ${data.unit}`
            }}
          </b>
          <span class="bar-gap">{{ data.me.gapText }}</span>
        </div>
        <RouterLink to="/" class="btn btn-primary btn-sm bar-cta">去打卡</RouterLink>
      </template>
      <template v-else-if="!data.visible">
        <span class="bar-rk off"><AppIcon name="flag" :size="15" /></span>
        <div class="bar-copy">
          <b class="bar-val">已关闭公开上榜</b>
          <span class="bar-gap">开启后才会出现在榜单中</span>
        </div>
        <RouterLink to="/me" class="btn btn-outline btn-sm bar-cta">去开启</RouterLink>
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

/* ---------- 5 个榜单 Tab：吸顶 + 横向滑动 ---------- */
.board-tabs {
  position: sticky;
  top: var(--header-h);
  z-index: 40;
  margin: 0 -4px 10px;
  padding: 8px 4px;
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border-bottom: 1px solid transparent;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.board-seg {
  position: relative;
  display: flex;
  width: 100%;
  overflow-x: auto;
  flex-wrap: nowrap;
  scrollbar-width: none;
  gap: 2px;
}

.seg-ink {
  position: absolute;
  bottom: 3px;
  height: 3px;
  border-radius: 2px;
  background: var(--brand);
  opacity: 0;
  pointer-events: none;
  transition: left 0.3s cubic-bezier(0.2, 0.85, 0.3, 1), width 0.3s cubic-bezier(0.2, 0.85, 0.3, 1), opacity 0.2s ease;
  z-index: 3;
}

.board-seg button {
  position: relative;
  z-index: 2;
}

.board-seg::-webkit-scrollbar {
  display: none;
}

.board-seg button {
  flex: 1 0 auto;
  padding: 0 10px;
  font-size: 13px;
  height: 32px;
}

.board-seg button.on {
  color: var(--brand-dark);
}

.board-meta {
  margin-bottom: 10px;
}

/* ---------- 前三名领奖台 ---------- */
.podium {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: end;
  gap: 6px;
  padding: 18px 4px 10px;
  border-bottom: 1px solid var(--line);
  margin-bottom: 4px;
}

.podium-item {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  min-width: 0;
  text-align: center;
  animation: podium-up 0.56s cubic-bezier(0.2, 0.85, 0.3, 1.04) both;
}

.podium-item.p2 {
  animation-delay: 0.04s;
}

.podium-item.p1 {
  animation-delay: 0.16s;
}

.podium-item.p3 {
  animation-delay: 0.28s;
}

@keyframes podium-up {
  from {
    opacity: 0;
    transform: translateY(26px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.pod-ava {
  display: inline-grid;
  place-items: center;
  border-radius: 50%;
  background: #fff;
  padding: 2px;
  flex: none;
  animation: pod-pop 0.44s cubic-bezier(0.2, 1.45, 0.4, 1) both;
}

.podium-item.p1 .pod-ava {
  animation-delay: 0.34s;
}

.podium-item.p2 .pod-ava {
  animation-delay: 0.14s;
}

.podium-item.p3 .pod-ava {
  animation-delay: 0.42s;
}

@keyframes pod-pop {
  from {
    opacity: 0;
    transform: scale(0.55);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

.pod-ava.s1 {
  border: 3px solid #ffc53d;
  box-shadow: 0 6px 16px rgba(255, 183, 43, 0.35);
}

.pod-ava.s2 {
  border: 3px solid #c3c9d4;
  box-shadow: 0 4px 10px rgba(160, 168, 182, 0.3);
}

.pod-ava.s3 {
  border: 3px solid #e3a36d;
  box-shadow: 0 4px 10px rgba(210, 140, 80, 0.28);
}

/* 头像可点：弹出聊天对话框 */
.pod-ava-chat {
  cursor: pointer;
}

.ava-btn {
  flex: none;
  display: inline-flex;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: none;
  line-height: 0;
  cursor: pointer;
  transition: transform 0.15s ease;
}

.ava-btn:hover {
  transform: scale(1.06);
}

.ava-btn:active {
  transform: scale(0.94);
}

/* 纯 CSS 皇冠（第 1 名头顶，金色渐变） */
.podium-crown {
  width: 34px;
  height: 24px;
  background: linear-gradient(180deg, #ffe27a 0%, #ffb02e 55%, #f08a00 100%);
  clip-path: polygon(50% 0%, 66% 36%, 100% 14%, 86% 100%, 14% 100%, 0% 14%, 34% 36%);
  filter: drop-shadow(0 3px 4px rgba(240, 138, 0, 0.38));
  /* 皇冠先从上方落下「戴」到冠军头上，再轻微浮动 */
  animation: crown-drop 0.55s cubic-bezier(0.2, 1.45, 0.4, 1) 0.62s both, crown-float 2.4s ease-in-out 1.25s infinite;
}

@keyframes crown-drop {
  0% {
    opacity: 0;
    transform: translateY(-26px) rotate(-16deg) scale(0.8);
  }
  70% {
    opacity: 1;
    transform: translateY(3px) rotate(4deg) scale(1.04);
  }
  100% {
    opacity: 1;
    transform: translateY(0) rotate(0) scale(1);
  }
}

@keyframes crown-float {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-2px); }
}

@media (prefers-reduced-motion: reduce) {
  .podium-crown { animation: none; }
}

.podium-name {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--ink);
  line-height: 1.35;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pod-me {
  flex: none;
  transform: scale(0.9);
}

.podium-val {
  font-size: 12px;
  font-weight: 700;
  color: var(--brand);
  line-height: 1.35;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.podium-val small {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--ink-3);
}

.podium-base {
  width: 100%;
  margin-top: 4px;
  border-radius: 10px 10px 4px 4px;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 6px;
  color: #fff;
}

.podium-base i {
  font-style: normal;
  font-size: 17px;
  font-weight: 800;
  line-height: 1;
}

.podium-base.b1 {
  height: 62px;
  background: linear-gradient(180deg, #ffd45c 0%, #ffb02e 100%);
  box-shadow: 0 6px 14px rgba(255, 176, 46, 0.32);
}

.podium-base.b2 {
  height: 46px;
  background: linear-gradient(180deg, #d6dbe4 0%, #b4bcc9 100%);
}

.podium-base.b3 {
  height: 36px;
  background: linear-gradient(180deg, #efba8b 0%, #d99661 100%);
}

.podium-only {
  display: block;
  text-align: center;
  padding: 12px 8px 10px;
}

/* ---------- 手机端吸底：我的排名条 ---------- */
.my-bar {
  display: none;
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

/* ---------- v4.3 动效：榜单切换淡入、行错峰、吸底条滑入 ---------- */
.board-grid {
  animation: board-in 0.3s ease both;
}

@keyframes board-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.lb-row {
  animation: row-in 0.32s ease both;
  animation-delay: calc(var(--i, 0) * 30ms);
}

@keyframes row-in {
  from {
    opacity: 0;
    transform: translateX(10px);
  }
  to {
    opacity: 1;
    transform: translateX(0);
  }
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

@media (max-width: 899px) {
  .board-page {
    padding-bottom: calc(var(--tab-h) + env(safe-area-inset-bottom) + 92px);
  }

  .my-bar {
    position: fixed;
    left: 10px;
    right: 10px;
    bottom: calc(var(--tab-h) + env(safe-area-inset-bottom) + 10px);
    z-index: 50;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 10px 9px 12px;
    border-radius: 16px;
    background: rgba(255, 255, 255, 0.97);
    border: 1px solid var(--line);
    box-shadow: 0 10px 28px rgba(20, 16, 24, 0.16);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    animation: bar-in 0.34s cubic-bezier(0.2, 0.95, 0.3, 1.02) both;
  }

  @keyframes bar-in {
    from {
      opacity: 0;
      transform: translateY(22px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .bar-rank-wrap {
    position: relative;
    display: inline-flex;
    flex: none;
  }

  .bar-delta {
    position: absolute;
    top: -9px;
    right: -10px;
    padding: 1px 5px;
    border-radius: 999px;
    font-size: 9.5px;
    font-weight: 800;
    line-height: 1.4;
    color: #fff;
    white-space: nowrap;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.16);
    animation: delta-pop 0.42s cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }

  .bar-delta.up {
    background: #16a34a;
  }

  .bar-delta.down {
    background: var(--ink-3);
  }

  @keyframes delta-pop {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.5);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .bar-rk {
    flex: none;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    font-size: 14px;
    font-weight: 800;
    color: var(--ink-2);
    background: var(--bg-3);
    font-variant-numeric: tabular-nums;
  }

  .bar-rk.r1 {
    background: linear-gradient(135deg, #ffd45c, #ffb02e);
    color: #fff;
  }

  .bar-rk.r2 {
    background: linear-gradient(135deg, #d6dbe4, #b4bcc9);
    color: #fff;
  }

  .bar-rk.r3 {
    background: linear-gradient(135deg, #efba8b, #d99661);
    color: #fff;
  }

  .bar-rk.off {
    background: var(--bg-3);
    color: var(--ink-3);
  }

  .bar-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .bar-val {
    font-size: 12.5px;
    font-weight: 700;
    color: var(--ink);
    line-height: 1.4;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .bar-gap {
    font-size: 11px;
    color: var(--ink-3);
    line-height: 1.4;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .bar-cta {
    flex: none;
  }
}

@media (max-width: 640px) {
  .page-title {
    font-size: 21px;
  }

  .board-tabs {
    margin-left: -12px;
    margin-right: -12px;
    padding-left: 12px;
    padding-right: 12px;
  }

  .podium {
    padding: 14px 0 8px;
  }
}
</style>
