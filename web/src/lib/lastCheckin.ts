import type { TrainingType } from '@/types';

/** 一项运动（本地记忆与弹层预填用）：类型 + 「其他」自定义名称 + 时长（分钟） */
export interface LastExercise {
  type: TrainingType;
  typeCustom?: string;
  durationMin: number;
}

/**
 * 上次打卡记录的本地记忆：用于打卡弹层的默认预填（类型/多项目/时长）与首页「快速打卡」。
 * v5.0 起支持多项运动：exercises 为运动列表（1–6 项，合计 1–600 分钟）；
 * 老版本只存了 type/durationMin/typeCustom，读取时自动补成单项 exercises。
 */
export interface LastCheckin {
  type: TrainingType;
  durationMin: number;
  /** 上次选「其他」时填写的自定义项目名称（如 游泳），其它情况为空串（多项时为第一项） */
  typeCustom?: string;
  exercises: LastExercise[];
}

const KEY = 'fit:lastCheckin';
const TYPES: TrainingType[] = ['strength', 'cardio', 'stretch', 'other'];
const MAX_ITEMS = 6;

function normalizeCustom(type: TrainingType, raw: unknown): string {
  return type === 'other' && typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, 12) : '';
}

/** 规整运动列表：每项类型合法、时长 1–600、1–6 项、合计 ≤ 600；不合法返回 null */
export function normalizeExercises(input: unknown): LastExercise[] | null {
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_ITEMS) return null;
  const list: LastExercise[] = [];
  let total = 0;
  for (const raw of input) {
    const item = raw as Partial<LastExercise> | null;
    const type = item?.type as TrainingType;
    if (!TYPES.includes(type)) return null;
    const durationMin = Math.round(Number(item?.durationMin));
    if (!Number.isFinite(durationMin) || durationMin < 1 || durationMin > 600) return null;
    total += durationMin;
    list.push({ type, typeCustom: normalizeCustom(type, item?.typeCustom), durationMin });
  }
  if (total < 1 || total > 600) return null;
  return list;
}

export function getLastCheckin(): LastCheckin | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<LastCheckin> & { exercises?: unknown };
    // 新格式：带 exercises 数组
    const list = normalizeExercises(v.exercises);
    if (list) {
      const total = list.reduce((s, e) => s + e.durationMin, 0);
      return { type: list[0].type, durationMin: total, typeCustom: list[0].typeCustom || '', exercises: list };
    }
    // 老格式：单个 type + durationMin（没有 exercises）→ 自动补成单项
    if (!TYPES.includes(v.type as TrainingType)) return null;
    const durationMin = Math.round(Number(v.durationMin));
    if (!Number.isFinite(durationMin) || durationMin < 1 || durationMin > 600) return null;
    const type = v.type as TrainingType;
    const typeCustom = normalizeCustom(type, v.typeCustom);
    return { type, durationMin, typeCustom, exercises: [{ type, typeCustom, durationMin }] };
  } catch {
    return null;
  }
}

export function saveLastCheckin(v: LastCheckin | { type: TrainingType; durationMin: number; typeCustom?: string; exercises?: unknown }): void {
  try {
    const list = normalizeExercises(v.exercises) || null;
    let exercises = list;
    if (!exercises) {
      // 兼容只传 type / durationMin 的调用方
      const first = normalizeExercises([{ type: v.type, typeCustom: v.typeCustom, durationMin: v.durationMin }]);
      if (!first) return;
      exercises = first;
    }
    const total = exercises.reduce((s, e) => s + e.durationMin, 0);
    const first = exercises[0];
    localStorage.setItem(KEY, JSON.stringify({ type: first.type, typeCustom: first.typeCustom || '', durationMin: total, exercises }));
  } catch {
    /* 隐私模式等拿不到 localStorage，忽略 */
  }
}
