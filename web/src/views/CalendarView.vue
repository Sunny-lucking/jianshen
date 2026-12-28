<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@peigexing/auth-kit/vue';
import { api, ApiError } from '@/api/client';
import type { Checkin, CheckinResult, MonthDay, MonthResponse } from '@/types';
import AppIcon from '@/components/AppIcon.vue';
import PhotoGrid from '@/components/PhotoGrid.vue';
import CheckinSheet from '@/components/CheckinSheet.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import { toast } from '@/stores/toast';
import {
  currentMonth,
  diffDaysStr,
  formatDateCN,
  shiftMonth,
  weekdayCN,
  weekdayIndex,
} from '@/lib/format';

const auth = useAuthStore();
const router = useRouter();

const month = ref(currentMonth());
const data = ref<MonthResponse | null>(null);
const loading = ref(false);
const selectedDate = ref('');
const detail = ref<Checkin | null>(null);
const detailLoading = ref(false);
// 运动项目（v5.0 多项运动）：如「有氧 25 分钟 + 力量 30 分钟」；老数据回退为单项
const detailExercisesText = computed(() => {
  const d = detail.value;
  if (!d) return '';
  const list = d.exercises && d.exercises.length ? d.exercises : null;
  if (!list) return d.typeLabel;
  return list.map((e) => `${e.typeLabel} ${e.durationMin} 分钟`).join(' + ');
});
const detailError = ref('');

const sheetOpen = ref(false);
const sheetDate = ref('');
const confirmUndo = ref(false);
const undoing = ref(false);

const dayMap = computed(() => new Map((data.value?.days || []).map((d) => [d.date, d])));
const today = computed(() => data.value?.today || '');

const monthLabel = computed(() => {
  const [y, m] = month.value.split('-').map(Number);
  return `${y} 年 ${m} 月`;
});

const monthStats = computed(() => {
  const days = data.value?.days || [];
  return { formal: days.filter((d) => !d.isMakeup).length, makeup: days.filter((d) => d.isMakeup).length };
});

interface Cell {
  date: string;
  day: number;
  cls: string;
  rec?: MonthDay;
}

const cells = computed<Cell[]>(() => {
  const [y, m] = month.value.split('-').map(Number);
  const total = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const res: Cell[] = [];
  for (let i = 1; i <= total; i += 1) {
    const date = `${month.value}-${String(i).padStart(2, '0')}`;
    const rec = dayMap.value.get(date);
    const classes: string[] = [];
    if (rec) classes.push(rec.isMakeup ? 'mk' : 'done');
    if (date === today.value) classes.push('today');
    else if (!rec && date < today.value) classes.push('miss');
    else if (!rec && date > today.value) classes.push('dim');
    if (date === selectedDate.value) classes.push('sel');
    res.push({ date, day: i, cls: classes.join(' '), rec });
  }
  return res;
});

/** 未打卡日能否补卡：过去 1–7 天内、无记录、有券 */
function makeupState(date: string): { ok: boolean; reason: string } {
  const t = today.value;
  if (!t) return { ok: false, reason: '' };
  if (date >= t) return { ok: false, reason: date === t ? '' : '还没到这一天' };
  const gap = diffDaysStr(date, t);
  if (gap > 7) return { ok: false, reason: '只能补过去 7 天内漏打的日期' };
  if (dayMap.value.has(date)) return { ok: false, reason: '' };
  const cards = data.value?.makeupCards ?? 0;
  if (cards < 1) return { ok: false, reason: '补卡券不足（每自然月发放 1 张，上限 3 张）' };
  return { ok: true, reason: '' };
}

const selectedMakeup = computed(() => makeupState(selectedDate.value));

async function loadDetail() {
  const date = selectedDate.value;
  detail.value = null;
  detailError.value = '';
  if (!date || !auth.user) return;
  detailLoading.value = true;
  try {
    const res = await api.dayCheckin(date);
    if (selectedDate.value === date) detail.value = res.checkin;
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 404)) {
      detailError.value = err instanceof ApiError ? err.message : '详情加载失败';
    }
  } finally {
    detailLoading.value = false;
  }
}

async function loadMonth() {
  if (!auth.user) {
    data.value = null;
    return;
  }
  loading.value = true;
  try {
    const res = await api.monthCheckins(month.value);
    data.value = res;
    const t = res.today;
    if (!selectedDate.value || !selectedDate.value.startsWith(res.month)) {
      selectedDate.value = t.startsWith(res.month) ? t : `${res.month}-01`;
    }
    await loadDetail();
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 401)) toast('日历加载失败，请稍后重试', 'error');
  } finally {
    loading.value = false;
  }
}

