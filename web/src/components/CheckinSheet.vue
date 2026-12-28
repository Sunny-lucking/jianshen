<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { CheckinResult, PlaceItem, TodayResponse, TrainingType } from '@/types';
import { api, ApiError } from '@/api/client';
import AppIcon from './AppIcon.vue';
import CountUp from './CountUp.vue';
import { toast } from '@/stores/toast';
import { formatDateCN, weekdayCN } from '@/lib/format';
import { compressImage } from '@/lib/image';
import { getLastCheckin } from '@/lib/lastCheckin';

const props = defineProps<{
  open: boolean;
  mode: 'formal' | 'makeup';
  date?: string;
  today?: TodayResponse | null;
  makeupCards?: number;
  /** 预填（「跟练同款」）：打开弹层时用对方的运动列表预填（单项或多项），用户可再修改 */
  preset?: { exercises?: { type: TrainingType; typeCustom?: string; durationMin?: number }[] } | null;
}>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'done', result: CheckinResult): void }>();

/** 一次打卡中的一项运动草稿 */
interface ExDraft {
  key: number;
  type: TrainingType;
  typeCustom: string;
  durationMin: number;
}

const MAX_EXERCISES = 6;

const TYPES: { code: TrainingType; label: string; factor: number }[] = [
  { code: 'strength', label: '力量', factor: 6 },
  { code: 'cardio', label: '有氧', factor: 8 },
  { code: 'stretch', label: '拉伸', factor: 3 },
  { code: 'other', label: '其他', factor: 5 },
];

// 常用运动快捷标签：点一下添加（或替换首项）一项对应类型（含「其他」自定义名）与建议时长的运动
const QUICK_SPORTS: { label: string; type: TrainingType; typeCustom?: string; durationMin: number }[] = [
  { label: '跑步', type: 'cardio', durationMin: 30 },
  { label: '快走', type: 'cardio', durationMin: 30 },
  { label: '骑行', type: 'cardio', durationMin: 45 },
  { label: '跳绳', type: 'cardio', durationMin: 15 },
  { label: '力量训练', type: 'strength', durationMin: 45 },
  { label: '居家徒手', type: 'strength', durationMin: 20 },
  { label: '瑜伽', type: 'other', typeCustom: '瑜伽', durationMin: 30 },
  { label: '游泳', type: 'other', typeCustom: '游泳', durationMin: 40 },
  { label: '拉伸放松', type: 'stretch', durationMin: 10 },
];

// 常见运动消耗参考（千卡/分钟，按 60kg 成人粗略估算，仅作选填提示）
const CAL_REF: { label: string; rate: string }[] = [
  { label: '跳绳', rate: '约 10 千卡/分钟' },
  { label: '跑步（8 km/h）', rate: '约 9 千卡/分钟' },
  { label: '游泳', rate: '约 8 千卡/分钟' },
  { label: '骑行', rate: '约 7 千卡/分钟' },
  { label: '力量训练', rate: '约 6 千卡/分钟' },
  { label: '快走', rate: '约 4.5 千卡/分钟' },
  { label: '瑜伽', rate: '约 3 千卡/分钟' },
];

let exKey = 0;
function makeEx(type: TrainingType = 'cardio', typeCustom = '', durationMin = 15): ExDraft {
  exKey += 1;
  return {
    key: exKey,
    type,
    typeCustom: type === 'other' ? String(typeCustom || '').replace(/\s+/g, ' ').trim().slice(0, 12) : '',
    durationMin: Math.max(1, Math.min(600, Math.round(Number(durationMin) || 15))),
  };
}

// v5.0 多项运动：一次健身可添加 1–6 项运动（如 有氧 25 分钟 + 力量 30 分钟），每项各自选类型/自定义名/时长
const exercises = ref<ExDraft[]>([makeEx('cardio', '', 15)]);
// pristine：刚打开弹层、还没动过运动列表 —— 此时点「常用运动」直接替换首项，否则追加为新的一项
const pristine = ref(true);
const calRefOpen = ref(false);
const note = ref('');
const caloriesInput = ref('');
const isPublic = ref(true);
const submitting = ref(false);
const error = ref('');
// 照片：先压缩再上传，拿到 /fit/uploads/xxx.jpg 地址后随打卡一起提交（最多 3 张）
const photos = ref<string[]>([]);
const uploading = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);
const scrollRef = ref<HTMLDivElement | null>(null);
// 定位（选填，类微信朋友圈“所在位置”）：点「添加定位」打开地点选择器 →
// 浏览器定位成功：列出附近地点（高德周边搜索，按距离排序），可搜索；在 App 内置 WebView 定位不可用时：
// 按网络 IP 估算城市（/geo/ip），可搜索该城市地点，也可直接输入名称作为自定义地点
const location = ref('');
const pickerOpen = ref(false);
const pickerLoading = ref(false);
const pickerLocating = ref(false);
const pickerPlaces = ref<PlaceItem[]>([]);
const pickerKeyword = ref('');
const pickerError = ref('');
const pickerCity = ref(''); // 城市级估算名称，例如「广东省深圳市」（展示用）
const pickerCityCode = ref(''); // 高德 city 参数，例如「深圳市」
const pickerCoords = ref<{ lng: number; lat: number } | null>(null);
const pickerInputEl = ref<HTMLInputElement | null>(null);
let kwTimer: ReturnType<typeof setTimeout> | null = null;
let pickerSeq = 0;

