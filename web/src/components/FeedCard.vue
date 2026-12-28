<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { useChatDialogStore } from '@peigexing/auth-kit/vue';
import type { FeedItem } from '@/types';
import AppIcon from './AppIcon.vue';
import PhotoGrid from './PhotoGrid.vue';
import UserAvatar from './UserAvatar.vue';
import { formatDateCN, relativeTime } from '@/lib/format';

const props = defineProps<{ item: FeedItem; busy?: boolean }>();
const emit = defineEmits<{
  (e: 'like', item: FeedItem): void;
  (e: 'react', item: FeedItem, code: string): void;
  (e: 'report', item: FeedItem): void;
  (e: 'follow', item: FeedItem): void;
}>();

const chat = useChatDialogStore();

/** 快捷回应的展示文案（与后端 REACTIONS 的 code 对应） */
const RX_EMOJI: Record<string, string> = { awesome: '👏', keep: '💪', me_too: '🙋', stretch: '🧘' };
const RX_LABEL: Record<string, string> = { awesome: '太棒了', keep: '继续保持', me_too: '今天我也练了', stretch: '记得拉伸' };

// v5.0 多项运动：优先用 exercises（至少 1 项）；老接口/旧数据回退为单个项目
const itemExercises = computed(() => {
  const ex = props.item.exercises;
  if (ex && ex.length) return ex;
  return [
    {
      type: props.item.type,
      typeCustom: props.item.type === 'other' ? props.item.typeLabel : '',
      typeLabel: props.item.typeLabel,
      durationMin: props.item.durationMin,
    },
  ];
});
const exTags = computed(() => Array.from(new Set(itemExercises.value.map((e) => e.typeLabel))));
const exBreakdown = computed(() => itemExercises.value.map((e) => `${e.typeLabel} ${e.durationMin}′`).join(' + '));

const shownItems = computed(() => props.item.items.slice(0, 4));
const restCount = computed(() => Math.max(0, props.item.items.length - shownItems.value.length));
const subLine = computed(() => {
  if (props.item.streakDays > 0) return `已连续 ${props.item.streakDays} 天`;
  return formatDateCN(props.item.checkinDate);
});
const footText = computed(() => {
  const parts: string[] = [];
  if (props.item.items.length) parts.push(`完成 ${props.item.items.length} 个动作`);
  if (props.item.photos.length) parts.push(`${props.item.photos.length} 张照片`);
  return parts.join(' · ');
});

/* ---------- 点赞 / 回应 动效状态 ---------- */
const likePop = ref(false);
let likeTimer: ReturnType<typeof setTimeout> | null = null;
function onLike() {
  if (props.busy) return;
  // 点赞时：爱心弹跳 + 6 颗小粒子；取消赞不触发
  if (!props.item.likedByMe) {
    likePop.value = true;
    if (likeTimer) clearTimeout(likeTimer);
    likeTimer = setTimeout(() => {
      likePop.value = false;
    }, 680);
  }
  emit('like', props.item);
}

const reactPop = ref<string | null>(null);
let reactTimer: ReturnType<typeof setTimeout> | null = null;
function onReact(code: string) {
  if (props.busy) return;
  reactPop.value = code;
  if (reactTimer) clearTimeout(reactTimer);
  reactTimer = setTimeout(() => {
    reactPop.value = null;
  }, 440);
  emit('react', props.item, code);
}

onBeforeUnmount(() => {
  if (likeTimer) clearTimeout(likeTimer);
  if (reactTimer) clearTimeout(reactTimer);
});
</script>

