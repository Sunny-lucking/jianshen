<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useAuthStore } from '@peigexing/auth-kit/vue';
import { api, ApiError } from '@/api/client';
import type { BodyRecord, StatsSummary, TrendResponse } from '@/types';
import AppIcon from '@/components/AppIcon.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import CountUp from '@/components/CountUp.vue';
import DailyTip from '@/components/DailyTip.vue';
import { toast } from '@/stores/toast';
import { formatDateCN, todayLocal, weekdayCN, weekdayIndex } from '@/lib/format';

const auth = useAuthStore();

const range = ref<'week' | 'month'>('week');
const summary = ref<StatsSummary | null>(null);
const trend = ref<TrendResponse | null>(null);
// 近 13 周（90 天）每日训练时长：用于「运动足迹」热力图，与周/月切换无关
const heat = ref<TrendResponse | null>(null);
const records = ref<BodyRecord[]>([]);
const loading = ref(false);
const trendLoading = ref(false);

const form = reactive({ recordDate: todayLocal(), weightKg: '', bodyFatPct: '' });
const savingBody = ref(false);
const bodyError = ref('');
const deleteTarget = ref<BodyRecord | null>(null);
const busy = ref(false);

async function loadAll() {
  if (!auth.user) {
    summary.value = null;
    trend.value = null;
    heat.value = null;
    records.value = [];
    return;
  }
  loading.value = true;
  try {
    const [s, t, r, h] = await Promise.all([
      api.statsSummary(),
      api.statsTrend(range.value),
      api.bodyRecords(),
      api.statsTrend('90d').catch(() => null),
    ]);
    summary.value = s;
    trend.value = t;
    records.value = r.records;
    heat.value = h;
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 401)) toast('统计加载失败，请稍后重试', 'error');
  } finally {
    loading.value = false;
  }
}

async function loadTrend() {
  if (!auth.user) return;
  trendLoading.value = true;
  try {
    trend.value = await api.statsTrend(range.value);
  } catch {
    toast('趋势加载失败，请稍后重试', 'error');
  } finally {
    trendLoading.value = false;
  }
}

function switchRange(r: 'week' | 'month') {
  if (range.value === r) return;
  range.value = r;
  void loadTrend();
}

onMounted(() => {
  if (auth.user) void loadAll();
});

watch(
  () => auth.user?.id,
  (id, old) => {
    if (id) void loadAll();
    else if (old) {
      summary.value = null;
      trend.value = null;
      heat.value = null;
      records.value = [];
    }
  },
);

/* ------------------------------ KPI ------------------------------ */
const kpiCount = computed(() => (range.value === 'week' ? summary.value?.week.count ?? 0 : summary.value?.month.count ?? 0));
const kpiMinutes = computed(() => (range.value === 'week' ? summary.value?.week.minutes ?? 0 : summary.value?.month.minutes ?? 0));
const kpiRangeLabel = computed(() => (range.value === 'week' ? '本周' : '本月'));

/** 本周 vs 上周（正式打卡次数 / 时长） */
function deltaOf(cur: number, prev: number, unit: string) {
  const d = cur - prev;
  return {
    dir: d > 0 ? 'up' : d < 0 ? 'down' : 'flat',
    text: d === 0 ? '与上周持平' : `较上周 ${d > 0 ? '+' : ''}${d} ${unit}`,
  };
}
const countDelta = computed(() => {
  const s = summary.value;
  return s && s.lastWeek ? deltaOf(s.week.count, s.lastWeek.count, '次') : null;
});
const minutesDelta = computed(() => {
  const s = summary.value;
  return s && s.lastWeek ? deltaOf(s.week.minutes, s.lastWeek.minutes, '分') : null;
});

/* ------------------------------ 运动足迹热力图（近 13 周） ------------------------------ */
interface HeatCell {
  key: string;
  blank?: boolean;
  date?: string;
  minutes?: number;
  level?: number;
}
const heatCells = computed<HeatCell[]>(() => {
  const h = heat.value;
  if (!h) return [];
  const cells: HeatCell[] = [];
  // 周一为一周第一行：月初/区间首日前的空位补齐，保证同一列是同一周
  const pad = Math.max(0, Math.min(6, weekdayIndex(h.start) - 1));
  for (let i = 0; i < pad; i += 1) cells.push({ key: `blank-${i}`, blank: true });
  for (const p of h.series) {
    const level = p.minutes <= 0 ? 0 : p.minutes < 15 ? 1 : p.minutes < 30 ? 2 : p.minutes < 60 ? 3 : 4;
    cells.push({ key: p.date, date: p.date, minutes: p.minutes, level });
  }
  return cells;
});
const heatSummary = computed(() => {
  const h = heat.value;
  if (!h) return null;
  return { days: h.series.filter((p) => p.count > 0).length, minutes: h.totalMinutes };
});
const periodText = computed(() => {
  if (range.value === 'week' && summary.value) {
    return `${formatDateCN(summary.value.week.start)} – ${formatDateCN(summary.value.week.end)}`;
  }
  if (summary.value) {
    const m = summary.value.month.month;
    return `${Number(m.slice(0, 4))} 年 ${Number(m.slice(5))} 月`;
  }
  return '';
});

