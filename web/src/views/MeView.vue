<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@peigexing/auth-kit/vue';
import { api, ApiError } from '@/api/client';
import type { Achievement, Goal, MeResponse } from '@/types';
import AppIcon from '@/components/AppIcon.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import { toast } from '@/stores/toast';
import { requestNotifyPermission } from '@/lib/reminder';

const auth = useAuthStore();
const router = useRouter();

const me = ref<MeResponse | null>(null);
const badges = ref<Achievement[]>([]);
const loading = ref(false);
const busyKey = ref<string | null>(null);
const loggingOut = ref(false);

// 主站个人页（线上同域 /me；本地开发主站在 5173）
const mainMeUrl = import.meta.env.DEV ? 'http://localhost:5173/me' : '/me';

const GOALS: { code: Goal; label: string }[] = [
  { code: 'lose_fat', label: '减脂' },
  { code: 'muscle_gain', label: '增肌' },
  { code: 'keep_fit', label: '保持' },
  { code: 'endurance', label: '耐力' },
];
const GOAL_LABEL: Record<string, string> = { lose_fat: '减脂', muscle_gain: '增肌', keep_fit: '保持', endurance: '耐力' };

const unlockedCount = computed(() => badges.value.filter((b) => b.unlocked).length);
/** 体重目标进度：当前体重 → 目标体重还差多少（需同时填写体重与目标体重） */
const weightGoalText = computed(() => {
  const p = me.value?.profile;
  if (!p || p.weightKg == null || p.targetWeightKg == null) return '';
  const diff = Number(p.weightKg) - Number(p.targetWeightKg);
  const cur = Number(p.weightKg).toFixed(1);
  const target = Number(p.targetWeightKg).toFixed(1);
  if (Math.abs(diff) < 0.05) return `当前 ${cur} kg，已达到目标体重 ${target} kg，继续保持！`;
  const abs = Math.abs(diff).toFixed(1);
  return diff > 0
    ? `当前 ${cur} kg → 目标 ${target} kg：还差 ${abs} kg 减到目标`
    : `当前 ${cur} kg → 目标 ${target} kg：还差 ${abs} kg 增到目标`;
});

async function load() {
  if (!auth.user) {
    me.value = null;
    badges.value = [];
    return;
  }
  loading.value = true;
  try {
    const [m, b] = await Promise.all([api.me(), api.achievements()]);
    me.value = m;
    badges.value = b.badges;
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 401)) toast('加载失败，请稍后重试', 'error');
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  if (auth.user) void load();
});

watch(
  () => auth.user?.id,
  (id, old) => {
    if (id) void load();
    else if (old) {
      me.value = null;
      badges.value = [];
      editOpen.value = false;
      feedbackOpen.value = false;
    }
  },
);

/* ------------------------------ 设置 ------------------------------ */
/** 在培歌行壳 App 里时，把提醒设置同步给壳（壳用本地通知做后台/关闭后的提醒） */
function syncShellReminder(s: { remindEnabled: boolean; remindTime: string }) {
  try {
    const bridge = (window as unknown as { PeigexingShell?: { setReminder?: (enabled: boolean, time: string, checkedToday: boolean, streak: number) => void } }).PeigexingShell;
    if (bridge && typeof bridge.setReminder === 'function') {
      bridge.setReminder(Boolean(s.remindEnabled), s.remindTime || '20:00', Boolean(me.value?.stats?.checkedInToday), Number(me.value?.stats?.currentStreak || 0));
    }
  } catch {
    /* 非壳环境：忽略 */
  }
}