function changeMonth(delta: number) {
  month.value = shiftMonth(month.value, delta);
  selectedDate.value = '';
  void loadMonth();
}

function backToToday() {
  month.value = today.value ? today.value.slice(0, 7) : currentMonth();
  selectedDate.value = today.value || '';
  void loadMonth();
}

function selectDay(date: string) {
  selectedDate.value = date;
  void loadDetail();
}

onMounted(() => {
  if (auth.user) void loadMonth();
});

watch(
  () => auth.user?.id,
  (id, old) => {
    if (id) {
      selectedDate.value = '';
      month.value = currentMonth();
      void loadMonth();
    } else if (old) {
      data.value = null;
      detail.value = null;
      confirmUndo.value = false;
    }
  },
);

function openMakeup() {
  if (!selectedMakeup.value.ok) return;
  sheetDate.value = selectedDate.value;
  sheetOpen.value = true;
}

function onMakeupDone(_result: CheckinResult) {
  sheetOpen.value = false;
  toast('补卡成功，已计入累计与总时长', 'success');
  void loadMonth();
}

async function undoCheckin() {
  const id = detail.value?.id;
  if (!id || undoing.value) return;
  undoing.value = true;
  try {
    await api.deleteCheckin(id);
    confirmUndo.value = false;
    toast('已撤销今日打卡', 'success');
    await loadMonth();
  } catch (err) {
    toast(err instanceof ApiError ? err.message : '撤销失败，请稍后重试', 'error');
  } finally {
    undoing.value = false;
  }
}

const detailDateLabel = computed(() => `${formatDateCN(selectedDate.value)} · ${weekdayCN(selectedDate.value)}`);
</script>