/* ------------------------------ 柱状图 ------------------------------ */
const maxMinutes = computed(() => Math.max(1, ...(trend.value?.series || []).map((p) => p.minutes)));
const bars = computed(() =>
  (trend.value?.series || []).map((p, i) => ({
    date: p.date,
    minutes: p.minutes,
    count: p.count,
    today: trend.value?.today === p.date,
    height: p.minutes > 0 ? Math.max(8, Math.round((p.minutes / maxMinutes.value) * 100)) : 2,
    dayLabel: range.value === 'week' ? weekdayCN(p.date).replace('周', '') : String(Number(p.date.slice(8))),
    showLabel: range.value === 'week' || i % 2 === 0 || i === (trend.value?.series.length || 0) - 1,
  })),
);
const hasTrend = computed(() => (trend.value?.series || []).some((p) => p.minutes > 0));

/* ------------------------------ 体重 ------------------------------ */
const weightRecords = computed(() => records.value.filter((r) => r.weightKg != null));
const latestWeight = computed(() => {
  const list = weightRecords.value;
  return list.length ? list[list.length - 1] : null;
});
const weightChange = computed(() => {
  const list = weightRecords.value;
  if (list.length < 2) return null;
  const first = list[0].weightKg as number;
  const last = list[list.length - 1].weightKg as number;
  return Math.round((last - first) * 10) / 10;
});
const chartPoints = computed(() => {
  const list = weightRecords.value.slice(-12);
  if (list.length < 2) return null;
  const vals = list.map((r) => r.weightKg as number);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const W = 300;
  const H = 84;
  const padX = 8;
  const padY = 10;
  const pts = list.map((r, i) => {
    const x = padX + (i * (W - padX * 2)) / (list.length - 1);
    const y = padY + (1 - ((r.weightKg as number) - min) / span) * (H - padY * 2);
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, record: r };
  });
  return { pts, W, H, polyline: pts.map((p) => `${p.x},${p.y}`).join(' ') };
});

const weightRecordsDesc = computed(() => [...records.value].reverse());

async function saveBody() {
  if (savingBody.value) return;
  bodyError.value = '';
  const w = form.weightKg === '' ? null : Number(form.weightKg);
  const f = form.bodyFatPct === '' ? null : Number(form.bodyFatPct);
  if (w == null && f == null) {
    bodyError.value = '请至少填写体重或体脂率';
    return;
  }
  savingBody.value = true;
  try {
    const res = await api.saveBodyRecord({ recordDate: form.recordDate || todayLocal(), weightKg: w, bodyFatPct: f });
    toast(`已记录 ${formatDateCN(res.record.recordDate)} 的体重数据`, 'success');
    form.weightKg = '';
    form.bodyFatPct = '';
    const r = await api.bodyRecords();
    records.value = r.records;
  } catch (err) {
    bodyError.value = err instanceof ApiError ? err.message : '保存失败，请稍后重试';
  } finally {
    savingBody.value = false;
  }
}

async function confirmDelete() {
  const target = deleteTarget.value;
  if (!target || busy.value) return;
  busy.value = true;
  try {
    await api.deleteBodyRecord(target.id);
    deleteTarget.value = null;
    toast('已删除记录', 'success');
    const r = await api.bodyRecords();
    records.value = r.records;
  } catch (err) {
    toast(err instanceof ApiError ? err.message : '删除失败，请稍后重试', 'error');
  } finally {
    busy.value = false;
  }
}

/* ------------------------------ 本周战报（分享用） ------------------------------ */
interface WeeklyReport {
  start: string;
  end: string;
  days: number;
  minutes: number;
  types: { label: string; minutes: number; pct: number }[];
  streak: number;
  longest: number;
  totalDays: number;
  percent: number | null;
}

const reportOpen = ref(false);
const reportLoading = ref(false);
const report = ref<WeeklyReport | null>(null);

