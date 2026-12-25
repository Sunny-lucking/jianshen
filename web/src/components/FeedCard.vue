<script setup lang="ts">
import { computed } from 'vue';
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

/** 快捷回应的展示文案（与后端 REACTIONS 的 code 对应） */
const RX_EMOJI: Record<string, string> = { awesome: '👏', keep: '💪', me_too: '🙋', stretch: '🧘' };
const RX_LABEL: Record<string, string> = { awesome: '太棒了', keep: '继续保持', me_too: '今天我也练了', stretch: '记得拉伸' };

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
</script>

<template>
  <article class="feed-card fade-up">
    <header class="fc-head">
      <RouterLink :to="item.isMine ? '/me' : '/leaderboard'" class="row gap-10 who">
        <UserAvatar :name="item.user.name" :color="item.user.avatarColor" :src="item.user.avatar" :size="38" />
        <span class="col">
          <span class="name-line">
            <b class="name">{{ item.user.name }}</b>
            <span v-if="item.isMine" class="tag tag-brand">我</span>
            <span class="time">· {{ relativeTime(item.createdAt) }}</span>
          </span>
          <span class="sub">{{ subLine }}</span>
        </span>
      </RouterLink>
      <button v-if="!item.isMine" type="button" class="icon-btn" title="举报这条动态" @click="emit('report', item)">
        <AppIcon name="more" :size="18" />
      </button>
    </header>

    <div class="meta-line">
      <span class="tag tag-brand">{{ item.typeLabel }}</span>
      <span class="meta-text">
        {{ item.durationMin }} 分钟<template v-if="item.calories != null"> · 约 {{ item.calories }} 千卡（估算）</template>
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
        :class="{ on: r.mine }"
        :disabled="busy"
        :title="RX_LABEL[r.code] || r.code"
        :aria-pressed="r.mine"
        @click="emit('react', item, r.code)"
      >
        <span class="rx-emoji" aria-hidden="true">{{ RX_EMOJI[r.code] }}</span>
        <span class="rx-label">{{ RX_LABEL[r.code] || r.code }}</span>
        <span v-if="r.count > 0" class="rx-count">{{ r.count }}</span>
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
        :class="{ on: item.likedByMe }"
        :disabled="busy"
        :title="item.likedByMe ? '取消赞' : '点赞'"
        @click="emit('like', item)"
      >
        <AppIcon name="heart" :size="15" />
        <span>{{ item.likedByMe ? '已赞' : '赞' }} {{ item.likeCount }}</span>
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
</style>