const isMakeup = computed(() => props.mode === 'makeup');
const factorOf = (t: TrainingType) => TYPES.find((x) => x.code === t)?.factor || 5;
/** 所有运动合计时长（分钟） */
const totalDuration = computed(() => exercises.value.reduce((s, e) => s + (Math.round(Number(e.durationMin)) || 0), 0));
/** 未手填消耗：按每项「时长 × 该项类型强度系数」求和估算 */
const estCalories = computed(() =>
  Math.round(exercises.value.reduce((s, e) => s + Math.max(0, Number(e.durationMin) || 0) * factorOf(e.type), 0)),
);
/** 消耗提示中的系数说明：如「有氧 8、力量 6 千卡/分钟」（按当前出现的类型去重） */
const factorHint = computed(() => {
  const seen: TrainingType[] = [];
  for (const e of exercises.value) if (!seen.includes(e.type)) seen.push(e.type);
  if (!seen.length) return '有氧 8 千卡/分钟';
  return `${seen.map((t) => `${TYPES.find((x) => x.code === t)?.label || '其他'} ${factorOf(t)}`).join('、')} 千卡/分钟`;
});

function touch() {
  pristine.value = false;
}

function setRowType(i: number, code: TrainingType) {
  const row = exercises.value[i];
  if (!row) return;
  row.type = code;
  if (code !== 'other') row.typeCustom = '';
  touch();
}
function onCustomInput(i: number, e: Event) {
  const row = exercises.value[i];
  if (!row) return;
  row.typeCustom = (e.target as HTMLInputElement).value.replace(/\s+/g, ' ').slice(0, 12);
  touch();
}
function onDurInput(i: number, e: Event) {
  const row = exercises.value[i];
  if (!row) return;
  const raw = (e.target as HTMLInputElement).value;
  row.durationMin = raw === '' ? 0 : Math.max(0, Math.min(999, Math.round(Number(raw) || 0)));
  touch();
}
function clampRowDuration(i: number) {
  const row = exercises.value[i];
  if (!row) return;
  row.durationMin = Math.max(1, Math.min(600, Math.round(Number(row.durationMin) || 1)));
}
function stepRowDuration(i: number, delta: number) {
  const row = exercises.value[i];
  if (!row) return;
  row.durationMin = Math.max(1, Math.min(600, Math.round(Number(row.durationMin) || 0) + delta));
  touch();
}
/** 添加一项运动：带 s 时用常用运动预填（列表还没动过则替换首项，否则追加）；不带 s 时追加一项默认「有氧 15 分钟」 */
function addExercise(s?: (typeof QUICK_SPORTS)[number]) {
  if (s) {
    const fresh = makeEx(s.type, s.typeCustom || '', s.durationMin);
    if (pristine.value && exercises.value.length === 1) {
      exercises.value = [fresh];
    } else {
      if (exercises.value.length >= MAX_EXERCISES) {
        toast(`一次打卡最多添加 ${MAX_EXERCISES} 项运动`, 'error');
        return;
      }
      exercises.value.push(fresh);
    }
    pristine.value = false;
    return;
  }
  if (exercises.value.length >= MAX_EXERCISES) {
    toast(`一次打卡最多添加 ${MAX_EXERCISES} 项运动`, 'error');
    return;
  }
  exercises.value.push(makeEx('cardio', '', 15));
  touch();
}
function removeExercise(i: number) {
  if (exercises.value.length <= 1) return;
  exercises.value.splice(i, 1);
  touch();
}
function isSportActive(s: (typeof QUICK_SPORTS)[number]) {
  return exercises.value.some(
    (e) => e.type === s.type && (s.type === 'other' ? e.typeCustom.trim() === (s.typeCustom || '') : true) && e.durationMin === s.durationMin,
  );
}
const title = computed(() => (isMakeup.value ? '补卡' : '今日打卡'));
const dateLabel = computed(() => {
  const d = isMakeup.value ? props.date || '' : props.today?.date || '';
  return d ? `${formatDateCN(d)} · ${weekdayCN(d)}` : '';
});
const subTitle = computed(() => {
  if (isMakeup.value) return `${dateLabel.value} · 不计连续与成就，不公开到首页`;
  return dateLabel.value;
});

function reset() {
  // 预填（跟练同款）优先；其次沿用上次打卡的运动列表（支持多项）；补卡默认单项有氧 15 分钟
  const preset = !isMakeup.value ? props.preset : null;
  if (preset && Array.isArray(preset.exercises) && preset.exercises.length) {
    exercises.value = preset.exercises
      .slice(0, MAX_EXERCISES)
      .map((e) => makeEx(e.type || 'cardio', e.typeCustom || '', e.durationMin || 15));
  } else if (!isMakeup.value) {
    const last = getLastCheckin();
    exercises.value =
      last && last.exercises.length
        ? last.exercises.slice(0, MAX_EXERCISES).map((e) => makeEx(e.type, e.typeCustom || '', e.durationMin))
        : [makeEx('cardio', '', 15)];
  } else {
    exercises.value = [makeEx('cardio', '', 15)];
  }
  pristine.value = true;
  calRefOpen.value = false;
  note.value = '';
  caloriesInput.value = '';
  isPublic.value = true;
  submitting.value = false;
  error.value = '';
  photos.value = [];
  uploading.value = false;
  location.value = '';
  pickerSeq += 1;
  pickerOpen.value = false;
  pickerLoading.value = false;
  pickerLocating.value = false;
  pickerPlaces.value = [];
  pickerKeyword.value = '';
  pickerError.value = '';
  pickerCity.value = '';
  pickerCityCode.value = '';
  pickerCoords.value = null;
  if (kwTimer) {
    clearTimeout(kwTimer);
    kwTimer = null;
  }
}

watch(
  () => props.open,
  (open) => {
    if (open) reset();
  },
);

function triggerPick() {
  if (uploading.value) return;
  fileInput.value?.click();
}