async function toggleSetting(key: 'remindEnabled' | 'leaderboardVisible' | 'feedVisible') {
  if (!me.value?.settings || busyKey.value) return;
  const prev = me.value.settings[key];
  busyKey.value = key;
  // 开启提醒时先申请浏览器通知权限（必须在用户点击的调用链里尽早触发）；用户不允许也不影响保存，改为页面内提醒
  let notifyPerm: Awaited<ReturnType<typeof requestNotifyPermission>> | null = null;
  if (key === 'remindEnabled' && !prev) notifyPerm = await requestNotifyPermission();
  me.value.settings = { ...me.value.settings, [key]: !prev };
  try {
    const res = await api.updateSettings({ [key]: !prev });
    me.value.settings = res.settings;
    if (key === 'leaderboardVisible') toast(res.settings.leaderboardVisible ? '已开启公开上榜' : '已关闭公开上榜，不再进入任何榜单', 'success');
    if (key === 'feedVisible') toast(res.settings.feedVisible ? '已公开我的打卡到首页' : '已关闭：历史与未来的打卡都不再出现在「大家的打卡」', 'success');
    if (key === 'remindEnabled') {
      if (!res.settings.remindEnabled) toast('已关闭每日提醒', 'success');
      else if (notifyPerm === 'granted') toast(`已开启每日提醒（${res.settings.remindTime}）：到点会弹系统通知（需页面保持打开或后台运行）`, 'success');
      else toast(`已开启每日提醒（${res.settings.remindTime}）：未授权浏览器通知，将在你打开页面时到点提醒`, 'info');
      syncShellReminder(res.settings);
    }
  } catch (err) {
    if (me.value?.settings) me.value.settings = { ...me.value.settings, [key]: prev };
    toast(err instanceof ApiError ? err.message : '保存失败，请稍后重试', 'error');
  } finally {
    busyKey.value = null;
  }
}

async function onRemindTimeChange(e: Event) {
  const value = (e.target as HTMLInputElement).value;
  if (!me.value?.settings || !/^\d{2}:\d{2}$/.test(value)) return;
  if (value === me.value.settings.remindTime) return;
  const prev = me.value.settings.remindTime;
  busyKey.value = 'remindTime';
  me.value.settings = { ...me.value.settings, remindTime: value };
  try {
    const res = await api.updateSettings({ remindTime: value });
    me.value.settings = res.settings;
    toast(`提醒时间已改为 ${res.settings.remindTime}`, 'success');
    syncShellReminder(res.settings);
  } catch (err) {
    if (me.value?.settings) me.value.settings = { ...me.value.settings, remindTime: prev };
    toast(err instanceof ApiError ? err.message : '保存失败，请稍后重试', 'error');
  } finally {
    busyKey.value = null;
  }
}

/* ------------------------------ 意见反馈 ------------------------------ */
const feedbackOpen = ref(false);
const fbContent = ref('');
const fbContact = ref('');
const fbError = ref('');
const sendingFeedback = ref(false);

function openFeedback() {
  fbContent.value = '';
  fbContact.value = '';
  fbError.value = '';
  feedbackOpen.value = true;
}

async function submitFeedback() {
  if (sendingFeedback.value) return;
  const content = fbContent.value.trim();
  if (!content) {
    fbError.value = '请填写反馈内容';
    return;
  }
  fbError.value = '';
  sendingFeedback.value = true;
  try {
    await api.sendFeedback({ content, contact: fbContact.value.trim(), page: router.currentRoute.value.fullPath });
    feedbackOpen.value = false;
    toast('感谢反馈，我们已经收到啦！', 'success');
  } catch (err) {
    fbError.value = err instanceof ApiError ? err.message : '提交失败，请稍后重试';
  } finally {
    sendingFeedback.value = false;
  }
}

/* ------------------------------ 编辑健身资料 ------------------------------ */
const editOpen = ref(false);
const editError = ref('');
const savingProfile = ref(false);
const editForm = reactive({ heightCm: '', weightKg: '', targetWeightKg: '', goal: 'keep_fit' as Goal });

function openEdit() {
  const p = me.value?.profile;
  if (!p) return;
  editForm.heightCm = p.heightCm != null ? String(p.heightCm) : '';
  editForm.weightKg = p.weightKg != null ? String(p.weightKg) : '';
  editForm.targetWeightKg = p.targetWeightKg != null ? String(p.targetWeightKg) : '';
  editForm.goal = p.goal || 'keep_fit';
  editError.value = '';
  editOpen.value = true;
}

async function saveProfile() {
  if (savingProfile.value) return;
  editError.value = '';
  savingProfile.value = true;
  try {
    const res = await api.updateProfile({
      heightCm: editForm.heightCm === '' ? null : Number(editForm.heightCm),
      weightKg: editForm.weightKg === '' ? null : Number(editForm.weightKg),
      targetWeightKg: editForm.targetWeightKg === '' ? null : Number(editForm.targetWeightKg),
      goal: editForm.goal,
    });
    if (me.value) me.value.profile = res.profile;
    editOpen.value = false;
    toast('健身资料已保存', 'success');
  } catch (err) {
    editError.value = err instanceof ApiError ? err.message : '保存失败，请稍后重试';
  } finally {
    savingProfile.value = false;
  }
}

