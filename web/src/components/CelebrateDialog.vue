<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, watch } from 'vue';
import type { UnlockedBadge } from '@/types';
import AppIcon from './AppIcon.vue';
import { toast } from '@/stores/toast';
import { formatDateCN, todayLocal } from '@/lib/format';

/**
 * 打卡成功庆祝弹窗：
 * - 连续里程碑（7 / 14 / 30 / 50 / 100 / 200 / 365 天）→ 大数字 + 庆祝文案 + 分享
 * - 新解锁成就徽章 → 徽章列表展示
 * - 普通打卡不弹（由首页已打卡卡片做轻量动效即可）
 */
const props = defineProps<{
  open: boolean;
  milestone: number | null;
  streak: number;
  unlocked: UnlockedBadge[];
  checkin?: { typeLabel: string; durationMin: number } | null;
}>();
const emit = defineEmits<{ (e: 'close'): void }>();

const MILESTONE_COPY: Record<number, string> = {
  7: '整整一周没有断，习惯正在养成！',
  14: '连续两周，节奏稳了，继续保持～',
  30: '一个月不间断，这份自律很了不起！',
  50: '五十天坚持，已经超过绝大多数人。',
  100: '连续一百天，你已经是自律达人了！',
  200: '两百天不间断，这份坚持值得被看见。',
  365: '一整年，一天都没落下——太强了！',
};

const isMilestone = computed(() => Boolean(props.milestone && props.milestone > 0));
const headline = computed(() => (isMilestone.value ? `连续 ${props.milestone} 天！` : '打卡成功！'));
const subline = computed(() => {
  if (isMilestone.value && props.milestone) return MILESTONE_COPY[props.milestone] || `连续打卡 ${props.milestone} 天，坚持真棒！`;
  if (props.unlocked.length) return '新成就已点亮，继续加油！';
  return '今天的训练已记录，继续保持。';
});
const checkinLine = computed(() => {
  const c = props.checkin;
  if (!c) return '';
  return `${formatDateCN(todayLocal())} · ${c.typeLabel} ${c.durationMin} 分钟`;
});

const shareText = computed(() => {
  const lines = ['【每日健身打卡】'];
  if (isMilestone.value) lines.push(`我已连续打卡 ${props.streak} 天，达成连续 ${props.milestone} 天里程碑！`);
  else lines.push(`今天完成打卡，已连续 ${props.streak} 天！`);
  if (checkinLine.value) lines.push(checkinLine.value);
  if (props.unlocked.length) {
    const names = props.unlocked.slice(0, 4).map((b) => b.title).join('、');
    lines.push(`新解锁成就：${names}${props.unlocked.length > 4 ? ` 等 ${props.unlocked.length} 枚` : ''}`);
  }
  lines.push('一起来每日健身打卡 → https://123.249.108.2/fit/');
  return lines.join('\n');
});

