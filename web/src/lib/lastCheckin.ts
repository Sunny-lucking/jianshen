import type { TrainingType } from '@/types';

/** 「上次打卡」的本地记忆：用于打卡弹层默认带入上次类型 / 时长，以及首页「按上次记录快速打卡」 */
export interface LastCheckin {
  type: TrainingType;
  durationMin: number;
  /** 上次选「其他」时填写的自定义项目名（如 游泳），其它类型为空 */
  typeCustom?: string;
}

const KEY = 'fit:lastCheckin';
const TYPES: TrainingType[] = ['strength', 'cardio', 'stretch', 'other'];

export function getLastCheckin(): LastCheckin | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<LastCheckin>;
    if (!v || !TYPES.includes(v.type as TrainingType)) return null;
    const durationMin = Math.round(Number(v.durationMin));
    if (!Number.isFinite(durationMin) || durationMin < 1 || durationMin > 600) return null;
    const typeCustom = v.type === 'other' && typeof v.typeCustom === 'string' ? v.typeCustom.replace(/\s+/g, ' ').trim().slice(0, 12) : '';
    return { type: v.type as TrainingType, durationMin, typeCustom };
  } catch {
    return null;
  }
}

export function saveLastCheckin(v: LastCheckin): void {
  try {
    const durationMin = Math.round(Number(v.durationMin));
    if (!TYPES.includes(v.type) || !Number.isFinite(durationMin) || durationMin < 1 || durationMin > 600) return;
    const typeCustom = v.type === 'other' && typeof v.typeCustom === 'string' ? v.typeCustom.replace(/\s+/g, ' ').trim().slice(0, 12) : '';
    localStorage.setItem(KEY, JSON.stringify({ type: v.type, durationMin, typeCustom }));
  } catch {
    /* 隐私模式等拿不到 localStorage：忽略 */
  }
}