async function logout() {
  if (loggingOut.value) return;
  loggingOut.value = true;
  try {
    await auth.logout();
    toast('已退出登录', 'success');
    void router.push('/');
  } finally {
    loggingOut.value = false;
  }
}
</script>

<template>
  <div class="page me-page">
    <div class="container">
      <div class="page-head">
        <h1 class="page-title">我的</h1>
        <p class="page-desc">账号资料来自培歌行统一账号（只读）；健身资料、提醒、公开开关、成就与协议都在这里。</p>
      </div>

      <!-- 游客 -->
      <div v-if="!auth.user" class="empty-login card">
        <span class="mark">健</span>
        <h2>登录后进入「我的」</h2>
        <p>健身资料、提醒时间、公开上榜 / 公开打卡开关、成就墙与补卡券都跟随培歌行统一账号保存。</p>
        <button type="button" class="btn btn-primary btn-lg" @click="auth.openLogin()">立即登录</button>
      </div>

      <div v-else-if="loading && !me" class="skeleton" style="height: 420px" />

      <div v-else-if="me" class="me-grid">
        <!-- 上：账号资料 + 健身资料 -->
        <div class="me-col me-top">
          <!-- 账号资料（SSO 只读） -->
          <section class="card profile-card">
            <UserAvatar
              :name="me.user?.name || '健'"
              :color="me.user?.avatarColor"
              :src="me.user?.avatar"
              :size="54"
            />
            <div class="grow">
              <b class="profile-name">{{ me.user?.name || '健身用户' }}</b>
              <span class="tiny muted">已通过培歌行统一账号登录</span>
            </div>
            <a :href="mainMeUrl" target="_blank" rel="noopener" class="link-btn">去主站改资料</a>
          </section>

          <!-- 健身资料 -->
          <section class="card fit-card">
            <div class="row between gap-10">
              <span class="card-title">健身资料</span>
              <button type="button" class="link-btn" @click="openEdit"><AppIcon name="edit" :size="13" /> 编辑</button>
            </div>
            <div class="fit-grid">
              <div class="fit-item"><span>身高</span><b>{{ me.profile?.heightCm != null ? `${me.profile.heightCm} cm` : '未填写' }}</b></div>
              <div class="fit-item"><span>体重</span><b>{{ me.profile?.weightKg != null ? `${me.profile.weightKg} kg` : '未填写' }}</b></div>
              <div class="fit-item"><span>目标体重</span><b>{{ me.profile?.targetWeightKg != null ? `${me.profile.targetWeightKg} kg` : '未填写' }}</b></div>
              <div class="fit-item"><span>目标</span><b>{{ GOAL_LABEL[me.profile?.goal || 'keep_fit'] || '保持' }}</b></div>
            </div>
            <div v-if="weightGoalText" class="fit-goal-line">
              <AppIcon name="spark" :size="13" />
              <span>{{ weightGoalText }}</span>
            </div>
          </section>

        </div>

        <!-- 中：成就墙 / 数据小计 / 说明（桌面端在右栏） -->
        <aside class="me-col me-side">
          <!-- 成就墙 -->
          <section class="card badge-card">
            <div class="row between">
              <span class="card-title">成就墙</span>
              <span class="tiny muted">已解锁 {{ unlockedCount }} / {{ badges.length || 13 }}</span>
            </div>
            <div class="badges-grid">
              <div v-for="b in badges" :key="b.code" class="ach" :class="{ lock: !b.unlocked }" :title="b.desc">
                <span class="ach-dot"><AppIcon :name="b.unlocked ? 'check' : 'clock'" :size="17" /></span>
                <span class="ach-name">{{ b.title }}</span>
              </div>
            </div>
            <span class="tiny muted">
              首次打卡、连续 3 / 7 / 30 / 100 天、累计 10 / 50 / 100 天、本周 3 练、早起打卡（7 点前）、周末累计 5 天、带照片 10 次、带定位 5 次；解锁后永久保留，补卡不计入。
            </span>
          </section>

          <!-- 数据小计 -->
          <section class="card sum-card">
            <div class="row between">
              <span class="card-title">数据小计</span>
              <span class="tiny muted">截至 {{ me.today ? me.today : '' }}</span>
            </div>
            <div class="sum-grid">
              <div class="sum-item"><span>累计正式打卡</span><b>{{ me.stats?.totalDays ?? 0 }} 天</b></div>
              <div class="sum-item"><span>补卡</span><b>{{ me.stats?.makeupDays ?? 0 }} 天</b></div>
              <div class="sum-item"><span>最长连续</span><b>{{ me.stats?.longestStreak ?? 0 }} 天</b></div>
              <div class="sum-item"><span>总时长</span><b>{{ me.stats?.totalMinutes ?? 0 }} 分钟</b></div>
            </div>
          </section>
        </aside>

        <!-- 底：设置 + 协议 + 退出登录（手机上放到页面最底部） -->
        <div class="me-col me-bottom">
          <!-- 设置 -->
          <section class="card set-card">
            <div class="set-row">
              <div class="set-copy">
                <b class="set-title">每日提醒</b>
                <span class="tiny muted">默认 20:00；到点且今天还没打卡时提醒（页面打开时提醒，允许浏览器通知后可弹系统通知）</span>
              </div>
              <div class="row gap-8">
                <input
                  class="field time-input"
                  type="time"
                  :value="me.settings?.remindTime"
                  :disabled="busyKey === 'remindTime'"
                  aria-label="提醒时间"
                  @change="onRemindTimeChange"
                />
                <button
                  type="button"
                  class="switch"
                  :class="{ on: me.settings?.remindEnabled }"
                  role="switch"
                  :aria-checked="Boolean(me.settings?.remindEnabled)"
                  :disabled="busyKey === 'remindEnabled'"
                  @click="toggleSetting('remindEnabled')"
                />
              </div>
            </div>
            <div class="sep" />
            <div class="set-row">
              <div class="set-copy">
                <b class="set-title">公开上榜</b>
                <span class="tiny muted">开启后进入全站排行榜（周榜 / 连续榜 / 总榜），仅展示昵称头像与成绩</span>
              </div>
              <button
                type="button"
                class="switch"
                :class="{ on: me.settings?.leaderboardVisible }"
                role="switch"
                :aria-checked="Boolean(me.settings?.leaderboardVisible)"
                :disabled="busyKey === 'leaderboardVisible'"
                @click="toggleSetting('leaderboardVisible')"
              />
            </div>
            <div class="sep" />
            <div class="set-row">
              <div class="set-copy">
                <b class="set-title">公开我的打卡到首页</b>
                <span class="tiny muted">关闭后历史与未来打卡都不出现在「大家的打卡」，重新开启后恢复</span>
              </div>
              <button
                type="button"
                class="switch"
                :class="{ on: me.settings?.feedVisible }"
                role="switch"
                :aria-checked="Boolean(me.settings?.feedVisible)"
                :disabled="busyKey === 'feedVisible'"
                @click="toggleSetting('feedVisible')"
              />
            </div>
            <div class="sep" />
            <RouterLink to="/stats" class="set-row set-link">
              <div class="set-copy">
                <b class="set-title">统计与体重记录</b>
                <span class="tiny muted">查看 /stats 统计页，记录体重体脂</span>
              </div>
              <AppIcon name="chevron" :size="16" class="chev" />
            </RouterLink>
            <div class="sep" />
            <RouterLink to="/calendar" class="set-row set-link">
              <div class="set-copy">
                <b class="set-title">补卡券</b>
                <span class="tiny muted">余额 {{ me.settings?.makeupCards ?? 0 }} 张 · 每月 1 日发 1 张，上限 3 张 · 补卡入口在日历页</span>
              </div>
              <AppIcon name="chevron" :size="16" class="chev" />
            </RouterLink>
            <div class="sep" />
            <button type="button" class="set-row set-link set-btn" @click="openFeedback">
              <div class="set-copy">
                <b class="set-title">意见反馈</b>
                <span class="tiny muted">遇到问题或有建议？告诉我们</span>
              </div>
              <AppIcon name="chevron" :size="16" class="chev" />
            </button>
          </section>

          <!-- 协议 -->
          <nav class="legal-links" aria-label="协议与说明">
            <RouterLink to="/terms">用户协议</RouterLink>
            <span>·</span>
            <RouterLink to="/privacy">隐私政策</RouterLink>
            <span>·</span>
            <RouterLink to="/privacy#health">健康免责声明</RouterLink>
          </nav>

          <button type="button" class="btn btn-outline btn-block logout" :disabled="loggingOut" @click="logout">
            {{ loggingOut ? '退出中…' : '退出登录' }}
          </button>
        </div>
      </div>
    </div>

    <!-- 意见反馈 -->
    <Teleport to="body">
      <Transition name="overlay">
        <div v-if="feedbackOpen" class="overlay sheet-overlay" @click.self="feedbackOpen = false">
          <section class="sheet-panel fb-sheet" role="dialog" aria-modal="true" aria-label="意见反馈">
            <div class="sheet-handle" />
            <div class="sheet-head">
              <div>
                <h3>意见反馈</h3>
                <div class="sub">遇到的问题、想加的功能都可以说，我们会认真看每一条</div>
              </div>
              <button type="button" class="icon-btn" aria-label="关闭" @click="feedbackOpen = false"><AppIcon name="close" :size="18" /></button>
            </div>
            <div class="form-row">
              <label class="form-label" for="fb-content">反馈内容 <span class="fb-count">{{ fbContent.length }} / 500</span></label>
              <textarea id="fb-content" v-model="fbContent" class="field fb-textarea" rows="4" maxlength="500" placeholder="例如：定位获取不到 / 希望增加评论功能…" />
            </div>
            <div class="form-row">
              <label class="form-label" for="fb-contact">联系方式（选填）</label>
              <input id="fb-contact" v-model="fbContact" class="field" type="text" maxlength="80" placeholder="邮箱或微信，方便我们回复你" />
            </div>
            <div v-if="fbError" class="form-error">{{ fbError }}</div>
            <div class="row gap-10" style="margin-top: 16px">
              <button type="button" class="btn btn-ghost grow" :disabled="sendingFeedback" @click="feedbackOpen = false">取消</button>
              <button type="button" class="btn btn-primary grow" :disabled="sendingFeedback || !fbContent.trim()" @click="submitFeedback">
                {{ sendingFeedback ? '提交中…' : '提交反馈' }}
              </button>
            </div>
          </section>
        </div>
      </Transition>
    </Teleport>

    <!-- 编辑健身资料 -->
    <Teleport to="body">
      <Transition name="overlay">
        <div v-if="editOpen" class="overlay sheet-overlay" @click.self="editOpen = false">
          <section class="sheet-panel" role="dialog" aria-modal="true" aria-label="编辑健身资料">
            <div class="sheet-handle" />
            <div class="sheet-head">
              <div>
                <h3>编辑健身资料</h3>
                <div class="sub">身高、体重、目标用于展示与体重趋势参考</div>
              </div>
              <button type="button" class="icon-btn" aria-label="关闭" @click="editOpen = false"><AppIcon name="close" :size="18" /></button>
            </div>
            <div class="edit-grid">
              <div class="form-row">
                <label class="form-label" for="pf-height">身高（cm）</label>
                <input id="pf-height" v-model="editForm.heightCm" class="field" type="number" step="0.1" min="80" max="250" placeholder="如 175" />
              </div>
              <div class="form-row">
                <label class="form-label" for="pf-weight">体重（kg）</label>
                <input id="pf-weight" v-model="editForm.weightKg" class="field" type="number" step="0.1" min="25" max="300" placeholder="如 62.0" />
              </div>
              <div class="form-row">
                <label class="form-label" for="pf-target">目标体重（kg）</label>
                <input id="pf-target" v-model="editForm.targetWeightKg" class="field" type="number" step="0.1" min="25" max="300" placeholder="如 58.0" />
              </div>
              <div class="form-row">
                <label class="form-label" for="pf-goal">健身目标</label>
                <select id="pf-goal" v-model="editForm.goal" class="field">
                  <option v-for="g in GOALS" :key="g.code" :value="g.code">{{ g.label }}</option>
                </select>
              </div>
            </div>
            <div v-if="editError" class="form-error">{{ editError }}</div>
            <div class="row gap-10" style="margin-top: 16px">
              <button type="button" class="btn btn-ghost grow" :disabled="savingProfile" @click="editOpen = false">取消</button>
              <button type="button" class="btn btn-primary grow" :disabled="savingProfile" @click="saveProfile">
                {{ savingProfile ? '保存中…' : '保存' }}
              </button>
            </div>
          </section>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.page-head {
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
  max-width: 580px;
}