async function openReport() {
  if (!auth.user) {
    auth.openLogin();
    return;
  }
  if (reportLoading.value) return;
  reportLoading.value = true;
  try {
    const [s, t, lb] = await Promise.all([
      api.statsSummary(),
      api.statsTrend('week'),
      api.leaderboard('week', 50).catch(() => null),
    ]);
    report.value = {
      start: s.week.start,
      end: s.week.end,
      days: s.week.count,
      minutes: s.week.minutes,
      types: t.typeDist
        .filter((x) => x.minutes > 0)
        .sort((a, b) => b.minutes - a.minutes)
        .map((x) => ({ label: x.label, minutes: x.minutes, pct: x.pct })),
      streak: s.stats.currentStreak,
      longest: s.stats.longestStreak,
      totalDays: s.stats.totalCount,
      percent: lb && lb.me && lb.me.rank ? (lb.me.percent ?? null) : null,
    };
    reportOpen.value = true;
  } catch (err) {
    toast(err instanceof ApiError ? err.message : '战报生成失败，请稍后重试', 'error');
  } finally {
    reportLoading.value = false;
  }
}

const reportText = computed(() => {
  const r = report.value;
  if (!r) return '';
  const lines = [
    '【每日健身打卡 · 本周战报】',
    `${formatDateCN(r.start)} – ${formatDateCN(r.end)}`,
    `本周正式打卡 ${r.days} 天，共 ${r.minutes} 分钟`,
  ];
  if (r.types.length) lines.push(`最常练：${r.types.slice(0, 2).map((t) => `${t.label} ${t.minutes} 分钟`).join('、')}`);
  lines.push(`当前连续 ${r.streak} 天 · 最长连续 ${r.longest} 天 · 累计 ${r.totalDays} 天`);
  if (r.percent != null && r.days > 0) lines.push(`本周超过 ${r.percent}% 的同榜伙伴`);
  lines.push('一起来每日健身打卡 → https://123.249.108.2/fit/');
  return lines.join('\n');
});

async function copyReport() {
  const text = reportText.value;
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    toast('战报文案已复制，去粘贴分享吧', 'success');
  } catch {
    // 兜底：不支持 Clipboard API 时用临时 textarea 选中复制
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      toast(ok ? '战报文案已复制，去粘贴分享吧' : '复制失败，请长按选择复制', ok ? 'success' : 'error');
    } catch {
      toast('复制失败，请长按选择复制', 'error');
    }
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 用 Canvas 画一张 720×960 的战报图并触发下载（可直接发朋友圈/群） */
function saveReportImage() {
  const r = report.value;
  if (!r) return;
  try {
    const W = 720;
    const H = 960;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const FONT = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';
    // 背景 + 白卡片
    ctx.fillStyle = '#ff2b4e';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.arc(640, 80, 180, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, 40, 48, 640, 864, 36);
    ctx.fill();
    // 标题
    ctx.fillStyle = '#1c1c22';
    ctx.font = `800 46px ${FONT}`;
    ctx.fillText('本周战报', 88, 148);
    ctx.fillStyle = '#8a8a95';
    ctx.font = `400 24px ${FONT}`;
    ctx.fillText(`${r.start} – ${r.end}`, 88, 192);
    // 主数字：本周打卡天数
    ctx.fillStyle = '#ff2b4e';
    ctx.font = `800 128px ${FONT}`;
    const daysStr = String(r.days);
    ctx.fillText(daysStr, 84, 356);
    const dw = ctx.measureText(daysStr).width;
    ctx.fillStyle = '#1c1c22';
    ctx.font = `700 34px ${FONT}`;
    ctx.fillText('天 正式打卡', 84 + dw + 14, 350);
    ctx.fillStyle = '#55555f';
    ctx.font = `400 26px ${FONT}`;
    ctx.fillText(`共训练 ${r.minutes} 分钟`, 88, 404);
    // 三格数据
    const cols = [
      ['当前连续', `${r.streak} 天`],
      ['最长连续', `${r.longest} 天`],
      ['累计打卡', `${r.totalDays} 天`],
    ];
    cols.forEach((col, i) => {
      const x = 88 + i * 188;
      ctx.fillStyle = '#f6f6f8';
      roundRect(ctx, x - 8, 440, 172, 104, 18);
      ctx.fill();
      ctx.fillStyle = '#8a8a95';
      ctx.font = `400 22px ${FONT}`;
      ctx.fillText(col[0], x + 10, 480);
      ctx.fillStyle = '#1c1c22';
      ctx.font = `800 34px ${FONT}`;
      ctx.fillText(col[1], x + 10, 524);
    });
    // 类型分布
    let y = 600;
    if (r.types.length) {
      ctx.fillStyle = '#1c1c22';
      ctx.font = `700 24px ${FONT}`;
      ctx.fillText('训练类型分布', 88, y);
      y += 26;
      r.types.slice(0, 3).forEach((t) => {
        ctx.fillStyle = '#55555f';
        ctx.font = `400 22px ${FONT}`;
        ctx.fillText(t.label, 88, y + 24);
        ctx.fillStyle = '#f1f1f4';
        roundRect(ctx, 180, y + 8, 360, 16, 8);
        ctx.fill();
        ctx.fillStyle = '#ff2b4e';
        roundRect(ctx, 180, y + 8, Math.max(16, Math.round((360 * t.pct) / 100)), 16, 8);
        ctx.fill();
        ctx.fillStyle = '#1c1c22';
        ctx.font = `600 22px ${FONT}`;
        ctx.fillText(`${t.pct}%`, 556, y + 24);
        y += 46;
      });
    }
    if (r.percent != null && r.days > 0) {
      ctx.fillStyle = '#ff2b4e';
      ctx.font = `700 26px ${FONT}`;
      ctx.fillText(`本周超过 ${r.percent}% 的同榜伙伴`, 88, Math.max(y + 26, 790));
    }
    // 底部品牌
    ctx.fillStyle = '#8a8a95';
    ctx.font = `400 22px ${FONT}`;
    ctx.fillText('每日健身打卡 · 培歌行', 88, 852);
    ctx.fillStyle = '#ff2b4e';
    ctx.font = `600 22px ${FONT}`;
    ctx.fillText('123.249.108.2/fit', 88, 886);

    const a = document.createElement('a');
    a.download = `fit-weekly-${r.end}.png`;
    a.href = c.toDataURL('image/png');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast('战报图片已生成，可保存后分享', 'success');
  } catch {
    toast('图片生成失败，可改用「复制战报文案」', 'error');
  }
}
</script>

