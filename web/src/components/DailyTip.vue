<script setup lang="ts">
import { computed, ref } from 'vue';
import AppIcon from './AppIcon.vue';
import { todayLocal } from '@/lib/format';
import { TIPS, tipForDate } from '@/lib/tips';

/**
 * 今日小贴士（轻量内容卡片）：每天一条运动/恢复/营养常识，
 * 同一天全局一致（按本地日期确定性取），点「换一条」可在本机顺延查看其他条目。
 */
const offset = ref(0);
const current = computed(() => tipForDate(todayLocal(), offset.value));

function nextTip() {
  offset.value = (offset.value + 1) % TIPS.length;
}
</script>

<template>
  <section class="card daily-tip" aria-label="今日小贴士">
    <div class="tip-head">
      <span class="tip-badge"><AppIcon name="bulb" :size="15" /></span>
      <span class="tip-label">今日小贴士</span>
      <span class="tip-index tiny muted">{{ current.index + 1 }} / {{ TIPS.length }}</span>
      <button type="button" class="tip-next" @click="nextTip">换一条</button>
    </div>
    <b class="tip-title">{{ current.tip.title }}</b>
    <p class="tip-text">{{ current.tip.text }}</p>
  </section>
</template>

<style scoped>
.daily-tip {
  padding: 13px 15px 14px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  background: linear-gradient(180deg, #fff8f6 0%, #ffffff 62%);
  border-color: #ffe1da;
}

.tip-head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.tip-badge {
  width: 24px;
  height: 24px;
  border-radius: 8px;
  background: var(--brand-soft);
  color: var(--brand);
  display: grid;
  place-items: center;
  flex: none;
}

.tip-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--brand-dark);
  letter-spacing: 0.01em;
}

.tip-index {
  margin-left: auto;
  font-variant-numeric: tabular-nums;
}

.tip-next {
  flex: none;
  font-size: 12px;
  font-weight: 600;
  color: var(--brand);
  padding: 3px 8px;
  border-radius: 999px;
  background: #fff;
  border: 1px solid #ffd6cd;
  transition: background 0.15s ease, color 0.15s ease;
}

.tip-next:hover {
  background: var(--brand);
  border-color: var(--brand);
  color: #fff;
}

.tip-title {
  font-size: 14px;
  font-weight: 700;
  line-height: 1.45;
  color: var(--ink);
}

.tip-text {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--ink-2);
}
</style>
