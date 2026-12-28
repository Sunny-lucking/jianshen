import { TYPES, TYPE_LABEL, TYPE_FACTOR } from './calc.js';

/** 一次打卡最多可添加的运动项目数 */
export const MAX_EXERCISES = 6;

/** 「其他」类型的自定义名称：去控制字符、压空白、≤12 字；空串表示仍用默认「其他」 */
export function sanitizeTypeCustom(input) {
  if (typeof input !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return input
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 12);
}

/** 单个运动项目的展示名：type=other 且填了自定义名称时用它，否则用内置中文名 */
export function typeLabelOf(type, typeCustom) {
  if (type === 'other' && typeCustom) return typeCustom;
  return TYPE_LABEL[type] || '其他';
}

function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }
  return value;
}

/**
 * 从 fit_checkins 行还原运动项目列表（v5.0 多项运动）：
 * - 新记录：读 exercises JSON 数组 [{ type, typeCustom, durationMin }]
 * - 老记录（exercises 为 NULL / 空）：回退为单个项目（type / type_custom / duration_min）
 * 返回统一结构 [{ type, typeCustom, typeLabel, durationMin }]
 */
export function exerciseListFromRow(row) {
  const raw = parseJson(row?.exercises, null);
  if (Array.isArray(raw) && raw.length) {
    const list = [];
    for (const e of raw.slice(0, MAX_EXERCISES)) {
      const type = TYPES.includes(e?.type) ? e.type : 'other';
      const typeCustom = type === 'other' ? sanitizeTypeCustom(e?.typeCustom ?? e?.type_custom) : '';
      const durationMin = Math.max(1, Math.min(600, Math.round(Number(e?.durationMin ?? e?.duration_min) || 0)));
      if (!Number.isFinite(durationMin) || durationMin < 1) continue;
      list.push({ type, typeCustom, typeLabel: typeLabelOf(type, typeCustom), durationMin });
    }
    if (list.length) return list;
  }
  const type = TYPES.includes(row?.type) ? row.type : 'other';
  const typeCustom = type === 'other' ? sanitizeTypeCustom(row?.type_custom) : '';
  return [{ type, typeCustom, typeLabel: typeLabelOf(type, typeCustom), durationMin: Math.max(1, Math.round(Number(row?.duration_min) || 1)) }];
}

/** 汇总展示名：单个项目用其名称；多项运动用「有氧 等 2 项」 */
export function summaryTypeLabel(list) {
  if (!list || !list.length) return '其他';
  return list.length > 1 ? `${list[0].typeLabel} 等 ${list.length} 项` : list[0].typeLabel;
}

/**
 * 校验并规整 POST /checkins 提交的 exercises
 * 返回 { ok: true, list, total } 或 { ok: false, error }
 */
export function sanitizeSubmittedExercises(input) {
  if (!Array.isArray(input) || input.length < 1) return { ok: false, error: '请至少添加一项运动' };
  if (input.length > MAX_EXERCISES) return { ok: false, error: `一次打卡最多添加 ${MAX_EXERCISES} 项运动` };
  const list = [];
  let total = 0;
  for (const raw of input) {
    const type = String(raw?.type || '');
    if (!TYPES.includes(type)) return { ok: false, error: '请选择训练类型（力量 / 有氧 / 拉伸 / 其他）' };
    const typeCustom = type === 'other' ? sanitizeTypeCustom(raw?.typeCustom) : '';
    const durationMin = Math.round(Number(raw?.durationMin));
    if (!Number.isFinite(durationMin) || durationMin < 1 || durationMin > 600) {
      return { ok: false, error: '每项运动时长需为 1–600 分钟' };
    }
    total += durationMin;
    list.push({ type, typeCustom, durationMin });
  }
  if (total < 1 || total > 600) return { ok: false, error: '多项运动合计时长需为 1–600 分钟' };
  return { ok: true, list, total };
}

/** 估算总消耗：每项时长 × 类型强度系数之和（四舍五入） */
export function estimateExercisesCalories(list) {
  return Math.round(list.reduce((s, e) => s + (TYPE_FACTOR[e.type] || 5) * e.durationMin, 0));
}
