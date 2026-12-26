<script setup lang="ts">
import { computed } from 'vue';
import type { FitnessStats, TodayResponse } from '@/types';
import AppIcon from './AppIcon.vue';
import CountUp from './CountUp.vue';
import { formatDateCN, weekdayCN, WEEK_LABEL } from '@/lib/format';

const props = defineProps<{
  today: TodayResponse;
  stats: FitnessStats | null;
  busy?: boolean;
  last?: { typeLabel: string; durationMin: number } | null;
  quickBusy?: boolean;
}>();
const emit = defineEmits<{ (e: 'checkin'): void; (e: 'undo'): void; (e: 'quick'): void }>();

const streak = computed(() => props.stats?.currentStreak ?? 0);
const streakHint = computed(() => {
  if (props.today.checkedIn) return '已打卡，明天继续';
  if (streak.value > 0) return `今天打卡后延续到 ${streak.value + 1} 天`;
  return '今天打卡，重新开始连续';
});
const dateLabel = computed(() => `${formatDateCN(props.today.date)} · ${weekdayCN(props.today.date)}`);
// 本周已完成的正式打卡天数（today.week 中 state=done 的天数，含今天已打卡）
const weekDone = computed(() => props.today.week.filter((d) => d.state === 'done').length);
const totalMinutes = computed(() => props.stats?.totalMinutes ?? 0);
const doneLine = computed(() => {
  const c = props.today.checkin;
  if (!c) return '';
  return `${c.typeLabel} · ${c.durationMin} 分钟${c.calories != null ? ` · 约 ${c.calories} 千卡` : ''}${c.isPublic ? ' · 已公开到首页' : ''}`;
});
</script>

<template>
  <section class="today-card">
    <div class="streak-row">
      <div class="streak-main">
        <span class="streak-num"><CountUp :value="streak" :duration="520" /></span>
        <div class="streak-copy">
          <b class="streak-title">天连续打卡</b>
          <span class="streak-hint">{{ streakHint }}</span>
        </div>
      </div>
      <div class="streak-side">
        <span>最长 <b>{{ stats?.longestStreak ?? 0 }}</b> 天</span>
        <span>累计 <b>{{ stats?.totalCount ?? 0 }}</b> 天</span>
        <span v-if="stats && stats.checkedInToday === false && (stats.makeupDays ?? 0) > 0" class="side-extra">
          含补卡 {{ stats.makeupDays }} 天
        </span>
      </div>
    </div>

    <div class="divider" />

    <div class="task-head">
      <span class="task-title">
        <AppIcon name="flame" :size="15" />
        今日打卡
      </span>
      <span class="task-head-right">
        <span class="task-date">{{ dateLabel }}</span>
        <RouterLink to="/calendar" class="cal-link" aria-label="打开日历">
          <AppIcon name="calendar" :size="13" />
          日历
        </RouterLink>
      </span>
    </div>

    <p class="task-note">练了就记一笔：类型、时长、消耗，照片和位置都可以带上。</p>

    <div class="week" aria-label="本周打卡">
      <div v-for="d in today.week" :key="d.date" class="day">
        <span class="mark" :class="d.state">{{ WEEK_LABEL[d.weekday] }}</span>
        <span class="date-num">{{ Number(d.date.slice(8)) }}</span>
      </div>
    </div>

    <div class="week-sum">
      <span>本周正式打卡 <b>{{ weekDone }}</b> 天</span>
      <i />
      <span>累计 <b>{{ totalMinutes }}</b> 分钟</span>
      <i />
      <span v-if="totalMinutes > 0">约等于 <b>{{ Math.round(totalMinutes / 30) }}</b> 个半小时</span>
      <span v-else>从今天开始攒第一笔</span>
    </div>

    <template v-if="!today.checkedIn">
      <button type="button" class="btn btn-primary btn-lg btn-block" :disabled="busy" @click="emit('checkin')">
        <AppIcon name="check" :size="17" />
        完成打卡
      </button>
      <button v-if="last" type="button" class="quick-btn" :class="{ loading: quickBusy }" :disabled="busy || quickBusy" @click="emit('quick')">
        <span v-if="quickBusy" class="spinner dark" aria-hidden="true" />
        <AppIcon v-else name="play" :size="12" />
        {{ quickBusy ? '正在快速打卡…' : `快速打卡（${last!.typeLabel} · ${last!.durationMin} 分钟）` }}
      </button>
    </template>
    <template v-else>
      <div class="done-box">
        <span class="done-text">
          <AppIcon name="check" :size="15" />
          今日已打卡{{ doneLine ? ` · ${doneLine}` : '' }}
        </span>
        <button type="button" class="link-btn" :disabled="busy" @click="emit('undo')">撤销打卡</button>
      </div>
      <span class="tiny muted center">仅当天创建的正式打卡可撤销；撤销后动态与点赞一并删除</span>
    </template>
  </section>