<template>
  <article class="feed-card fade-up">
    <header class="fc-head">
      <div class="row gap-10 who">
        <RouterLink v-if="item.isMine" to="/me" class="ava-link" title="我的主页" aria-label="我的主页">
          <UserAvatar :name="item.user.name" :color="item.user.avatarColor" :src="item.user.avatar" :size="38" />
        </RouterLink>
        <button
          v-else
          type="button"
          class="ava-btn"
          title="和 TA 聊聊"
          :aria-label="`和 ${item.user.name} 聊天`"
          @click="chat.openChat(item.user)"
        >
          <UserAvatar :name="item.user.name" :color="item.user.avatarColor" :src="item.user.avatar" :size="38" />
        </button>
        <span class="col">
          <span class="name-line">
            <b class="name">{{ item.user.name }}</b>
            <span v-if="item.isMine" class="tag tag-brand">我</span>
            <span class="time">· {{ relativeTime(item.createdAt) }}</span>
          </span>
          <span class="sub">{{ subLine }}</span>
        </span>
      </div>
      <button v-if="!item.isMine" type="button" class="icon-btn" title="举报这条动态" @click="emit('report', item)">
        <AppIcon name="more" :size="18" />
      </button>
    </header>

    <div class="meta-line">
      <span class="ex-tags">
        <span v-for="t in exTags" :key="t" class="tag tag-brand">{{ t }}</span>
      </span>
      <span class="meta-text">
        <template v-if="itemExercises.length > 1">{{ exBreakdown }} · 共 {{ item.durationMin }} 分钟</template>
        <template v-else>{{ item.durationMin }} 分钟</template>
        <template v-if="item.calories != null"> · 约 {{ item.calories }} 千卡（估算）</template>
      </span>
    </div>

    <p v-if="item.note" class="note">{{ item.note }}</p>

    <p v-if="item.location" class="loc-line">
      <AppIcon name="pin" :size="14" />
      <span>{{ item.location }}</span>
    </p>

    <PhotoGrid v-if="item.photos.length" :photos="item.photos" />

    <div v-if="shownItems.length" class="tags">
      <span v-for="(it, i) in shownItems" :key="i" class="fc-tag" :title="it.meta || it.title">{{ it.title }}</span>
      <span v-if="restCount > 0" class="fc-tag more">等 {{ restCount }} 个</span>
    </div>

    <div v-if="item.reactions && item.reactions.length" class="rx-row" role="group" aria-label="快捷回应">
      <button
        v-for="r in item.reactions"
        :key="r.code"
        type="button"
        class="rx"
        :class="{ on: r.mine, bounce: reactPop === r.code }"
        :disabled="busy"
        :title="RX_LABEL[r.code] || r.code"
        :aria-pressed="r.mine"
        @click="onReact(r.code)"
      >
        <span class="rx-emoji" aria-hidden="true">{{ RX_EMOJI[r.code] }}</span>
        <span class="rx-label">{{ RX_LABEL[r.code] || r.code }}</span>
        <span v-if="r.count > 0" class="rx-count"><Transition name="num" mode="out-in"><b :key="r.count">{{ r.count }}</b></Transition></span>
      </button>
    </div>

    <footer class="fc-foot">
      <div class="fc-foot-left">
        <span v-if="footText" class="tiny muted">{{ footText }}</span>
        <button v-if="!item.isMine" type="button" class="follow-btn" :disabled="busy" @click="emit('follow', item)">
          <AppIcon name="play" :size="11" />
          跟练同款
        </button>
      </div>
      <button
        type="button"
        class="like"
        :class="{ on: item.likedByMe, pop: likePop }"
        :disabled="busy"
        :title="item.likedByMe ? '取消赞' : '点赞'"
        @click="onLike"
      >
        <span class="like-ic">
          <AppIcon name="heart" :size="15" />
          <template v-if="likePop">
            <i v-for="n in 6" :key="n" class="like-particle" :class="`p${n}`" />
          </template>
        </span>
        <span class="like-text">
          {{ item.likedByMe ? '已赞' : '赞' }}
          <Transition name="num" mode="out-in"><b :key="item.likeCount" class="like-num">{{ item.likeCount }}</b></Transition>
        </span>
      </button>
    </footer>
  </article>
</template>

<style scoped>
.feed-card {
  background: #fff;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  box-shadow: var(--shadow-1);
  padding: 15px 16px 13px;
  display: flex;
  flex-direction: column;
  gap: 9px;
  transition: box-shadow 0.18s ease, border-color 0.18s ease;
}

.feed-card:hover {
  border-color: var(--line-2);
  box-shadow: var(--shadow-2);
}

.fc-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.who {
  min-width: 0;
  flex: 1;
}

.ava-link,
.ava-btn {
  flex: none;
  display: inline-flex;
  line-height: 0;
  border-radius: 50%;
}

.ava-btn {
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;
  transition: transform 0.15s ease;
}

.ava-btn:hover {
  transform: scale(1.06);
}

.ava-btn:active {
  transform: scale(0.94);
}

.col {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 1px;
}

.name-line {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  line-height: 1.35;
}

.name {
  font-size: 14px;
  font-weight: 700;
  color: var(--ink);
}

.time {
  font-size: 12px;
  color: var(--ink-3);
  white-space: nowrap;
}

.sub {
  font-size: 12px;
  color: var(--ink-3);
}

.meta-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.meta-text {
  font-size: 12.5px;
  color: var(--ink-2);
}

.ex-tags {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.note {
  font-size: 14.5px;
  line-height: 1.68;
  color: var(--ink);
  word-break: break-word;
  white-space: pre-wrap;
}

.rx-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.rx {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 28px;
  padding: 0 9px;
  border-radius: 999px;
  background: var(--bg-2);
  border: 1px solid var(--line);
  font-size: 12px;
  color: var(--ink-2);
  white-space: nowrap;
  transition: all 0.15s ease;
}

.rx:hover:not(:disabled) {
  border-color: var(--brand-soft-2);
  color: var(--ink);
}

.rx.on {
  background: var(--brand-soft);
  border-color: var(--brand-soft-2);
  color: var(--brand);
  font-weight: 600;
}

.rx:disabled {
  opacity: 0.6;
}

.rx-emoji {
  font-size: 13px;
  line-height: 1;
}

.rx-count {
  font-weight: 700;
}

.loc-line {
  display: flex;
  align-items: flex-start;
  gap: 4px;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--ink-2);
}