async function onFilesPicked(e: Event) {
  const input = e.target as HTMLInputElement;
  const picked = Array.from(input.files || []);
  input.value = '';
  if (!picked.length) return;
  error.value = '';
  const remain = 3 - photos.value.length;
  if (remain <= 0) {
    error.value = '最多上传 3 张照片';
    return;
  }
  if (picked.length > remain) toast(`最多 3 张照片，本次只上传前 ${remain} 张`, 'info');
  const batch = picked.slice(0, remain).filter((f) => f.type.startsWith('image/'));
  if (!batch.length) {
    error.value = '请选择图片文件（JPG / PNG / WebP）';
    return;
  }
  uploading.value = true;
  try {
    // 浏览器端先压缩（最长边 1600px / JPEG 0.85），再把压缩后的文件上传
    const compressed = await Promise.all(batch.map((f) => compressImage(f)));
    const res = await api.uploadPhotos(compressed);
    photos.value = [...photos.value, ...res.urls].slice(0, 3);
    // 小屏弹层内容需要滚动：上传完成后把滚动区滚到底，让刚加的照片完整露出
    await nextTick();
    scrollRef.value?.scrollTo({ top: scrollRef.value.scrollHeight, behavior: 'smooth' });
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : '照片上传失败，请稍后重试';
  } finally {
    uploading.value = false;
  }
}

function removePhoto(i: number) {
  photos.value.splice(i, 1);
}

const pickerHint = computed(() => {
  if (pickerLocating.value) return '正在获取当前位置…';
  const kw = pickerKeyword.value.trim();
  if (kw) {
    if (pickerLoading.value) return '正在搜索…';
    return pickerPlaces.value.length ? '搜索结果（点击选择）' : '没有找到相关地点，可直接使用输入的名称';
  }
  if (pickerCoords.value) return pickerLoading.value ? '正在查找附近地点…' : '附近位置（按距离由近到远）';
  if (pickerCity.value) return `当前环境无法精确定位，已按网络估算到「${pickerCity.value}」，可搜索或直接输入地点名称`;
  return '当前环境无法自动定位，可搜索或直接输入地点名称';
});

function formatDistance(m: number): string {
  return m < 1000 ? `${m}m` : `${(m / 1000).toFixed(1)}km`;
}

function placeSub(p: PlaceItem): string {
  const parts: string[] = [];
  const push = (s: string) => {
    const v = (s || '').trim();
    if (v && !parts.includes(v)) parts.push(v);
  };
  if (!pickerCoords.value) push(p.city);
  push(p.district);
  push(p.address);
  return parts.join(' · ');
}

/** 打开地点选择器：先尝试浏览器定位拿坐标 → 列出附近地点；失败则按网络 IP 估算城市，引导搜索/输入 */
function openPicker() {
  error.value = '';
  pickerOpen.value = true;
  pickerKeyword.value = '';
  pickerPlaces.value = [];
  pickerError.value = '';
  pickerCity.value = '';
  pickerCityCode.value = '';
  pickerCoords.value = null;
  pickerLoading.value = false;
  const seq = ++pickerSeq;
  pickerLocating.value = true;

  const useCoords = (lng: number, lat: number) => {
    if (seq !== pickerSeq) return;
    pickerCoords.value = { lng, lat };
    pickerLocating.value = false;
    void loadPlaces(seq);
  };

  const fallback = async () => {
    if (seq !== pickerSeq) return;
    try {
      const res = await api.ipLocation();
      if (seq !== pickerSeq) return;
      pickerCity.value = res.name || '';
      pickerCityCode.value = res.city || '';
    } catch {
      /* 内网 / 查询失败：只能搜索或输入 */
    }
    if (seq !== pickerSeq) return;
    pickerLocating.value = false;
    await nextTick();
    pickerInputEl.value?.focus();
  };

  if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
    navigator.geolocation.getCurrentPosition(
      (pos) => useCoords(pos.coords.longitude, pos.coords.latitude),
      () => {
        void fallback();
      },
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 60000 },
    );
  } else {
    void fallback();
  }
}

async function loadPlaces(seq = pickerSeq) {
  if (seq !== pickerSeq) return;
  const kw = pickerKeyword.value.trim().slice(0, 40);
  const coords = pickerCoords.value;
  if (!kw && !coords) {
    pickerPlaces.value = [];
    return;
  }
  pickerLoading.value = true;
  pickerError.value = '';
  try {
    const res = await api.places({
      keyword: kw || undefined,
      lng: coords?.lng,
      lat: coords?.lat,
      city: !coords && pickerCityCode.value ? pickerCityCode.value : undefined,
    });
    if (seq !== pickerSeq) return;
    pickerPlaces.value = res.places || [];
  } catch (err) {
    if (seq !== pickerSeq) return;
    pickerPlaces.value = [];
    pickerError.value = err instanceof ApiError ? err.message : '地点搜索失败，请稍后重试';
  } finally {
    if (seq === pickerSeq) pickerLoading.value = false;
  }
}

function onKeywordEnter() {
  if (kwTimer) {
    clearTimeout(kwTimer);
    kwTimer = null;
  }
  void loadPlaces();
}

watch(pickerKeyword, () => {
  if (!pickerOpen.value) return;
  if (kwTimer) clearTimeout(kwTimer);
  kwTimer = setTimeout(() => {
    kwTimer = null;
    void loadPlaces();
  }, 350);
});

function choosePlace(p: PlaceItem) {
  location.value = p.name;
  pickerOpen.value = false;
  pickerPlaces.value = [];
  pickerKeyword.value = '';
  error.value = '';
}

function chooseCustom() {
  const v = pickerKeyword.value.replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!v) return;
  location.value = v;
  pickerOpen.value = false;
  pickerPlaces.value = [];
  pickerKeyword.value = '';
  error.value = '';
}

function usePickerCity() {
  if (!pickerCity.value) return;
  location.value = pickerCity.value;
  pickerOpen.value = false;
}

function removeLocation() {
  location.value = '';
  pickerOpen.value = false;
}