.me-grid {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* 手机端单列顺序：账号资料 + 健身资料 → 成就墙 / 数据小计 / 说明 → 设置 / 协议 / 退出登录（页面最底部） */
.me-col {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.profile-card {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}

.profile-name {
  display: block;
  font-size: 17px;
  font-weight: 700;
  line-height: 1.35;
}

.link-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--brand);
  white-space: nowrap;
}

.link-btn:hover {
  color: var(--brand-dark);
}

.fit-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.fit-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px 12px;
}

.fit-item {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.fit-item span {
  font-size: 11.5px;
  color: var(--ink-3);
}

.fit-goal-line {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 6px 10px;
  border-radius: 10px;
  background: var(--bg-2);
  font-size: 12px;
  line-height: 1.5;
  color: var(--ink-2);
}

.fit-goal-line :deep(svg) {
  flex: none;
  color: var(--brand);
}

.fit-item b {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.set-card {
  padding: 4px 16px;
}

.set-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 11px 0;
}

.set-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.set-title {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink);
}

.set-link:hover .set-title {
  color: var(--brand);
}

/* 「意见反馈」是 button 形式的设置行：去掉按钮默认样式 */
.set-btn {
  width: 100%;
  border: 0;
  background: transparent;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.fb-count {
  float: right;
  font-weight: 400;
  color: var(--ink-3);
}

.fb-textarea {
  min-height: 104px;
  resize: vertical;
  line-height: 1.6;
}

.chev {
  color: var(--ink-3);
  flex: none;
}

.time-input {
  width: 104px;
  height: 34px;
  padding: 0 8px;
  font-size: 13px;
  border-radius: 10px;
  background: #fff;
}

.sep {
  height: 1px;
  background: var(--line);
}

.legal-links {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 12px;
  color: var(--ink-3);
  padding: 2px 0;
}

.legal-links a:hover {
  color: var(--brand);
}

.logout {
  color: var(--ink-2);
}

/* ---------- 右栏 ---------- */
.badge-card {
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.badges-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px 6px;
  text-align: center;
}

.ach {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.ach-dot {
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background: linear-gradient(140deg, #ff4e6b, var(--brand-dark));
  color: #fff;
  display: grid;
  place-items: center;
  box-shadow: 0 5px 12px rgba(255, 43, 78, 0.26);
}

.ach.lock .ach-dot {
  background: var(--bg-3);
  color: var(--muted);
  box-shadow: none;
}

.ach-name {
  font-size: 11px;
  color: var(--ink-2);
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

.ach.lock .ach-name {
  color: var(--muted);
}

.sum-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sum-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
}

.sum-item {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.sum-item span {
  font-size: 11.5px;
  color: var(--ink-3);
}

.sum-item b {
  font-size: 15px;
  font-weight: 700;
  white-space: nowrap;
}

/* ---------- 编辑弹层 ---------- */
.edit-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 12px;
}

.edit-grid .form-row {
  margin-bottom: 12px;
}

.overlay-enter-active,
.overlay-leave-active {
  transition: opacity 0.2s ease;
}

.overlay-enter-from,
.overlay-leave-to {
  opacity: 0;
}

@media (min-width: 920px) {
  /* 桌面端：左栏 = 上（账号 + 健身资料）+ 底（设置 / 协议 / 退出登录），右栏 = 成就墙 / 数据小计 / 说明 */
  .me-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
    grid-template-areas:
      'top side'
      'bottom side';
    align-items: start;
    gap: 12px 18px;
  }

  .me-top {
    grid-area: top;
  }

  .me-side {
    grid-area: side;
  }

  .me-bottom {
    grid-area: bottom;
  }
}

@media (max-width: 640px) {
  .page-title {
    font-size: 21px;
  }

  .fit-grid {
    grid-template-columns: repeat(3, 1fr);
    gap: 8px 10px;
  }

  .sum-grid {
    grid-template-columns: repeat(2, 1fr);
  }

  .set-row {
    align-items: center;
  }

  .time-input {
    width: 96px;
  }
}
</style>