</template>

<style scoped>
.quick-btn {
  align-self: center;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-2);
  padding: 2px 6px;
  border-radius: 8px;
  transition: color 0.15s ease;
}

.quick-btn :deep(svg) {
  color: var(--brand);
}

.quick-btn:hover:not(:disabled) {
  color: var(--brand);
}

.quick-btn:disabled {
  opacity: 0.6;
}

.today-card {
  background: #fff;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  box-shadow: var(--shadow-1);
  padding: 16px 16px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.streak-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.streak-main {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  min-width: 0;
}

.streak-num {
  font-size: 44px;
  font-weight: 800;
  line-height: 0.92;
  letter-spacing: -0.03em;
  color: var(--brand);
}

.streak-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-bottom: 2px;
}

.streak-title {
  font-size: 14.5px;
  line-height: 1.3;
}

.streak-hint {
  font-size: 12px;
  color: var(--ink-3);
  line-height: 1.35;
}

.streak-side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  font-size: 12px;
  color: var(--ink-3);
  white-space: nowrap;
  padding-top: 2px;
}

.streak-side b {
  color: var(--ink);
  font-weight: 700;
}

.side-extra {
  font-size: 11px;
  color: var(--muted);
}

.divider {
  height: 1px;
  background: var(--line);
  margin: 2px 0;
}

.task-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.task-title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink);
}

.task-title :deep(svg) {
  color: var(--brand);
}

.task-head-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.task-date {
  font-size: 12px;
  color: var(--ink-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cal-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex: none;
  font-size: 12px;
  font-weight: 600;
  color: var(--brand);
  padding: 3px 8px;
  border-radius: 999px;
  background: var(--brand-soft);
  white-space: nowrap;
  transition: background 0.15s ease, color 0.15s ease;
}

.cal-link:hover {
  background: var(--brand);
  color: #fff;
}

/* 本周 / 累计小计行 */
.week-sum {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 4px 8px;
  font-size: 12px;
  color: var(--ink-3);
  line-height: 1.5;
}

.week-sum b {
  color: var(--ink);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.week-sum i {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: #d0d0d8;
  flex: none;
}

.plan-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.plan-name {
  font-size: 15.5px;
  font-weight: 700;
  letter-spacing: -0.01em;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.link {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--brand);
  white-space: nowrap;
  flex: none;
}

.link:hover {
  color: var(--brand-dark);
}

.task-note {
  font-size: 12.5px;
  color: var(--ink-3);
  line-height: 1.6;
}

.task-note.rest {
  color: var(--warn);
  background: var(--warn-soft);
  padding: 7px 10px;
  border-radius: var(--radius-sm);
}

.week {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
  text-align: center;
  padding: 2px 0 0;
}

.day {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.date-num {
  font-size: 10.5px;
  color: var(--ink-3);
  line-height: 1;
}

.mark {
  width: 30px;
  height: 30px;
  border-radius: 10px;
  display: inline-grid;
  place-items: center;
  font-size: 12px;
  font-weight: 600;
  border: 1.5px dashed #d5d5de;
  color: var(--muted);
  background: #fff;
}

.mark.done {
  background: var(--brand);
  border: 1.5px solid var(--brand);
  color: #fff;
  box-shadow: 0 3px 8px rgba(255, 43, 78, 0.24);
}

.mark.makeup {
  border: 1.5px solid var(--brand);
  color: var(--brand);
  background: repeating-linear-gradient(45deg, #fff 0 4px, var(--brand-soft-2) 4px 8px);
}

.mark.today {
  border: 2px solid var(--brand);
  color: var(--brand);
  font-weight: 700;
}

.mark.missed {
  border: 1.5px dashed #d5d5de;
  color: var(--muted);
}

.mark.todo {
  border: 1.5px dashed #e2e2ea;
  color: #c2c2cc;
}

.done-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 14px;
  background: var(--bg-2);
  border: 1px solid var(--line);
  animation: done-pop 0.42s cubic-bezier(0.2, 1.3, 0.4, 1) both;
}

@keyframes done-pop {
  0% {
    opacity: 0;
    transform: scale(0.94);
  }
  60% {
    opacity: 1;
    transform: scale(1.02);
  }
  100% {
    transform: scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .done-box {
    animation: none;
  }
}

.done-text {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-2);
  line-height: 1.5;
  min-width: 0;
}

.done-text :deep(svg) {
  color: var(--ok);
  flex: none;
}

.link-btn {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--brand);
  white-space: nowrap;
  flex: none;
}

.link-btn:hover {
  color: var(--brand-dark);
}

.link-btn:disabled {
  opacity: 0.5;
}

.center {
  text-align: center;
}

@media (max-width: 380px) {
  .streak-num {
    font-size: 38px;
  }
}
</style>