.loc-line :deep(svg) {
  flex: none;
  margin-top: 2px;
  color: var(--brand);
}

.loc-line span {
  min-width: 0;
  overflow-wrap: anywhere;
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.fc-tag {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  background: var(--bg-3);
  color: var(--ink-2);
  font-size: 12px;
  white-space: nowrap;
}

.fc-tag.more {
  color: var(--ink-3);
}

.fc-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 2px;
}

.fc-foot-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
}

.follow-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 30px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid #ffd0c6;
  background: var(--brand-soft);
  color: var(--brand-dark);
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.follow-btn :deep(svg) {
  color: var(--brand);
}

.follow-btn:hover:not(:disabled) {
  background: var(--brand);
  border-color: var(--brand);
  color: #fff;
}

.follow-btn:hover:not(:disabled) :deep(svg) {
  color: #fff;
}

.follow-btn:disabled {
  opacity: 0.55;
}

.like {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--line-2);
  background: #fff;
  color: var(--ink-2);
  font-size: 12.5px;
  font-weight: 600;
  transition: all 0.15s ease;
}

.like:hover {
  border-color: var(--brand);
  color: var(--brand);
}

.like.on {
  background: var(--brand-soft);
  border-color: var(--brand-soft-2);
  color: var(--brand);
}

.like.on :deep(svg) {
  fill: var(--brand);
}

.like:disabled {
  opacity: 0.6;
}

/* ---------- v4.3 动效：列表错峰淡入 / 点赞粒子 / 回应弹跳 / 计数翻滚 ---------- */
.feed-card.fade-up {
  animation-delay: calc(var(--i, 0) * 35ms);
}

.like-ic {
  position: relative;
  display: inline-grid;
  place-items: center;
}

.like-text {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.like-num {
  display: inline-block;
  font-weight: 700;
}

.like.pop :deep(svg) {
  animation: heart-pop 0.46s cubic-bezier(0.2, 1.7, 0.4, 1) both;
}

@keyframes heart-pop {
  0% { transform: scale(1); }
  35% { transform: scale(1.45) rotate(-8deg); }
  60% { transform: scale(0.92) rotate(4deg); }
  100% { transform: scale(1) rotate(0); }
}

.like-particle {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--brand);
  opacity: 0;
  pointer-events: none;
  animation: particle-fly 0.62s cubic-bezier(0.2, 0.7, 0.3, 1) forwards;
}

.like-particle.p1 { --dx: -15px; --dy: -14px; background: #ff7a8a; }
.like-particle.p2 { --dx: 1px; --dy: -19px; background: #ffb02e; }
.like-particle.p3 { --dx: 14px; --dy: -14px; background: #ff2b4e; }
.like-particle.p4 { --dx: -12px; --dy: 3px; background: #ffb02e; }
.like-particle.p5 { --dx: 13px; --dy: 3px; background: #ff7a8a; }
.like-particle.p6 { --dx: 0; --dy: 9px; background: #ff2b4e; }

@keyframes particle-fly {
  0% { opacity: 0; transform: translate(-50%, -50%) scale(0.3); }
  25% { opacity: 1; }
  100% { opacity: 0; transform: translate(calc(-50% + var(--dx)), calc(-50% + var(--dy))) scale(0.95); }
}

.rx:active,
.follow-btn:active {
  transform: scale(0.94);
}

.rx.bounce {
  animation: rx-bounce 0.4s cubic-bezier(0.2, 1.6, 0.4, 1);
}

.rx.bounce .rx-emoji {
  display: inline-block;
  animation: emoji-pop 0.42s cubic-bezier(0.2, 1.7, 0.4, 1);
}

@keyframes rx-bounce {
  0% { transform: scale(1); }
  45% { transform: scale(1.1); }
  100% { transform: scale(1); }
}

@keyframes emoji-pop {
  0% { transform: scale(1) rotate(0); }
  40% { transform: scale(1.45) rotate(-10deg); }
  100% { transform: scale(1) rotate(0); }
}

.num-enter-active,
.num-leave-active {
  transition: opacity 0.14s ease, transform 0.16s cubic-bezier(0.2, 1.4, 0.4, 1);
}

.num-enter-from {
  opacity: 0;
  transform: translateY(7px) scale(0.7);
}

.num-leave-to {
  opacity: 0;
  transform: translateY(-7px) scale(0.7);
}
</style>