async function submit() {
  if (submitting.value || uploading.value) return;
  error.value = '';
  // 地点选择器还开着且输入了关键词：直接按自定义地点提交，避免输入内容丢失
  if (pickerOpen.value) {
    const kw = pickerKeyword.value.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (kw && !location.value) location.value = kw;
    pickerOpen.value = false;
  }
  // 校验每项运动：至少 1 项、每项 1–600 分钟、合计 1–600 分钟
  if (!exercises.value.length) {
    error.value = '请至少添加一项运动';
    return;
  }
  for (const e of exercises.value) {
    const d = Math.round(Number(e.durationMin) || 0);
    if (!Number.isFinite(d) || d < 1 || d > 600) {
      error.value = '每项运动时长需为 1–600 分钟';
      return;
    }
  }
  const list = exercises.value.map((e) => ({
    type: e.type,
    typeCustom: e.type === 'other' ? e.typeCustom.replace(/\s+/g, ' ').trim().slice(0, 12) : '',
    durationMin: Math.round(Number(e.durationMin)),
  }));
  const dur = list.reduce((s, e) => s + e.durationMin, 0);
  if (dur < 1 || dur > 600) {
    error.value = '多项运动合计时长需为 1–600 分钟';
    return;
  }
  const cal = caloriesInput.value === '' ? null : Number(caloriesInput.value);
  if (cal !== null && (!Number.isFinite(cal) || cal < 0 || cal > 5000)) {
    error.value = '消耗需为 0–5000 千卡';
    return;
  }
  submitting.value = true;
  try {
    const payload: Record<string, unknown> = {
      exercises: list,
      // 兼容旧字段：type/typeCustom 取第一项，durationMin 为合计时长
      type: list[0].type,
      typeCustom: list[0].typeCustom,
      durationMin: dur,
      note: note.value,
      location: location.value,
      calories: cal,
      photos: photos.value,
    };
    if (isMakeup.value) {
      payload.useMakeup = true;
      payload.date = props.date;
    } else {
      payload.isPublic = isPublic.value;
    }
    const result = await api.createCheckin(payload);
    emit('done', result);
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : '提交失败，请稍后重试';
  } finally {
    submitting.value = false;
  }
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open) emit('close');
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  if (kwTimer) clearTimeout(kwTimer);
});
</script>