async function copyShare() {
  const text = shareText.value;
  try {
    await navigator.clipboard.writeText(text);
    toast('分享文案已复制，去粘贴分享吧', 'success');
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      toast(ok ? '分享文案已复制，去粘贴分享吧' : '复制失败，请长按选择复制', ok ? 'success' : 'error');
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

/** 用 Canvas 画一张 720×960 的里程碑分享图并下载 */
function saveShareImage() {
  try {
    const W = 720;
    const H = 960;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const FONT = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';
    ctx.fillStyle = '#ff2b4e';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.arc(640, 80, 180, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(40, 900, 160, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, 40, 48, 640, 864, 36);
    ctx.fill();

    ctx.fillStyle = '#8a8a95';
    ctx.font = `600 24px ${FONT}`;
    ctx.fillText('每日健身打卡 · 打卡分享', 88, 122);

    ctx.fillStyle = '#1c1c22';
    ctx.font = `800 50px ${FONT}`;
    ctx.fillText(isMilestone.value ? `连续 ${props.milestone} 天` : '今日打卡成功', 88, 210);
    if (isMilestone.value) {
      ctx.fillStyle = '#ff2b4e';
      ctx.font = `700 26px ${FONT}`;
      ctx.fillText(subline.value, 88, 254);
    }

    // 大数字：当前连续天数
    ctx.fillStyle = '#ff2b4e';
    ctx.font = `800 170px ${FONT}`;
    const num = String(props.streak);
    ctx.fillText(num, 82, 452);
    const nw = ctx.measureText(num).width;
    ctx.fillStyle = '#1c1c22';
    ctx.font = `700 40px ${FONT}`;
    ctx.fillText('天', 82 + nw + 14, 446);
    ctx.fillStyle = '#55555f';
    ctx.font = `400 30px ${FONT}`;
    ctx.fillText('连续打卡', 82 + nw + 74, 444);

    // 今日打卡行
    if (checkinLine.value) {
      ctx.fillStyle = '#f6f6f8';
      roundRect(ctx, 80, 510, 560, 84, 20);
      ctx.fill();
      ctx.fillStyle = '#1c1c22';
      ctx.font = `600 28px ${FONT}`;
      ctx.fillText(checkinLine.value, 108, 562);
    }

    // 新解锁徽章
    let y = 650;
    if (props.unlocked.length) {
      ctx.fillStyle = '#8a8a95';
      ctx.font = `600 24px ${FONT}`;
      ctx.fillText('新解锁成就', 88, y);
      y += 44;
      props.unlocked.slice(0, 3).forEach((b) => {
        ctx.fillStyle = '#ff2b4e';
        ctx.beginPath();
        ctx.arc(100, y - 8, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1c1c22';
        ctx.font = `600 28px ${FONT}`;
        ctx.fillText(b.title, 122, y);
        y += 46;
      });
    }

    ctx.fillStyle = '#8a8a95';
    ctx.font = `400 22px ${FONT}`;
    ctx.fillText('每日健身打卡 · 培歌行', 88, 852);
    ctx.fillStyle = '#ff2b4e';
    ctx.font = `600 22px ${FONT}`;
    ctx.fillText('123.249.108.2/fit', 88, 886);

    const a = document.createElement('a');
    a.download = `fit-streak-${props.streak}.png`;
    a.href = c.toDataURL('image/png');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast('分享图片已生成，可保存后分享', 'success');
  } catch {
    toast('图片生成失败，可改用「复制分享文案」', 'error');
  }
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open) emit('close');
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));

// 打开时给页面一个稳定的关闭方式（点击遮罩由模板处理）
watch(
  () => props.open,
  () => {
    /* 保留 watch 便于后续埋点/聚焦 */
  },
);
</script>

<template>
  <Teleport to="body">
    <Transition name="overlay">
      <div v-if="open" class="overlay celebrate-overlay" @click.self="emit('close')">
        <section class="celebrate-card" role="dialog" aria-modal="true" aria-label="打卡成功">
          <button type="button" class="icon-btn cel-close" aria-label="关闭" @click="emit('close')">
            <AppIcon name="close" :size="18" />
          </button>
          <div class="cel-burst" aria-hidden="true">
            <i v-for="n in 10" :key="n" :class="`ray r${n}`" />
          </div>
          <div class="cel-confetti" aria-hidden="true">
            <i v-for="n in 14" :key="n" :class="`cf c${n}`" />
          </div>

          <span class="cel-eyebrow">{{ isMilestone ? '连续打卡里程碑' : '打卡成功' }}</span>
          <h3 class="cel-title">{{ headline }}</h3>
          <div class="cel-num-row">
            <b class="cel-num">{{ streak }}</b>
            <span class="cel-unit">天<br />连续打卡</span>
          </div>
          <p class="cel-sub">{{ subline }}</p>
          <p v-if="checkinLine && !isMilestone" class="cel-checkin">{{ checkinLine }}</p>

          <div v-if="unlocked.length" class="cel-badges">
            <span class="cel-badges-label">新解锁成就 · {{ unlocked.length }} 枚</span>
            <div class="cel-badge-list">
              <div v-for="(b, i) in unlocked.slice(0, 4)" :key="b.code" class="cel-badge" :style="{ '--i': i }">
                <span class="cel-badge-ic"><AppIcon name="trophy" :size="15" /></span>
                <span class="cel-badge-copy">
                  <b>{{ b.title }}</b>
                  <span>{{ b.desc }}</span>
                </span>
              </div>
            </div>
            <span v-if="unlocked.length > 4" class="cel-badges-more">还有 {{ unlocked.length - 4 }} 枚新成就已一起点亮，去「我的 → 成就墙」查看</span>
          </div>

          <div class="cel-actions">
            <button type="button" class="btn btn-outline grow cel-shine" @click="copyShare">复制分享文案</button>
            <button type="button" class="btn btn-outline grow cel-shine" @click="saveShareImage">保存分享图</button>
          </div>
          <button type="button" class="btn btn-primary btn-block" @click="emit('close')">继续加油</button>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.celebrate-card {
  position: relative;
  width: min(360px, calc(100vw - 32px));
  max-height: calc(100vh - 48px);
  overflow-y: auto;
  background: #fff;
  border-radius: 24px;
  padding: 26px 22px 20px;
  box-shadow: 0 24px 60px rgba(20, 12, 16, 0.28);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
  animation: cel-pop 0.32s cubic-bezier(0.2, 1.2, 0.4, 1) both;
}

@keyframes cel-pop {
  from {
    opacity: 0;
    transform: translateY(14px) scale(0.92);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.cel-close {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 2;
}

.cel-burst {
  position: relative;
  width: 100%;
  height: 0;
  pointer-events: none;
}

.cel-burst .ray {
  position: absolute;
  left: 50%;
  top: 8px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--brand);
  opacity: 0;
  animation: cel-ray 0.9s ease-out 0.1s both;
}

.cel-burst .ray:nth-child(3n) {
  background: #ffb02e;
}
.cel-burst .ray:nth-child(3n + 1) {
  background: #ff6b81;
}
.cel-burst .r1 { transform: translate(-92px, -36px); }
.cel-burst .r2 { transform: translate(84px, -40px); background: #ffb02e; }
.cel-burst .r3 { transform: translate(-70px, 4px); }
.cel-burst .r4 { transform: translate(74px, 6px); }
.cel-burst .r5 { transform: translate(-108px, 22px); background: #ffb02e; }
.cel-burst .r6 { transform: translate(104px, 26px); }
.cel-burst .r7 { transform: translate(-44px, -52px); background: #ffb02e; }
.cel-burst .r8 { transform: translate(40px, -54px); }
.cel-burst .r9 { transform: translate(-128px, -12px); }
.cel-burst .r10 { transform: translate(126px, -8px); background: #ffb02e; }

@keyframes cel-ray {
  0% {
    opacity: 0;
    scale: 0.2;
  }
  40% {
    opacity: 1;
    scale: 1.1;
  }
  100% {
    opacity: 0;
    scale: 0.6;
  }
}

.cel-eyebrow {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: var(--brand);
  background: var(--brand-soft);
  padding: 4px 10px;
  border-radius: 999px;
}

.cel-title {
  margin: 2px 0 0;
  font-size: 21px;
  font-weight: 800;
  letter-spacing: -0.01em;
  color: var(--ink);
  line-height: 1.3;
}

.cel-num-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  line-height: 1;
}

.cel-num {
  font-size: 72px;
  font-weight: 800;
  letter-spacing: -0.04em;
  color: var(--brand);
  animation: cel-num 0.5s cubic-bezier(0.2, 1.4, 0.4, 1) 0.08s both;
}

@keyframes cel-num {
  from {
    opacity: 0;
    transform: scale(0.6);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

.cel-unit {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-2);
  line-height: 1.35;
  text-align: left;
}

.cel-sub {
  margin: 0;
  font-size: 13px;
  color: var(--ink-2);
  line-height: 1.6;
}

.cel-checkin {
  margin: 0;
  font-size: 12px;
  color: var(--ink-3);
}

.cel-badges {
  width: 100%;
  margin-top: 4px;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--bg-2);
  display: flex;
  flex-direction: column;
  gap: 8px;
  text-align: left;
}

.cel-badges-label {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--ink-3);
  letter-spacing: 0.03em;
}

.cel-badge-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cel-badges-more {
  font-size: 11px;
  color: var(--ink-3);
  line-height: 1.5;
}

.cel-badge {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.cel-badge-ic {
  width: 26px;
  height: 26px;
  border-radius: 9px;
  background: var(--brand-soft);
  color: var(--brand);
  display: grid;
  place-items: center;
  flex: none;
}

.cel-badge-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.cel-badge-copy b {
  font-size: 13px;
  font-weight: 700;
  color: var(--ink);
}

.cel-badge-copy span {
  font-size: 11.5px;
  color: var(--ink-3);
  line-height: 1.5;
}

.cel-actions {
  width: 100%;
  display: flex;
  gap: 8px;
  margin-top: 8px;
}

.cel-actions .btn {
  padding-left: 8px;
  padding-right: 8px;
  font-size: 12.5px;
}

/* ---------- v4.3：纸屑 + 徽章逐张弹入 + 分享按钮微光 ---------- */
.cel-confetti {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
  border-radius: 24px;
}

.cel-confetti .cf {
  position: absolute;
  top: -10px;
  left: var(--x, 50%);
  width: 7px;
  height: 11px;
  border-radius: 2px;
  background: var(--c, var(--brand));
  opacity: 0;
  animation: cf-fall 1.7s cubic-bezier(0.25, 0.4, 0.5, 1) var(--d, 0s) both;
}

.cel-confetti .c1 { --x: 8%; --c: #ff2b4e; --d: 0.05s; }
.cel-confetti .c2 { --x: 16%; --c: #ffb02e; --d: 0.3s; }
.cel-confetti .c3 { --x: 24%; --c: #ff7a8a; --d: 0.12s; }
.cel-confetti .c4 { --x: 32%; --c: #34d17c; --d: 0.42s; }
.cel-confetti .c5 { --x: 41%; --c: #ffb02e; --d: 0.2s; }
.cel-confetti .c6 { --x: 49%; --c: #ff2b4e; --d: 0.5s; }
.cel-confetti .c7 { --x: 57%; --c: #6aa8ff; --d: 0.08s; }
.cel-confetti .c8 { --x: 65%; --c: #ff7a8a; --d: 0.36s; }
.cel-confetti .c9 { --x: 73%; --c: #34d17c; --d: 0.18s; }
.cel-confetti .c10 { --x: 81%; --c: #ffb02e; --d: 0.48s; }
.cel-confetti .c11 { --x: 89%; --c: #ff2b4e; --d: 0.26s; }
.cel-confetti .c12 { --x: 94%; --c: #6aa8ff; --d: 0.58s; }
.cel-confetti .c13 { --x: 12%; --c: #6aa8ff; --d: 0.62s; }
.cel-confetti .c14 { --x: 68%; --c: #ff2b4e; --d: 0.7s; }

@keyframes cf-fall {
  0% {
    opacity: 0;
    transform: translate3d(0, -10px, 0) rotate(0deg) scale(0.6);
  }
  12% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: translate3d(var(--sway, 14px), 430px, 0) rotate(540deg) scale(1);
  }
}

.cel-confetti .cf:nth-child(even) {
  --sway: -18px;
  border-radius: 50%;
  width: 6px;
  height: 6px;
}

.cel-badge {
  animation: cel-badge-in 0.4s cubic-bezier(0.2, 1.35, 0.4, 1) both;
  animation-delay: calc(0.28s + var(--i, 0) * 75ms);
}

@keyframes cel-badge-in {
  from {
    opacity: 0;
    transform: translateY(10px) scale(0.82);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

/* 分享按钮：柔光扫过（呼吸式） */
.cel-shine {
  position: relative;
  overflow: hidden;
}

.cel-shine::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: -60%;
  width: 45%;
  background: linear-gradient(100deg, transparent, rgba(255, 43, 78, 0.16), transparent);
  transform: skewX(-18deg);
  animation: cel-sheen 2.8s ease-in-out 0.6s infinite;
  pointer-events: none;
}

@keyframes cel-sheen {
  0% { left: -60%; }
  55%, 100% { left: 130%; }
}
</style>