<template>
  <div class="page calendar-page">
    <div class="container">
      <div class="page-head">
        <div>
          <h1 class="page-title">打卡日历</h1>
          <p class="page-desc">按月回看打卡记录：哪天练了、哪天补的、哪天漏了；点日期看详情，漏打的日期可以补卡。</p>
        </div>
        <div class="legend">
          <span><i class="dot done" />正式打卡</span>
          <span><i class="dot mk" />补卡</span>
          <span><i class="dot miss" />未打卡</span>
          <span><i class="dot today" />今天</span>
        </div>
      </div>

      <!-- 游客 -->
      <div v-if="!auth.user" class="empty-login card">
        <span class="mark">健</span>
        <h2>登录后查看你的打卡日历</h2>
        <p>日历、连续天数、补卡券与统计都跟随培歌行统一账号保存，登录一次即可同步使用。</p>
        <button type="button" class="btn btn-primary btn-lg" @click="auth.openLogin()">立即登录</button>
      </div>

      <div v-else class="cal-grid">
        <!-- 月历 -->
        <section class="card cal-card">
          <div class="cal-head">
            <div class="row gap-6">
              <button type="button" class="icon-btn" aria-label="上个月" @click="changeMonth(-1)">
                <AppIcon name="back" :size="17" />
              </button>
              <span class="cal-title">{{ monthLabel }}</span>
              <button type="button" class="icon-btn" aria-label="下个月" @click="changeMonth(1)">
                <AppIcon name="chevron" :size="17" />
              </button>
            </div>
            <div class="row gap-8">
              <span class="tiny muted">本月 {{ monthStats.formal }} 次 · 补卡 {{ monthStats.makeup }}</span>
              <button v-if="today && !month.startsWith(today.slice(0, 7))" type="button" class="btn btn-ghost btn-xs" @click="backToToday">回到今天</button>
            </div>
          </div>

          <div v-if="loading && !data" class="skeleton" style="height: 320px" />
          <template v-else>
            <div class="cal-weekdays">
              <span v-for="w in ['一', '二', '三', '四', '五', '六', '日']" :key="w">{{ w }}</span>
            </div>
            <div class="cal-grid-days">
              <span v-for="n in Math.max(0, weekdayIndex(`${month}-01`) - 1)" :key="`b${n}`" class="cell blank" />
              <button
                v-for="c in cells"
                :key="c.date"
                type="button"
                class="cell"
                :class="[c.cls, { sel: c.date === selectedDate }]"
                :title="c.rec ? `${c.rec.typeLabel} ${c.rec.durationMin} 分钟` : c.date"
                @click="selectDay(c.date)"
              >
                <span class="day-num">{{ c.day }}</span>
                <i v-if="c.rec" class="mark-dot" :class="c.rec.isMakeup ? 'dia' : 'solid'" />
              </button>
            </div>
          </template>

          <div class="coupon-bar">
            <div class="row gap-8">
              <span class="coupon-mark"><AppIcon name="spark" :size="15" /></span>
              <div class="col">
                <b class="coupon-title">补卡券 {{ data?.makeupCards ?? 0 }} 张</b>
                <span class="tiny muted">每月 1 日发放 1 张（上限 3 张）· 可补最近 7 天内漏打的日期 · 补卡不计连续、不计成就</span>
              </div>
            </div>
          </div>
        </section>

        <!-- 日期详情 -->
        <aside class="cal-side">
          <div class="card detail-card">
            <div class="row between gap-10">
              <span class="card-title">{{ detailDateLabel }}</span>
              <span v-if="detail" class="tag" :class="detail.isMakeup ? 'tag-ok' : 'tag-brand'">
                {{ detail.isMakeup ? '补卡' : '已打卡' }}
              </span>
            </div>

            <div v-if="detailLoading" class="skeleton" style="height: 120px; margin-top: 10px" />
            <template v-else-if="detail">
              <div class="detail-grid">
                <div class="dg-item"><span>{{ detail.exercises && detail.exercises.length > 1 ? '项目' : '类型' }}</span><b>{{ detailExercisesText }}</b></div>
                <div class="dg-item"><span>时长</span><b>{{ detail.durationMin }} 分钟</b></div>
                <div class="dg-item"><span>消耗</span><b>{{ detail.calories != null ? `约 ${detail.calories} 千卡（估算）` : '—' }}</b></div>
                <div class="dg-item"><span>来源</span><b>{{ detail.isMakeup ? '补卡' : '正式打卡' }}</b></div>
              </div>
              <div v-if="detail.note" class="detail-line"><b>备注</b><span>{{ detail.note }}</span></div>
              <div v-if="detail.location" class="detail-line">
                <b>定位</b>
                <span class="detail-loc"><AppIcon name="pin" :size="13" />{{ detail.location }}</span>
              </div>
              <div v-if="detail.items.length" class="detail-line">
                <b>动作快照</b>
                <span class="row gap-6 wrap">
                  <span v-for="(it, i) in detail.items" :key="i" class="tag" :title="it.meta || ''">{{ it.title }}</span>
                </span>
              </div>
              <div v-if="detail.photos.length" class="detail-line">
                <b>照片</b>
                <PhotoGrid :photos="detail.photos" size="sm" />
              </div>
              <div class="detail-line">
                <b>公开到首页</b>
                <span>{{ detail.isMakeup ? '补卡不会公开' : detail.isPublic ? '已公开（出现在「大家的打卡」）' : '未公开' }}</span>
              </div>
              <div v-if="detail.isMakeup" class="hint-line">补卡记录不可撤销；消耗的补卡券不退还。</div>
              <div v-else-if="detail.canUndo" class="detail-actions">
                <button type="button" class="btn btn-danger btn-sm" @click="confirmUndo = true">
                  <AppIcon name="trash" :size="14" /> 撤销今日打卡
                </button>
                <span class="tiny muted">仅当天创建的正式打卡可撤销</span>
              </div>
              <div v-else class="hint-line">跨日记录不可撤销；如需隐藏动态，可到「我的」关闭「公开我的打卡到首页」。</div>
            </template>

            <template v-else>
              <div class="no-record">
                <span class="empty-icon"><AppIcon name="calendar" :size="22" /></span>
                <template v-if="selectedDate === today">
                  <b class="no-title">今天还没有打卡</b>
                  <span class="tiny muted">回到首页完成训练后打卡，记录会出现在这里。</span>
                  <RouterLink to="/" class="btn btn-primary btn-sm">去首页打卡</RouterLink>
                </template>
                <template v-else-if="selectedDate > today">
                  <b class="no-title">还没到这一天</b>
                  <span class="tiny muted">未来的日期不会产生补卡入口。</span>
                </template>
                <template v-else-if="selectedMakeup.ok">
                  <b class="no-title">这一天没有打卡记录</b>
                  <span class="tiny muted">可以用 1 张补卡券补上：计入累计与总时长，但不计连续、不计成就，也不会公开到首页。</span>
                  <button type="button" class="btn btn-primary btn-sm" @click="openMakeup">
                    <AppIcon name="plus" :size="14" /> 补卡（消耗 1 张券）
                  </button>
                </template>
                <template v-else>
                  <b class="no-title">这一天没有打卡记录</b>
                  <span class="tiny muted">{{ selectedMakeup.reason || '该日期不可补卡' }}</span>
                </template>
              </div>
              <div v-if="detailError" class="form-error">{{ detailError }}</div>
            </template>
          </div>

          <div class="card rules-card">
            <b class="card-title">规则速览</b>
            <ul class="rule-list">
              <li>连续天数只统计正式打卡，补卡不参与连续与成就。</li>
              <li>只能补过去 7 天内漏打的日期，且该日没有记录、名下有可用补卡券。</li>
              <li>补卡券每自然月首次访问发放 1 张，持有上限 3 张，补卡后不可撤销。</li>
              <li>撤销打卡仅限当天创建的正式打卡，撤销后首页动态与点赞一并删除。</li>
            </ul>
          </div>
        </aside>
      </div>
    </div>

    <CheckinSheet
      :open="sheetOpen"
      mode="makeup"
      :date="sheetDate"
      :makeup-cards="data?.makeupCards ?? 0"
      @close="sheetOpen = false"
      @done="onMakeupDone"
    />
    <ConfirmDialog
      :open="confirmUndo"
      title="撤销今日打卡？"
      text="撤销后今天的打卡记录、首页动态与点赞会一并删除，连续天数与累计会重新计算。"
      confirm-text="撤销打卡"
      danger
      :busy="undoing"
      @cancel="confirmUndo = false"
      @confirm="undoCheckin"
    />
  </div>