<template>
  <Teleport to="body">
    <Transition name="overlay">
      <div v-if="open" class="overlay sheet-overlay" @click.self="emit('close')">
        <section class="sheet-panel checkin-sheet" role="dialog" aria-modal="true" :aria-label="title">
          <div class="sheet-handle" />
          <div class="sheet-head">
            <div>
              <h3>{{ title }}</h3>
              <div class="sub">{{ subTitle }}</div>
            </div>
            <button type="button" class="icon-btn" aria-label="关闭" @click="emit('close')">
              <AppIcon name="close" :size="18" />
            </button>
          </div>

          <div ref="scrollRef" class="sheet-scroll">
          <!-- v5.0 多项运动：一次健身可以添加多项运动，每项各自选类型 / 自定义名 / 时长 -->
          <div class="block">
            <div class="row between">
              <span class="block-label" style="margin: 0">运动项目</span>
              <span class="tiny muted">可添加多项 · 合计 <b class="ex-total">{{ totalDuration }}</b> 分钟</span>
            </div>
            <div class="ex-list">
              <div v-for="(ex, i) in exercises" :key="ex.key" class="ex-row">
                <div class="ex-row-head">
                  <span class="ex-idx" aria-hidden="true">{{ i + 1 }}</span>
                  <div class="row gap-6 wrap ex-types">
                    <button
                      v-for="t in TYPES"
                      :key="t.code"
                      type="button"
                      class="chip chip-brand ex-type-chip"
                      :class="{ active: ex.type === t.code }"
                      @click="setRowType(i, t.code)"
                    >
                      {{ t.label }}
                    </button>
                  </div>
                  <button
                    v-if="exercises.length > 1"
                    type="button"
                    class="ex-del"
                    :aria-label="`移除第 ${i + 1} 项运动`"
                    title="移除这项运动"
                    @click="removeExercise(i)"
                  >
                    <AppIcon name="trash" :size="14" />
                  </button>
                </div>
                <div v-if="ex.type === 'other'" class="type-custom-row">
                  <input
                    class="field type-custom-input"
                    type="text"
                    maxlength="12"
                    :value="ex.typeCustom"
                    placeholder="具体项目（选填）：如 游泳 / 瑜伽 / 爬山"
                    :aria-label="`第 ${i + 1} 项运动名称`"
                    @input="onCustomInput(i, $event)"
                  />
                  <span class="tiny muted">{{ ex.typeCustom.length }} / 12</span>
                </div>
                <div class="ex-dur-row">
                  <span class="tiny muted">时长</span>
                  <div class="stepper">
                    <button type="button" aria-label="减少 1 分钟" @click="stepRowDuration(i, -1)"><AppIcon name="minus" :size="16" /></button>
                    <input
                      class="dur-input"
                      type="number"
                      min="1"
                      max="600"
                      inputmode="numeric"
                      :value="ex.durationMin"
                      :aria-label="`第 ${i + 1} 项运动时长（分钟）`"
                      @input="onDurInput(i, $event)"
                      @blur="clampRowDuration(i)"
                    />
                    <span class="dur-unit">分钟</span>
                    <button type="button" aria-label="增加 1 分钟" @click="stepRowDuration(i, 1)"><AppIcon name="plus" :size="16" /></button>
                  </div>
                </div>
              </div>
            </div>
            <button type="button" class="ex-add" :disabled="exercises.length >= MAX_EXERCISES" @click="addExercise()">
              <AppIcon name="plus" :size="14" />
              添加一项运动
              <small v-if="exercises.length >= MAX_EXERCISES">已达上限 {{ MAX_EXERCISES }} 项</small>
            </button>
            <div class="sport-row">
              <span class="sport-label">常用运动</span>
              <div class="sport-chips">
                <button
                  v-for="s in QUICK_SPORTS"
                  :key="s.label"
                  type="button"
                  class="sport-chip"
                  :class="{ active: isSportActive(s) }"
                  :title="`添加「${s.label}」${s.durationMin} 分钟`"
                  @click="addExercise(s)"
                >
                  {{ s.label }}
                  <small>{{ s.durationMin }}′</small>
                </button>
              </div>
            </div>
          </div>

          <div class="block">
            <div class="cal-line">
              <div class="col">
                <span class="block-label" style="margin: 0">消耗</span>
                <span class="tiny muted">未手填按「每项时长 × 强度系数」估算：约 <b class="est-cal"><CountUp :value="estCalories" :duration="260" /></b> 千卡（{{ factorHint }}）</span>
              </div>
              <div class="cal-input-wrap">
                <input v-model="caloriesInput" class="field cal-input" type="number" min="0" max="5000" inputmode="numeric" placeholder="选填" aria-label="消耗（千卡）" />
                <span class="tiny muted">千卡</span>
              </div>
            </div>
            <button type="button" class="cal-ref-toggle" :aria-expanded="calRefOpen" @click="calRefOpen = !calRefOpen">
              {{ calRefOpen ? '收起消耗参考' : '查看常见运动消耗参考' }}
            </button>
            <div v-if="calRefOpen" class="cal-ref">
              <div v-for="c in CAL_REF" :key="c.label" class="cal-ref-row">
                <span>{{ c.label }}</span>
                <b>{{ c.rate }}</b>
              </div>
              <p class="cal-ref-note">以 60kg 成人粗略估算，体重越大消耗越高；仅作参考，实际以手填为准。</p>
            </div>
          </div>

          <div class="block">
            <div class="row between">
              <span class="block-label" style="margin: 0">备注</span>
              <span class="tiny" :class="{ 'over-limit': note.length > 500 }">{{ note.length }} / 500</span>
            </div>
            <textarea
              v-model="note"
              class="field"
              rows="2"
              maxlength="500"
              placeholder="今天练完的感觉…（选填，最多 500 字）"
            />
          </div>

          <div class="block">
            <div class="row between">
              <span class="block-label" style="margin: 0">定位（选填）</span>
              <span class="tiny muted">仅显示大致地点，经纬度不保存</span>
            </div>
            <div v-if="pickerOpen" class="loc-picker">
              <div class="loc-search">
                <AppIcon name="pin" :size="15" class="loc-search-ic" />
                <input
                  ref="pickerInputEl"
                  v-model="pickerKeyword"
                  class="loc-search-input"
                  type="text"
                  maxlength="40"
                  placeholder="搜索地点，如：深圳湾公园"
                  aria-label="搜索地点"
                  @keyup.enter="onKeywordEnter"
                />
                <button v-if="pickerKeyword" type="button" class="loc-search-clear" aria-label="清空搜索" @click="pickerKeyword = ''">
                  <AppIcon name="close" :size="12" />
                </button>
              </div>
              <div class="loc-hint">{{ pickerHint }}</div>
              <div class="loc-list" role="listbox" aria-label="地点列表">
                <button v-if="pickerCity && !pickerCoords && !pickerKeyword.trim()" type="button" class="loc-opt" role="option" @click="usePickerCity">
                  <span class="loc-opt-ic"><AppIcon name="pin" :size="14" /></span>
                  <span class="loc-opt-main"><b>{{ pickerCity }}</b><span>按网络估算的城市级位置</span></span>
                </button>
                <button v-if="pickerKeyword.trim()" type="button" class="loc-opt custom" role="option" @click="chooseCustom">
                  <span class="loc-opt-ic"><AppIcon name="edit" :size="14" /></span>
                  <span class="loc-opt-main"><b>使用「{{ pickerKeyword.trim().slice(0, 30) }}」</b><span>直接用输入的名称作为地点</span></span>
                </button>
                <button v-for="(p, i) in pickerPlaces" :key="p.name + '-' + i" type="button" class="loc-opt" role="option" @click="choosePlace(p)">
                  <span class="loc-opt-ic"><AppIcon name="pin" :size="14" /></span>
                  <span class="loc-opt-main">
                    <b>{{ p.name }}</b>
                    <span>{{ placeSub(p) }}</span>
                  </span>
                  <span v-if="p.distance != null" class="loc-opt-dist">{{ formatDistance(p.distance) }}</span>
                </button>
                <div v-if="pickerError" class="loc-empty err">{{ pickerError }}</div>
              </div>
              <div class="loc-picker-foot">
                <span class="tiny muted">地点由高德地图提供，仅保存所选名称</span>
                <button type="button" class="loc-link" @click="pickerOpen = false">收起</button>
              </div>
            </div>
            <div v-else-if="location" class="loc-box">
              <span class="loc-pin"><AppIcon name="pin" :size="16" /></span>
              <span class="loc-name" :title="location">{{ location }}</span>
              <button type="button" class="loc-btn" @click="openPicker">重新定位</button>
              <button type="button" class="loc-del" aria-label="移除定位" @click="removeLocation">
                <AppIcon name="close" :size="13" />
              </button>
            </div>
            <button v-else type="button" class="loc-add" @click="openPicker">
              <AppIcon name="pin" :size="16" />
              <span class="loc-add-title">添加定位</span>
              <span class="loc-add-sub">选择附近地点，可搜索</span>
            </button>
          </div>

          <div class="block">
            <div class="row between">
              <span class="block-label" style="margin: 0">照片（选填）</span>
              <span class="tiny muted">{{ photos.length }} / 3 张 · JPG / PNG / WebP，单张 ≤ 5MB</span>
            </div>
            <div class="photo-row">
              <div v-for="(url, i) in photos" :key="url" class="photo-thumb">
                <img :src="url" alt="打卡照片" />
                <button type="button" class="photo-del" aria-label="移除照片" @click="removePhoto(i)">
                  <AppIcon name="close" :size="12" />
                </button>
              </div>
              <button v-if="photos.length < 3" type="button" class="photo-add" :disabled="uploading" @click="triggerPick">
                <AppIcon :name="uploading ? 'clock' : 'plus'" :size="18" />
                <span>{{ uploading ? '上传中…' : '添加照片' }}</span>
              </button>
              <input ref="fileInput" class="sr-only" type="file" accept="image/jpeg,image/png,image/webp" multiple @change="onFilesPicked" />
            </div>
          </div>

          <div v-if="!isMakeup" class="switch-row">
            <div class="col">
              <b class="switch-title">公开到首页</b>
              <span class="tiny muted">公开后展示：昵称头像、类型时长、动作、备注、照片与定位地点；可在「我的」全局关闭</span>
            </div>
            <button type="button" class="switch" :class="{ on: isPublic }" role="switch" :aria-checked="isPublic" @click="isPublic = !isPublic" />
          </div>

          <div v-else class="makeup-tip">
            <AppIcon name="bulb" :size="15" />
            <span>消耗 1 张补卡券（当前有 {{ makeupCards ?? 0 }} 张）；补卡计入累计与总时长，不计连续、不计成就，且不会公开到首页。</span>
          </div>

          <div v-if="error" class="form-error">{{ error }}</div>
          </div>

          <div class="sheet-actions">
            <button type="button" class="btn btn-primary btn-lg btn-block" :disabled="submitting || uploading" @click="submit">
              <span v-if="submitting || uploading" class="spinner" aria-hidden="true" />
              {{ submitting ? '提交中…' : uploading ? '照片上传中…' : isMakeup ? '确认补卡' : '提交打卡' }}
            </button>
            <button type="button" class="btn btn-ghost btn-block" :disabled="submitting || uploading" @click="emit('close')">取消</button>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.overlay-enter-active,