<template>
  <div class="page stats-page">
    <div class="container">
      <div class="page-head">
        <div>
          <RouterLink to="/me" class="back-link"><AppIcon name="back" :size="15" /> 我的</RouterLink>
          <h1 class="page-title">统计</h1>
          <p class="page-desc">打卡次数、训练时长、类型分布、近 13 周运动足迹与体重趋势；细分图表只统计正式打卡。</p>
        </div>
        <div class="head-actions">
          <button type="button" class="btn btn-outline btn-sm" :disabled="reportLoading" @click="openReport">
            {{ reportLoading ? '生成中…' : '本周战报' }}
          </button>
          <div class="seg">
            <button type="button" :class="{ on: range === 'week' }" @click="switchRange('week')">周</button>
            <button type="button" :class="{ on: range === 'month' }" @click="switchRange('month')">月</button>
          </div>
        </div>
      </div>

      <div v-if="!auth.user" class="empty-login card">
        <span class="mark">健</span>
        <h2>登录后查看你的训练统计</h2>
        <p>打卡次数、总时长、类型分布与体重趋势，都会跟随培歌行统一账号保存。</p>
        <button type="button" class="btn btn-primary btn-lg" @click="auth.openLogin()">立即登录</button>
      </div>

      <template v-else>
        <!-- KPI -->
        <div class="kpis">
          <div class="kpi card">
            <span class="kpi-label">{{ kpiRangeLabel }}正式打卡</span>
            <b class="kpi-value"><CountUp :value="kpiCount" /><small> 次</small></b>
            <span v-if="range === 'week' && countDelta" class="kpi-delta" :class="countDelta.dir">{{ countDelta.text }}</span>
            <span class="kpi-sub" :title="`含补卡 ${summary?.stats.makeupDays ?? 0} 天`">累计 {{ summary?.stats.totalCount ?? 0 }} 天</span>
          </div>
          <div class="kpi card">
            <span class="kpi-label">{{ kpiRangeLabel }}训练总时长</span>
            <b class="kpi-value"><CountUp :value="kpiMinutes" /><small> 分钟</small></b>
            <span v-if="range === 'week' && minutesDelta" class="kpi-delta" :class="minutesDelta.dir">{{ minutesDelta.text }}</span>
            <span class="kpi-sub" title="累计总时长（含补卡）">累计 {{ summary?.stats.totalMinutes ?? 0 }} 分钟</span>
          </div>
          <div class="kpi card">
            <span class="kpi-label">当前连续</span>
            <b class="kpi-value"><CountUp :value="summary?.stats.currentStreak ?? 0" /><small> 天</small></b>
            <span class="kpi-sub">最长连续 {{ summary?.stats.longestStreak ?? 0 }} 天</span>
          </div>
        </div>

        <div class="stats-grid">
          <!-- 每日训练时长 -->
          <section class="card chart-card">
            <div class="row between gap-10">
              <span class="card-title">每日训练时长（分钟）</span>
              <span class="tiny muted">{{ periodText }} · 合计 {{ trend?.totalMinutes ?? 0 }} 分钟</span>
            </div>
            <div v-if="trendLoading && !trend" class="skeleton" style="height: 150px" />
            <div v-else-if="!hasTrend" class="empty" style="padding: 26px 10px">
              <span class="empty-icon"><AppIcon name="chart" :size="22" /></span>
              <span class="empty-title">这个区间还没有正式打卡</span>
              <span>完成一次正式打卡后，这里会出现每日训练时长的柱状图。</span>
            </div>
            <template v-else>
              <div class="bars" :class="{ dense: range === 'month' }">
                <div v-for="(b, bi) in bars" :key="b.date" class="bar" :class="{ today: b.today }" :style="{ '--i': bi }" :title="`${b.date} · ${b.minutes} 分钟`">
                  <span class="bar-val">{{ range === 'week' ? b.minutes : '' }}</span>
                  <span class="bar-fill" :style="{ height: `${b.height}%` }" />
                  <span class="bar-day">{{ b.showLabel ? b.dayLabel : '' }}</span>
                </div>
              </div>
              <span class="tiny muted">柱子高度 = 当天正式打卡的训练时长；补卡不计入趋势与类型分布</span>
            </template>
          </section>

          <div class="side-col">
            <!-- 类型分布 -->
            <section class="card type-card">
              <div class="row between">
                <span class="card-title">训练类型分布</span>
                <span class="tiny muted">{{ kpiRangeLabel }} · 按各项运动时长汇总</span>
              </div>
              <div class="hbars">
                <div v-for="t in trend?.typeDist || []" :key="t.type" class="hbar">
                  <span class="hb-label">{{ t.label }}</span>
                  <div class="hb-track"><i :style="{ width: `${t.pct}%` }" :class="`t-${t.type}`" /></div>
                  <b class="hb-val">{{ t.pct }}%</b>
                </div>
              </div>
            </section>

            <!-- 体重记录 -->
            <section class="card body-card">
              <div class="row between gap-10">
                <span class="card-title">体重趋势</span>
                <span v-if="latestWeight" class="tiny muted">
                  最近 {{ latestWeight.weightKg }} kg<template v-if="weightChange != null"> · 较最早 {{ weightChange > 0 ? '+' : '' }}{{ weightChange }} kg</template>
                </span>
              </div>

              <div v-if="chartPoints" class="chart-wrap">
                <svg :viewBox="`0 0 ${chartPoints.W} ${chartPoints.H}`" class="weight-svg" role="img" aria-label="体重趋势折线图">
                  <polyline class="weight-line" :points="chartPoints.polyline" fill="none" stroke="var(--brand)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                  <circle
                    v-for="(p, pi) in chartPoints.pts"
                    :key="p.record.id"
                    class="weight-pt"
                    :style="{ '--i': pi }"
                    :cx="p.x"
                    :cy="p.y"
                    r="3"
                    fill="#fff"
                    stroke="var(--brand)"
                    stroke-width="2"
                  />
                </svg>
                <div class="row between">
                  <span class="tiny muted">{{ formatDateCN(chartPoints.pts[0].record.recordDate) }} · {{ chartPoints.pts[0].record.weightKg }} kg</span>
                  <span class="tiny muted">{{ formatDateCN(chartPoints.pts[chartPoints.pts.length - 1].record.recordDate) }} · {{ chartPoints.pts[chartPoints.pts.length - 1].record.weightKg }} kg</span>
                </div>
              </div>
              <div v-else class="body-empty tiny muted">
                还没有体重记录（或只有 1 条）。记录 2 条以上会显示折线趋势；同一天再次记录会覆盖当天数据。
              </div>

              <div class="body-form">
                <label class="mini-field">
                  <span>日期</span>
                  <input v-model="form.recordDate" class="field" type="date" :max="todayLocal()" />
                </label>
                <label class="mini-field">
                  <span>体重（kg）</span>
                  <input v-model="form.weightKg" class="field" type="number" step="0.1" min="20" max="400" placeholder="如 62.0" />
                </label>
                <label class="mini-field">
                  <span>体脂率（%，选填）</span>
                  <input v-model="form.bodyFatPct" class="field" type="number" step="0.1" min="1" max="75" placeholder="如 18.5" />
                </label>
                <button type="button" class="btn btn-primary btn-sm body-save" :disabled="savingBody" @click="saveBody">
                  {{ savingBody ? '保存中…' : '记录' }}
                </button>
              </div>
              <div v-if="bodyError" class="form-error">{{ bodyError }}</div>

              <div v-if="weightRecordsDesc.length" class="body-list">
                <div v-for="r in weightRecordsDesc" :key="r.id" class="body-row">
                  <span class="body-date">{{ formatDateCN(r.recordDate) }}</span>
                  <span class="body-nums">
                    <b v-if="r.weightKg != null">{{ r.weightKg }} kg</b>
                    <span v-if="r.bodyFatPct != null" class="muted">体脂 {{ r.bodyFatPct }}%</span>
                  </span>
                  <button type="button" class="icon-btn" title="删除这条记录" @click="deleteTarget = r">
                    <AppIcon name="trash" :size="14" />
                  </button>
                </div>
              </div>
            </section>
          </div>
        </div>

        <!-- 运动足迹：近 13 周每日训练热力图 -->
        <section class="card heat-card">
          <div class="row between gap-10 wrap">
            <span class="card-title">运动足迹（近 13 周）</span>
            <span class="tiny muted">{{ heatSummary ? `打卡 ${heatSummary.days} 天 · 共 ${heatSummary.minutes} 分钟` : '加载中…' }}</span>
          </div>
          <div v-if="heat" class="heat-grid" role="img" aria-label="近 13 周每日训练时长热力图">
            <template v-for="(c, ci) in heatCells" :key="c.key">
              <span v-if="c.blank" class="heat-cell blank" />
              <span v-else class="heat-cell" :class="`lv-${c.level}`" :style="{ '--i': ci }" :title="`${c.date} · ${c.minutes} 分钟`" />
            </template>
          </div>
          <div v-else class="skeleton" style="height: 110px" />
          <div class="heat-foot">
            <span class="tiny muted">每格 1 天，颜色越深当天练得越久（只统计正式打卡）</span>
            <span class="heat-legend tiny muted">
              少
              <i class="heat-cell lv-0" /><i class="heat-cell lv-1" /><i class="heat-cell lv-2" /><i class="heat-cell lv-3" /><i class="heat-cell lv-4" />
              多
            </span>
          </div>
        </section>

        <!-- 今日小贴士（轻量内容） -->
        <div class="stats-tip">
          <DailyTip />
        </div>
      </template>
    </div>

    <ConfirmDialog
      :open="Boolean(deleteTarget)"
      title="删除这条体重记录？"
      :text="deleteTarget ? `${formatDateCN(deleteTarget.recordDate)} · ${deleteTarget.weightKg ?? '—'} kg，删除后不可恢复。` : ''"
      confirm-text="删除"
      danger
      :busy="busy"
      @cancel="deleteTarget = null"
      @confirm="confirmDelete"
    />

    <!-- 本周战报 -->
    <Teleport to="body">
      <Transition name="overlay">
        <div v-if="reportOpen && report" class="overlay wr-overlay" @click.self="reportOpen = false">
          <section class="wr-sheet" role="dialog" aria-modal="true" aria-label="本周战报">
            <div class="wr-top">
              <div>
                <span class="wr-eyebrow">每日健身打卡 · 本周战报</span>
                <span class="wr-range">{{ formatDateCN(report.start) }} – {{ formatDateCN(report.end) }}</span>
              </div>
              <button type="button" class="icon-btn wr-close" aria-label="关闭" @click="reportOpen = false"><AppIcon name="close" :size="18" /></button>
            </div>
            <div class="wr-hero">
              <b>{{ report.days }}</b><span>天正式打卡</span>
              <i>共 {{ report.minutes }} 分钟</i>
            </div>
            <div class="wr-stats">
              <div><b>{{ report.streak }}</b><span>当前连续（天）</span></div>
              <div><b>{{ report.longest }}</b><span>最长连续（天）</span></div>
              <div><b>{{ report.totalDays }}</b><span>累计打卡（天）</span></div>
            </div>
            <div v-if="report.percent != null && report.days > 0" class="wr-percent">本周超过 <b>{{ report.percent }}%</b> 的同榜伙伴</div>
            <div v-if="report.types.length" class="wr-types">
              <div v-for="t in report.types.slice(0, 4)" :key="t.label" class="wr-type">
                <span>{{ t.label }}</span>
                <i><em :style="{ width: `${Math.max(4, t.pct)}%` }" /></i>
                <b>{{ t.pct }}%</b>
              </div>
            </div>
            <div v-else class="wr-empty-tip">本周还没有正式打卡，下周一起动起来吧～</div>
            <div class="wr-actions">
              <button type="button" class="btn btn-outline grow" @click="copyReport">复制战报文案</button>
              <button type="button" class="btn btn-primary grow" @click="saveReportImage">保存战报图片</button>
            </div>
          </section>
        </div>
      </Transition>
    </Teleport>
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