</template>

<style scoped>
.page-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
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
  max-width: 560px;
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  font-size: 12px;
  color: var(--ink-2);
}

.legend span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  display: inline-block;
  flex: none;
}

.dot.done { background: var(--brand); }
.dot.mk { background: var(--brand-soft-2); border: 1.5px solid var(--brand); }
.dot.miss { border: 1.5px dashed #c4c4ce; }
.dot.today { border: 2px solid var(--brand); }

.empty-login {
  padding: 46px 20px 42px;
}

.cal-grid {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.cal-card {
  padding: 16px;
}

.cal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}

.cal-title {
  font-size: 17px;
  font-weight: 800;
  letter-spacing: -0.01em;
  min-width: 96px;
  text-align: center;
}

.cal-weekdays {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  text-align: center;
  font-size: 12px;
  color: var(--ink-3);
  padding: 4px 0 6px;
}

.cal-grid-days {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px 2px;
}

.cell {
  position: relative;
  height: 46px;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  font-size: 13.5px;
  color: var(--ink);
  transition: background 0.15s ease;
}

.cell.blank {
  pointer-events: none;
}

.cell:hover:not(.blank) {
  background: var(--bg-2);
}

.day-num {
  line-height: 1;
  font-weight: 500;
}

.mark-dot {
  width: 5px;
  height: 5px;
  display: block;
  border-radius: 50%;
  background: var(--brand);
}

.mark-dot.dia {
  transform: rotate(45deg);
  border-radius: 1px;
}

.cell.done .day-num {
  font-weight: 700;
}

.cell.mk .day-num {
  font-weight: 700;
  color: var(--brand-dark);
}

.cell.today {
  box-shadow: inset 0 0 0 2px var(--brand);
  color: var(--brand);
  font-weight: 700;
}

.cell.miss {
  border: 1px dashed var(--line-2);
  color: var(--ink-3);
}

.cell.dim {
  color: #c4c4ce;
}

.cell.sel {
  background: var(--bg-3);
}

.cell.today.sel {
  background: var(--brand-soft);
}

.coupon-bar {
  margin-top: 14px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--bg-2);
  border: 1px solid var(--line);
}

.coupon-bar .col {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.coupon-mark {
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: var(--brand-soft);
  color: var(--brand);
  display: grid;
  place-items: center;
  flex: none;
}

.coupon-title {
  font-size: 13px;
}

.cal-side {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

.detail-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.detail-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px 14px;
}

.dg-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
}

.dg-item span {
  color: var(--ink-3);
}

.dg-item b {
  font-weight: 600;
  color: var(--ink);
}

.detail-line {
  display: flex;
  gap: 8px;
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.6;
}

.detail-line b {
  flex: none;
  color: var(--ink-3);
  font-weight: 500;
  min-width: 62px;
}

.detail-line .wrap {
  flex: 0 1 auto;
}

.detail-loc {
  display: inline-flex;
  align-items: flex-start;
  gap: 3px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.detail-loc :deep(svg) {
  flex: none;
  margin-top: 3px;
  color: var(--brand);
}

.hint-line {
  font-size: 12px;
  color: var(--ink-3);
  background: var(--bg-2);
  border-radius: 10px;
  padding: 8px 10px;
  line-height: 1.55;
}

.detail-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.no-record {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
  padding: 18px 6px 12px;
}

.no-title {
  font-size: 14px;
}

.no-record .btn {
  margin-top: 4px;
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
  .cal-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
    align-items: start;
    gap: 20px;
  }

  .cell {
    height: 58px;
    font-size: 14px;
  }
}

@media (max-width: 640px) {
  .page-title {
    font-size: 21px;
  }

  .cell {
    height: 42px;
    font-size: 13px;
    border-radius: 10px;
  }

  .legend {
    width: 100%;
  }
}
</style>