.overlay-leave-active {
  transition: opacity 0.2s ease;
}

.overlay-enter-from,
.overlay-leave-to {
  opacity: 0;
}

/* 弹层三段式：头部固定 / 中间内容滚动 / 底部操作固定，提交按钮始终可见且不遮挡输入区 */
.checkin-sheet {
  display: flex;
  flex-direction: column;
  gap: 0;
  overflow-y: hidden;
  max-height: min(90vh, 820px);
}

.checkin-sheet .sheet-head {
  flex: none;
  margin-bottom: 10px;
}

.sheet-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 2px 2px 6px;
  margin: 0 -2px;
}

.checkin-sheet textarea.field {
  min-height: 58px;
}

.photo-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

/* 定位（选填）：未定位时是一行虚线添加按钮；已定位时显示地点名 + 重新定位 + 移除 */
.loc-add {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 42px;
  padding: 8px 12px;
  border-radius: 12px;
  border: 1.5px dashed var(--line-2);
  background: var(--bg-2);
  color: var(--ink-2);
  font-size: 13px;
  font-weight: 600;
  text-align: left;
  transition: all 0.15s ease;
}

.loc-add:hover:not(:disabled) {
  border-color: var(--brand);
  color: var(--brand);
  background: var(--brand-soft);
}

.loc-add:disabled {
  opacity: 0.7;
}

.loc-add-title {
  flex: none;
}

.loc-add-sub {
  margin-left: auto;
  font-size: 11.5px;
  font-weight: 400;
  color: var(--ink-3);
  white-space: nowrap;
}

.loc-add :deep(svg) {
  flex: none;
}

.loc-box {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 42px;
  padding: 6px 8px 6px 12px;
  border-radius: 12px;
  background: var(--brand-soft);
  border: 1px solid var(--brand-soft-2);
}

.loc-pin {
  display: inline-flex;
  color: var(--brand);
  flex: none;
}

.loc-name {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.loc-btn {
  flex: none;
  font-size: 12px;
  font-weight: 600;
  color: var(--brand);
  padding: 4px 6px;
  border-radius: 8px;
  white-space: nowrap;
}

.loc-btn:hover:not(:disabled) {
  background: var(--brand-soft-2);
}

.loc-btn:disabled {
  opacity: 0.6;
}

.loc-del {
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: var(--ink-3);
  transition: all 0.15s ease;
}

.loc-del:hover {
  background: #fff;
  color: var(--danger);
}

/* 地点选择器（类微信朋友圈“所在位置”）：搜索框 + 提示 + 可选地点列表 */
.loc-picker {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--bg-2);
}

.loc-search {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 38px;
  padding: 0 10px;
  border-radius: 10px;
  background: #fff;
  border: 1px solid var(--line-2);
}

.loc-search:focus-within {
  border-color: var(--brand);
  box-shadow: 0 0 0 3px var(--brand-soft);
}

.loc-search-ic {
  flex: none;
  color: var(--brand);
}

.loc-search-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: none;
  outline: none;
  background: transparent;
  font-size: 13px;
  color: var(--ink);
}

.loc-search-input::placeholder {
  color: var(--ink-3);
}

.loc-search-clear {
  flex: none;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--bg-3);
  color: var(--ink-3);
}

.loc-hint {
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--ink-3);
  padding: 0 2px;
}

.loc-list {
  max-height: 216px;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  border-radius: 10px;
  background: #fff;
  border: 1px solid var(--line);
}

.loc-list:empty {
  display: none;
}

.loc-opt {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 8px 10px;
  text-align: left;
  border-bottom: 1px solid var(--line);
  transition: background 0.12s ease;
}