.back-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 12.5px;
  color: var(--ink-3);
  margin-bottom: 4px;
}

.back-link:hover {
  color: var(--brand);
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
  max-width: 600px;
}

.kpis {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 14px;
}

.kpi {
  padding: 11px 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.kpi-delta {
  font-size: 11px;
  font-weight: 600;
  line-height: 1.4;
}

.kpi-delta.up {
  color: #0f9d58;
}

.kpi-delta.down {
  color: var(--brand);
}

.kpi-delta.flat {
  color: var(--ink-3);
}

.kpi + .kpi {
  margin-top: 0;
}

.kpi-label {
  font-size: 12px;
  color: var(--ink-3);
}

.kpi-value {
  font-size: 24px;
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.25;
  color: var(--ink);
}

.kpi-value small {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink-3);
}

.kpi-sub {
  font-size: 11.5px;
  color: var(--ink-3);
  line-height: 1.45;
}

.stats-grid {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.side-col {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

.chart-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.bars {
  display: flex;
  align-items: stretch;
  gap: 8px;
  height: 170px;
  padding-top: 4px;
}

.bars.dense {
  gap: 3px;
}

.bar {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  gap: 5px;
}

.bar-val {
  font-size: 11px;
  color: var(--ink-3);
  height: 14px;
  line-height: 14px;
}

.bar-fill {
  width: 68%;
  max-width: 28px;
  min-height: 3px;
  border-radius: 7px 7px 4px 4px;
  background: var(--brand-soft-2);
  transition: height 0.3s ease;
}

.bar.today .bar-fill {
  background: var(--brand);
}

.bars.dense .bar-fill {
  width: 80%;
  max-width: none;
  border-radius: 3px 3px 2px 2px;
}

.bar-day {
  font-size: 11px;
  color: var(--ink-3);
  height: 15px;
  line-height: 15px;
  white-space: nowrap;
}

.type-card,
.body-card {
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.hbars {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.hbar {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12.5px;
}

.hb-label {
  width: 36px;
  color: var(--ink-2);
  flex: none;
}

.hb-track {
  flex: 1;
  height: 12px;
  border-radius: 999px;
  background: var(--bg-3);
  overflow: hidden;
}

.hb-track i {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--brand);
  transition: width 0.3s ease;
}

.hb-track i.t-strength { background: var(--brand); }
.hb-track i.t-cardio { background: #ff7a45; }
.hb-track i.t-stretch { background: #ffb02e; }
.hb-track i.t-other { background: #c8c8d2; }

.hb-val {
  width: 38px;
  text-align: right;
  font-weight: 600;
  color: var(--ink-2);
  flex: none;
}

.chart-wrap {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.weight-svg {
  width: 100%;
  height: 96px;
  background: var(--bg-2);
  border-radius: 12px;
  border: 1px solid var(--line);
}

.body-empty {
  padding: 12px;
  border-radius: 12px;
  background: var(--bg-2);
  line-height: 1.6;
}

.body-form {
  display: grid;
  grid-template-columns: 1.2fr 1fr 1fr auto;
  gap: 8px;
  align-items: end;
}

.mini-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  font-size: 11.5px;
  color: var(--ink-3);
}

.mini-field .field {
  height: 36px;
  background: #fff;
  padding: 0 9px;
  font-size: 13px;
  border-radius: 9px;
}

.body-save {
  height: 36px;
}

.body-list {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--line);
  padding-top: 4px;
}

.body-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 0;
  border-bottom: 1px dashed var(--line);
  font-size: 13px;
}

.body-row:last-child {
  border-bottom: 0;
}

.body-date {
  color: var(--ink-2);
  width: 74px;
  flex: none;
}

.body-nums {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
}

.body-nums b {
  font-weight: 700;
}

/* ---------- 运动足迹热力图 ---------- */
.heat-card {
  margin-top: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.heat-grid {
  display: grid;
  grid-template-rows: repeat(7, 14px);
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 3px;
}

.heat-cell {
  display: block;
  width: 100%;
  height: 14px;
  border-radius: 4px;
  background: #f1f1f4;
}

.heat-cell.blank {
  background: transparent;
}

.heat-cell.lv-0 {
  background: #f1f1f4;
}

.heat-cell.lv-1 {
  background: #ffd9d3;
}

.heat-cell.lv-2 {
  background: #ffb3a6;
}

.heat-cell.lv-3 {
  background: #ff7a68;
}

.heat-cell.lv-4 {
  background: #ff2b4e;
}

.heat-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.heat-legend {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.heat-legend .heat-cell {
  width: 12px;
  height: 12px;
  border-radius: 3px;
  flex: none;
}

.stats-tip {
  margin-top: 14px;
}

@media (min-width: 900px) {
  .kpis {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }

  .kpi {
    padding: 13px 14px;
  }

  .kpi-value {
    font-size: 24px;
  }

  .stats-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
    align-items: start;
    gap: 16px;
  }
}

@media (max-width: 640px) {
  .page-title {
    font-size: 21px;
  }

  .kpi {
    padding: 10px 8px;
    gap: 1px;
  }

  .kpi-label {
    font-size: 11px;
    line-height: 1.3;
  }

  .kpi-value {
    font-size: 19px;
  }

  .kpi-value small {
    font-size: 11px;
  }

  .kpi-sub {
    font-size: 10.5px;
    line-height: 1.4;
  }

  .kpi-delta {
    font-size: 10.5px;
  }

  .body-form {
    grid-template-columns: 1fr 1fr;
  }

  .body-save {
    grid-column: 1 / -1;
  }
}
.head-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

/* ---------- 本周战报弹层 ---------- */
.wr-overlay {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.wr-sheet {
  width: min(94vw, 420px);
  max-height: 92vh;
  overflow-y: auto;
  background: #fff;
  border-radius: 24px;
  padding: 20px 20px 18px;
  box-shadow: 0 24px 60px rgba(20, 20, 30, 0.28);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.wr-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.wr-eyebrow {
  display: block;
  font-size: 15px;
  font-weight: 800;
  color: var(--ink);
}

.wr-range {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: var(--ink-3);
}

.wr-close {
  flex: none;
}

.wr-hero {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px 8px;
  padding: 14px;
  border-radius: 18px;
  background: linear-gradient(135deg, #fff1f3, #ffe6ea);
}

.wr-hero b {
  font-size: 52px;
  font-weight: 800;
  line-height: 1;
  color: var(--brand);
}

.wr-hero span {
  font-size: 15px;
  font-weight: 700;
  color: var(--ink);
}

.wr-hero i {
  flex-basis: 100%;
  font-style: normal;
  font-size: 13px;
  color: var(--ink-2);
}

.wr-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.wr-stats div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px;
  border-radius: 14px;
  background: var(--bg-2);
}

.wr-stats b {
  font-size: 19px;
  font-weight: 800;
  color: var(--ink);
}

.wr-stats span {
  font-size: 11px;
  color: var(--ink-3);
}

.wr-percent {
  font-size: 13px;
  color: var(--ink-2);
  text-align: center;
  padding: 6px 0 0;
}

.wr-percent b {
  color: var(--brand);
  font-size: 16px;
}

.wr-types {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.wr-type {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--ink-2);
}

.wr-type span {
  width: 40px;
  flex: none;
}

.wr-type i {
  flex: 1;
  height: 8px;
  border-radius: 4px;
  background: var(--bg-3);
  overflow: hidden;
}

.wr-type em {
  display: block;
  height: 100%;
  border-radius: 4px;
  background: var(--brand);
}

.wr-type b {
  width: 38px;
  flex: none;
  text-align: right;
  color: var(--ink);
}

.wr-empty-tip {
  font-size: 12.5px;
  color: var(--ink-3);
  text-align: center;
  padding: 6px 0;
}

.wr-actions {
  display: flex;
  gap: 10px;
  margin-top: 4px;
}

/* ---------- v4.3 动效：柱状图生长 / 折线描边 / 热力图淡入 / 战报弹入 ---------- */
.bar-fill {
  transform-origin: bottom center;
  animation: bar-grow 0.52s cubic-bezier(0.22, 0.85, 0.3, 1) both;
  animation-delay: calc(var(--i, 0) * 26ms);
}

@keyframes bar-grow {
  from {
    transform: scaleY(0);
    opacity: 0.4;
  }
  to {
    transform: scaleY(1);
    opacity: 1;
  }
}

.bar-val {
  animation: bar-val-in 0.3s ease both;
  animation-delay: calc(0.25s + var(--i, 0) * 26ms);
}

@keyframes bar-val-in {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}

.weight-line {
  stroke-dasharray: 900;
  stroke-dashoffset: 900;
  animation: line-draw 0.9s ease-out 0.1s forwards;
}

@keyframes line-draw {
  to { stroke-dashoffset: 0; }
}

.weight-pt {
  transform-box: fill-box;
  transform-origin: center;
  animation: pt-pop 0.32s cubic-bezier(0.2, 1.5, 0.4, 1) both;
  animation-delay: calc(0.35s + var(--i, 0) * 55ms);
}

@keyframes pt-pop {
  from { opacity: 0; transform: scale(0); }
  to { opacity: 1; transform: scale(1); }
}

.heat-cell:not(.blank) {
  animation: heat-in 0.32s ease both;
  animation-delay: calc(var(--i, 0) * 6ms);
  transition: transform 0.15s ease, filter 0.15s ease;
}

.heat-cell:not(.blank):hover {
  transform: scale(1.22);
  filter: brightness(1.06);
  position: relative;
  z-index: 1;
}

@keyframes heat-in {
  from {
    opacity: 0;
    transform: scale(0.5);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

/* 战报弹层：卡片弹入 */
.wr-sheet {
  animation: wr-in 0.3s cubic-bezier(0.2, 1.2, 0.4, 1) both;
}

@keyframes wr-in {
  from {
    opacity: 0;
    transform: translateY(16px) scale(0.94);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .heat-cell:not(.blank):hover {
    transform: none;
  }
}
</style>