.loc-opt:last-child {
  border-bottom: 0;
}

.loc-opt:hover,
.loc-opt:active {
  background: var(--brand-soft);
}

.loc-opt-ic {
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--bg-2);
  color: var(--brand);
}

.loc-opt.custom .loc-opt-ic {
  background: var(--brand-soft);
  color: var(--brand);
}

.loc-opt-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.loc-opt-main b {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.loc-opt-main span {
  font-size: 11.5px;
  color: var(--ink-3);
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.loc-opt-dist {
  flex: none;
  font-size: 11.5px;
  color: var(--ink-3);
  white-space: nowrap;
}

.loc-empty {
  padding: 10px;
  font-size: 12px;
  color: var(--ink-3);
  text-align: center;
  line-height: 1.5;
}

.loc-empty.err {
  color: var(--danger);
}

.loc-picker-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 2px;
}

.loc-link {
  flex: none;
  font-size: 12px;
  font-weight: 600;
  color: var(--brand);
  padding: 2px 4px;
  border-radius: 6px;
}

.loc-link:hover {
  color: var(--brand-dark);
}

.photo-thumb {
  position: relative;
  width: 68px;
  height: 68px;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid var(--line);
  background: var(--bg-3);
  flex: none;
}

.photo-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.photo-del {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: rgba(20, 20, 24, 0.66);
  color: #fff;
  display: grid;
  place-items: center;
  transition: background 0.15s ease;
}

.photo-del:hover {
  background: rgba(20, 20, 24, 0.86);
}

.photo-add {
  width: 68px;
  height: 68px;
  border-radius: 12px;
  border: 1.5px dashed var(--line-2);
  background: var(--bg-2);
  color: var(--ink-3);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  font-size: 10.5px;
  line-height: 1.2;
  flex: none;
  transition: all 0.15s ease;
}

.photo-add:hover:not(:disabled) {
  border-color: var(--brand);
  color: var(--brand);
  background: var(--brand-soft);
}

.photo-add:disabled {
  opacity: 0.6;
  cursor: wait;
}

.block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.block-label {
  font-size: 13px;
  font-weight: 700;
  color: var(--ink);
  margin-bottom: 2px;
}

.stepper {
  display: inline-flex;
  align-items: center;
  height: 38px;
  border: 1px solid var(--line-2);
  border-radius: 12px;
  overflow: hidden;
  background: #fff;
}

.stepper button {
  width: 38px;
  height: 100%;
  display: grid;
  place-items: center;
  color: var(--ink-2);
  background: var(--bg-2);
}

.stepper button:hover {
  background: var(--brand-soft);
  color: var(--brand);
}

.dur-input {
  width: 54px;
  height: 100%;
  border: none;
  outline: none;
  text-align: right;
  font-size: 15px;
  font-weight: 700;
  background: #fff;
  -moz-appearance: textfield;
}

.dur-input::-webkit-outer-spin-button,
.dur-input::-webkit-inner-spin-button,
.cal-input::-webkit-outer-spin-button,
.cal-input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.dur-unit {
  font-size: 12.5px;
  color: var(--ink-3);
  padding-right: 8px;
  padding-left: 2px;
}

.check-list {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line);
  border-radius: 12px;
  overflow: hidden;
}

.check-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 12px;
  text-align: left;
  border-bottom: 1px solid var(--line);
  transition: background 0.15s ease;
}

.check-row:last-child {
  border-bottom: 0;
}

.check-row:hover {
  background: var(--bg-2);
}

.check-box {
  width: 19px;
  height: 19px;
  border-radius: 6px;
  border: 1.5px solid #c9c9d3;
  display: grid;
  place-items: center;
  color: #fff;
  flex: none;
  transition: all 0.15s ease;
}

.check-box.on {
  background: var(--brand);
  border-color: var(--brand);
}

.type-custom-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
}

.type-custom-input {
  flex: 1;
  min-width: 0;
  height: 40px;
  font-size: 13px;
}

.check-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.check-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink);
}

.check-tip {
  font-size: 11px;
  line-height: 1.45;
  color: var(--ink-3);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.check-row:not(.on) .check-title {
  color: var(--ink-3);
}

.check-row:not(.on) .check-tip {
  opacity: 0.7;
}

.check-meta {
  margin-left: auto;
  font-size: 12px;
  color: var(--ink-3);
  white-space: nowrap;
}

.cal-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 12px;
  border-radius: 12px;
  background: var(--bg-2);
  border: 1px solid var(--line);
}

.cal-line .col {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.cal-input-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.cal-input {
  width: 74px;
  height: 34px;
  text-align: center;
  background: #fff;
  padding: 0 6px;
}

.over-limit {
  color: var(--danger);
  font-weight: 700;
}

.switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 8px 12px;
  border-radius: 12px;
  background: var(--bg-2);
  border: 1px solid var(--line);
}

.switch-row .col {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.switch-title {
  font-size: 13px;
  font-weight: 700;
}

.makeup-tip {
  display: flex;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--warn-soft);
  color: #8a5a00;
  font-size: 12.5px;
  line-height: 1.6;
}

.makeup-tip :deep(svg) {
  flex: none;
  margin-top: 2px;
  color: var(--warn);
}

.sheet-actions {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 0;
  padding: 10px 0 0;
  border-top: 1px solid var(--line);
  background: #fff;
}

@media (max-width: 640px) {
  .checkin-sheet .sheet-head {
    margin-bottom: 6px;
  }

  .sheet-scroll {
    gap: 8px;
    padding-bottom: 8px;
  }

  .check-row {
    padding: 6px 10px;
  }

  .check-title {
    font-size: 13px;
  }

  .photo-thumb,
  .photo-add {
    width: 58px;
    height: 58px;
  }

  .checkin-sheet textarea.field {
    min-height: 46px;
  }

  .switch-row {
    padding: 7px 10px;
  }

  .sheet-actions {
    padding-top: 8px;
    gap: 6px;
  }

  .sheet-actions .btn-lg {
    height: 42px;
  }

  .sheet-actions .btn-ghost {
    height: 34px;
  }
}

/* ---------- 常用运动快捷标签 ---------- */
.sport-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 10px;
}

.sport-label {
  flex: none;
  font-size: 11.5px;
  color: var(--ink-3);
  line-height: 28px;
  white-space: nowrap;
}

.sport-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.sport-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--bg-2);
  color: var(--ink-2);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  transition: border-color 0.15s ease, background 0.15s ease, color 0.15s ease;
}

.sport-chip small {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--ink-3);
}

.sport-chip:hover {
  border-color: var(--brand);
  color: var(--brand);
}

.sport-chip.active {
  border-color: var(--brand);
  background: var(--brand-soft);
  color: var(--brand-dark);
}

.sport-chip.active small {
  color: var(--brand-dark);
  opacity: 0.75;
}

/* ---------- 消耗参考 ---------- */
.cal-ref-toggle {
  align-self: flex-start;
  margin-top: 2px;
  font-size: 12px;
  font-weight: 600;
  color: var(--brand);
  padding: 2px 0;
}

.cal-ref-toggle:hover {
  color: var(--brand-dark);
  text-decoration: underline;
}

.cal-ref {
  margin-top: 6px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--bg-2);
  border: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.cal-ref-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 12px;
  color: var(--ink-2);
  line-height: 1.5;
}

.cal-ref-row b {
  font-weight: 600;
  color: var(--ink);
}

.cal-ref-note {
  margin: 2px 0 0;
  font-size: 11px;
  line-height: 1.55;
  color: var(--ink-3);
}

/* ---------- v4.3 动效 ---------- */
.est-cal {
  color: var(--ink-2);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.checkin-sheet .chip-brand {
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
}

.checkin-sheet .chip-brand:active {
  transform: scale(0.93);
}

.checkin-sheet .chip-brand.active {
  animation: chip-pop 0.26s cubic-bezier(0.2, 1.5, 0.4, 1);
}

@keyframes chip-pop {
  0% { transform: scale(1); }
  45% { transform: scale(1.08); }
  100% { transform: scale(1); }
}

.sport-chip:active {
  transform: scale(0.93);
}

.sport-chip.active {
  animation: chip-pop 0.26s cubic-bezier(0.2, 1.5, 0.4, 1);
}

.cal-ref {
  animation: ref-in 0.24s cubic-bezier(0.2, 0.8, 0.3, 1) both;
  transform-origin: top center;
}

@keyframes ref-in {
  from { opacity: 0; transform: translateY(-6px) scaleY(0.94); }
  to { opacity: 1; transform: translateY(0) scaleY(1); }
}

.type-custom-row {
  animation: ref-in 0.22s ease both;
}

.photo-thumb {
  animation: thumb-in 0.3s cubic-bezier(0.2, 1.3, 0.4, 1) both;
}

@keyframes thumb-in {
  from { opacity: 0; transform: scale(0.78); }
  to { opacity: 1; transform: scale(1); }
}

.loc-box {
  animation: loc-in 0.3s cubic-bezier(0.2, 0.9, 0.3, 1) both;
}

.loc-pin {
  animation: pin-drop 0.42s cubic-bezier(0.2, 1.5, 0.4, 1) both;
}

@keyframes loc-in {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
}

@keyframes pin-drop {
  0% { opacity: 0; transform: translateY(-10px) scale(0.7); }
  60% { opacity: 1; transform: translateY(1px) scale(1.08); }
  100% { transform: translateY(0) scale(1); }
}

.sheet-actions .btn .spinner {
  margin-right: 6px;
}

/* ---------- v5.0 多项运动 ---------- */
.ex-total {
  color: var(--ink);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.ex-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ex-row {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 10px 9px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: var(--bg-2);
  animation: ex-in 0.26s cubic-bezier(0.2, 1.1, 0.4, 1) both;
}

@keyframes ex-in {
  from {
    opacity: 0;
    transform: translateY(-6px) scale(0.98);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.ex-row-head {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.ex-idx {
  flex: none;
  width: 22px;
  height: 22px;
  margin-top: 2px;
  border-radius: 50%;
  background: var(--brand);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  display: grid;
  place-items: center;
  font-variant-numeric: tabular-nums;
}

.ex-types {
  flex: 1;
  min-width: 0;
  gap: 6px;
}

.ex-type-chip {
  height: 28px;
  padding: 0 11px;
  font-size: 12.5px;
}

.ex-del {
  flex: none;
  width: 28px;
  height: 28px;
  margin-left: auto;
  border-radius: 8px;
  display: grid;
  place-items: center;
  color: var(--ink-3);
  background: transparent;
  transition: background 0.15s ease, color 0.15s ease;
}

.ex-del:hover {
  background: #ffe9e9;
  color: var(--danger, #e01f3f);
}

.ex-dur-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-left: 30px;
}

.ex-add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  align-self: stretch;
  height: 36px;
  margin-top: 2px;
  border-radius: 12px;
  border: 1px dashed #ffb9ae;
  background: #fff8f6;
  color: var(--brand-dark);
  font-size: 13px;
  font-weight: 600;
  transition: background 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
}

.ex-add small {
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-3);
}

.ex-add:hover:not(:disabled) {
  background: var(--brand-soft);
  border-color: var(--brand);
}

.ex-add:active:not(:disabled) {
  transform: scale(0.985);
}

.ex-add:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.ex-row .type-custom-row {
  padding-left: 30px;
}

@media (max-width: 360px) {
  .ex-type-chip {
    padding: 0 9px;
    font-size: 12px;
  }
}
</style>
