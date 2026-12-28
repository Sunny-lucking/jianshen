import { diffDays, monthOf, monthRange, nowIso, weekRange } from './date.js';
import { newId } from './ids.js';

export const TYPES = ['strength', 'cardio', 'stretch', 'other'];
export const TYPE_LABEL = { strength: '力量', cardio: '有氧', stretch: '拉伸', other: '其他' };
/** 消耗估算系数 kcal/分钟：力量 6 / 有氧 8 / 拉伸 3 / 其他 5 */
export const TYPE_FACTOR = { strength: 6, cardio: 8, stretch: 3, other: 5 };

export const GOALS = [
  { code: 'lose_fat', label: '减脂' },
  { code: 'muscle_gain', label: '增肌' },
  { code: 'keep_fit', label: '保持' },
  { code: 'endurance', label: '耐力' },
];

export function goalLabel(code) {
  return GOALS.find((g) => g.code === code)?.label || '保持';
}

export function estimateCalories(type, minutes) {
  return Math.round(Math.max(0, Number(minutes) || 0) * (TYPE_FACTOR[type] || 5));
}

/** 计划项的展示文案：优先时长，其次「次数 × 组数」 */
export function itemMeta(item) {
  const d = Number(item.duration_min ?? item.durationMin ?? 0);
  const sets = Number(item.sets ?? 0);
  const reps = Number(item.reps ?? 0);
  const unit = item.reps_unit ?? item.repsUnit ?? '次';
  if (d > 0) return `${d} 分钟`;
  if (sets > 0) return `${reps || 0} ${unit || '次'} × ${sets} 组`;
  if (reps > 0) return `${reps} ${unit || '次'}`;
  return '按计划完成';
}

/** 计划项的预计时长（分钟）：时长型直接取值；次数/秒数型按 3 秒/次 粗略折算 */
export function estimateItemMinutes(item) {
  const d = Number(item.duration_min ?? item.durationMin ?? 0);
  if (d > 0) return d;
  const sets = Number(item.sets ?? 0);
  const reps = Number(item.reps ?? 0);
  const unit = item.reps_unit ?? item.repsUnit ?? '次';
  if (!sets || !reps) return 0;
  if (unit === '秒') return Math.max(1, Math.round((sets * reps) / 60));
  if (unit === '分钟') return sets * reps;
  return Math.max(1, Math.round((sets * reps * 3) / 60));
}

/**
 * 展示用当前连续：
 * 最近正式打卡日为今天或昨天 → 返回 current_streak；否则已断签返回 0
 */
export function computeValidStreak(stats, today) {
  if (!stats) return 0;
  const last = stats.last_checkin_date ?? stats.lastCheckinDate ?? null;
  const cur = Number(stats.current_streak ?? stats.currentStreak ?? 0);
  if (!last || cur <= 0) return 0;
  const diff = diffDays(String(last), today);
  return diff === 0 || diff === 1 ? cur : 0;
}

/** 成就分类（顺序即成就墙展示顺序） */
export const BADGE_CATEGORIES = [
  { key: 'total', label: '累计打卡' },
  { key: 'streak', label: '连续打卡' },
  { key: 'minutes', label: '训练时长' },
  { key: 'period', label: '周期坚持' },
  { key: 'type', label: '训练类型' },
  { key: 'habit', label: '习惯时刻' },
  { key: 'photo', label: '影像记录' },
  { key: 'location', label: '足迹打卡' },
  { key: 'notes', label: '记录达人' },
  { key: 'variety', label: '多面手' },
];

/**
 * 成就徽章（共 100 枚；按分类顺序排列，即成就墙展示顺序）
 * - 原有 13 枚的 code / title / desc / metric / target 保持不变（老用户已解锁记录继续有效）
 * - 新增徽章围绕：更高累计与连续里程碑、训练时长、月度/周度、分类型次数、早起/周末、照片、定位、备注、多面手
 */
function buildBadges() {
  const list = [];
  const add = (b) => list.push(b);

  // 1) 累计打卡（18 枚：首次打卡 + total 17 个档位）
  add({ code: 'first_checkin', title: '首次打卡', desc: '完成第一次正式打卡', metric: 'total', target: 1, category: 'total', icon: 'trophy' });
  for (const n of [3, 5, 7, 10, 14, 20, 30, 50, 60, 75, 100, 150, 200, 300, 365, 500, 1000]) {
    add({ code: `total_${n}`, title: `累计 ${n} 天`, desc: `累计正式打卡 ${n} 天`, metric: 'total', target: n, category: 'total', icon: 'trophy' });
  }

  // 2) 连续打卡（14 枚）
  for (const n of [2, 3, 5, 7, 14, 21, 30, 50, 60, 100, 150, 200, 365, 500]) {
    add({ code: `streak_${n}`, title: `连续 ${n} 天`, desc: `连续打卡 ${n} 天`, metric: 'streak', target: n, category: 'streak', icon: 'flame' });
  }

  // 3) 训练时长（11 枚：正式打卡累计时长，分钟）
  const minuteTiers = [
    [30, '30 分钟'],
    [60, '1 小时'],
    [180, '3 小时'],
    [300, '5 小时'],
    [600, '10 小时'],
    [1200, '20 小时'],
    [1800, '30 小时'],
    [3000, '50 小时'],
    [6000, '100 小时'],
    [12000, '200 小时'],
    [30000, '500 小时'],
  ];
  for (const [n, label] of minuteTiers) {
    add({ code: `minutes_${n}`, title: `训练 ${label}`, desc: `正式打卡累计训练 ${label}`, metric: 'minutes', target: n, category: 'minutes', icon: 'clock' });
  }

  // 4) 周期坚持（7 枚：周 3 / 5 / 7 + 月 10 / 15 / 20 / 25）
  add({ code: 'week_3', title: '本周 3 练', desc: '同一个自然周内完成 3 次正式打卡', metric: 'week', target: 3, category: 'period', icon: 'calendar' });
  add({ code: 'week_5', title: '本周 5 练', desc: '同一个自然周内完成 5 次正式打卡', metric: 'week', target: 5, category: 'period', icon: 'calendar' });
  add({ code: 'week_7', title: '一周全勤', desc: '同一个自然周内 7 天都有正式打卡', metric: 'week', target: 7, category: 'period', icon: 'calendar' });
  for (const n of [10, 15, 20, 25]) {
    add({ code: `month_${n}`, title: `本月 ${n} 练`, desc: `同一个自然月内完成 ${n} 次正式打卡`, metric: 'month', target: n, category: 'period', icon: 'calendar' });
  }

  // 5) 训练类型（16 枚：力量 4 + 有氧 4 + 拉伸 4 + 其他 4）
  const typeTiers = [
    { type: 'strength', label: '力量', descLabel: '力量训练', icon: 'flame', targets: [10, 25, 50, 100] },
    { type: 'cardio', label: '有氧', descLabel: '有氧训练', icon: 'heart', targets: [10, 25, 50, 100] },
    { type: 'stretch', label: '拉伸', descLabel: '拉伸训练', icon: 'spark', targets: [5, 10, 25, 50] },
    { type: 'other', label: '其他', descLabel: '其他类型', icon: 'play', targets: [3, 10, 25, 50] },
  ];
  for (const t of typeTiers) {
    for (const n of t.targets) {
      add({ code: `${t.type}_${n}`, title: `${t.label} ${n} 次`, desc: `${t.descLabel}正式打卡累计 ${n} 次`, metric: t.type, target: n, category: 'type', icon: t.icon });
    }
  }

  // 6) 习惯时刻（11 枚：早起 6 + 周末 5）
  add({ code: 'early_bird', title: '早起打卡', desc: '在早上 7 点前完成一次正式打卡', metric: 'early', target: 1, category: 'habit', icon: 'clock' });
  for (const n of [5, 10, 25, 50, 100]) {
    add({ code: `early_${n}`, title: `早起 ${n} 次`, desc: `在早上 7 点前完成 ${n} 次正式打卡`, metric: 'early', target: n, category: 'habit', icon: 'clock' });
  }
  add({ code: 'weekend_5', title: '周末也不落', desc: '周六 / 周日累计正式打卡 5 天', metric: 'weekend', target: 5, category: 'habit', icon: 'flag' });
  for (const n of [10, 20, 30, 50]) {
    add({ code: `weekend_${n}`, title: `周末 ${n} 天`, desc: `周六 / 周日累计正式打卡 ${n} 天`, metric: 'weekend', target: n, category: 'habit', icon: 'flag' });
  }

  // 7) 影像记录（8 枚：带照片的正式打卡次数）
  const photoTiers = [
    [1, '初次留影', '第一次带着照片完成正式打卡'],
    [3, '影像新秀', '累计 3 次正式打卡带了照片'],
    [5, '影像达人', '累计 5 次正式打卡带了照片'],
    [10, '影像记录', '累计 10 次正式打卡带了照片'],
    [20, '影像收藏', '累计 20 次正式打卡带了照片'],
    [30, '影像大师', '累计 30 次正式打卡带了照片'],
    [50, '影像名家', '累计 50 次正式打卡带了照片'],
    [100, '影像传奇', '累计 100 次正式打卡带了照片'],
  ];
  for (const [n, title, desc] of photoTiers) {
    add({ code: `photo_${n}`, title, desc, metric: 'photo', target: n, category: 'photo', icon: 'image' });
  }

  // 8) 足迹打卡（7 枚：带定位的正式打卡次数）
  const locTiers = [
    [1, '足迹起点', '第一次带着定位完成正式打卡'],
    [3, '城市探索', '累计 3 次正式打卡带了定位'],
    [5, '足迹打卡', '累计 5 次正式打卡带了定位'],
    [10, '打卡地图', '累计 10 次正式打卡带了定位'],
    [20, '行走记录', '累计 20 次正式打卡带了定位'],
    [30, '足迹遍城', '累计 30 次正式打卡带了定位'],
    [50, '足迹达人', '累计 50 次正式打卡带了定位'],
  ];
  for (const [n, title, desc] of locTiers) {
    add({ code: `location_${n}`, title, desc, metric: 'location', target: n, category: 'location', icon: 'pin' });
  }

  // 9) 记录达人（5 枚：带备注的正式打卡次数）
  const noteTiers = [
    [1, '第一句感受', '第一次带着备注完成正式打卡'],
    [5, '记录心情', '累计 5 次正式打卡写了备注'],
    [10, '训练日记', '累计 10 次正式打卡写了备注'],
    [25, '复盘达人', '累计 25 次正式打卡写了备注'],
    [50, '笔耕不辍', '累计 50 次正式打卡写了备注'],
  ];
  for (const [n, title, desc] of noteTiers) {
    add({ code: `notes_${n}`, title, desc, metric: 'notes', target: n, category: 'notes', icon: 'edit' });
  }

  // 10) 多面手（3 枚：尝试过的训练类型数量）
  add({ code: 'variety_2', title: '初尝多样', desc: '尝试过 2 种不同的训练类型', metric: 'variety', target: 2, category: 'variety', icon: 'sparkles' });
  add({ code: 'variety_3', title: '三项全能', desc: '尝试过 3 种不同的训练类型', metric: 'variety', target: 3, category: 'variety', icon: 'sparkles' });
  add({ code: 'variety_4', title: '四项全能', desc: '力量、有氧、拉伸、其他 4 种训练类型都打卡过', metric: 'variety', target: 4, category: 'variety', icon: 'sparkles' });

  return list;
}

export const BADGES = buildBadges();

/**
 * 按打卡记录全量重算统计缓存（打卡 / 撤销 / 补卡后调用）
 * - total_days：正式打卡天数；makeup_days：补卡天数；total_minutes：全部记录时长
 * - current_streak：截至最近正式打卡日的连续天数（展示时再按今天/昨天判断是否有效）
 * - longest_streak：历史最长连续（只算正式打卡）
 */
export async function recomputeStats(conn, userId) {
  const [rows] = await conn.query(
    'SELECT checkin_date, is_makeup, duration_min FROM fit_checkins WHERE user_id = ? ORDER BY checkin_date ASC',
    [userId],
  );

  let totalDays = 0;
  let makeupDays = 0;
  let totalMinutes = 0;
  const formal = [];
  for (const r of rows) {
    totalMinutes += Number(r.duration_min) || 0;
    if (Number(r.is_makeup) === 1) {
      makeupDays += 1;
    } else {
      totalDays += 1;
      formal.push(String(r.checkin_date));
    }
  }

  let longest = 0;
  let run = 0;
  let prev = null;
  for (const d of formal) {
    run = prev && diffDays(prev, d) === 1 ? run + 1 : 1;
    if (run > longest) longest = run;
    prev = d;
  }
  const current = formal.length ? run : 0;
  const last = formal.length ? formal[formal.length - 1] : null;

  await conn.query(
    `INSERT INTO fit_user_stats
       (user_id, current_streak, longest_streak, total_days, makeup_days, total_minutes, last_checkin_date, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       current_streak = VALUES(current_streak),
       longest_streak = VALUES(longest_streak),
       total_days = VALUES(total_days),
       makeup_days = VALUES(makeup_days),
       total_minutes = VALUES(total_minutes),
       last_checkin_date = VALUES(last_checkin_date),
       updated_at = VALUES(updated_at)`,
    [userId, current, longest, totalDays, makeupDays, totalMinutes, last, nowIso()],
  );

  return {
    current_streak: current,
    longest_streak: longest,
    total_days: totalDays,
    makeup_days: makeupDays,
    total_minutes: totalMinutes,
    last_checkin_date: last,
  };
}

/**
 * 徽章进度指标（全部徽章的 current 值；只在正式打卡 is_makeup = 0 的记录里统计）
 * - streak：有效连续（按今天/昨天判断）；total：累计正式打卡天数；minutes：累计正式打卡时长（分钟）
 * - week / month：本自然周 / 本自然月正式打卡次数；weekend：周六 / 周日累计天数
 * - early：早上 7 点前打卡次数（created_at 为 UTC ISO，北京时间 00:00–06:59 对应 UTC 小时 16–22）
 * - photo / location / notes：带照片 / 带定位 / 带备注的正式打卡次数
 * - strength / cardio / stretch / other：各训练类型次数；variety：打卡过的不同训练类型数（2–4）
 */
export async function computeBadgeValues(conn, userId, stats, today) {
  const week = weekRange(today);
  const month = monthRange(monthOf(today));
  const [rows] = await conn.query(
    `SELECT
       COALESCE(SUM(CASE WHEN checkin_date BETWEEN ? AND ? THEN 1 ELSE 0 END), 0) AS week_cnt,
       COALESCE(SUM(CASE WHEN checkin_date BETWEEN ? AND ? THEN 1 ELSE 0 END), 0) AS month_cnt,
       COALESCE(SUM(CASE WHEN photos IS NOT NULL AND JSON_LENGTH(photos) > 0 THEN 1 ELSE 0 END), 0) AS photo_cnt,
       COALESCE(SUM(CASE WHEN location <> '' THEN 1 ELSE 0 END), 0) AS loc_cnt,
       COALESCE(SUM(CASE WHEN SUBSTRING(created_at, 12, 2) IN ('16','17','18','19','20','21','22') THEN 1 ELSE 0 END), 0) AS early_cnt,
       COALESCE(SUM(CASE WHEN DAYOFWEEK(checkin_date) IN (1, 7) THEN 1 ELSE 0 END), 0) AS weekend_cnt,
       COALESCE(SUM(duration_min), 0) AS minutes_cnt,
       COALESCE(SUM(CASE WHEN note <> '' THEN 1 ELSE 0 END), 0) AS notes_cnt
     FROM fit_checkins
    WHERE user_id = ? AND is_makeup = 0`,
    [week.start, week.end, month.start, month.end, userId],
  );
  const e = rows[0] || {};

  // 训练类型次数 & 多面手（v5.0 多项运动：一次打卡里的每项运动都计入对应类型；老记录按单个 type 计）
  const [typeRows] = await conn.query(
    'SELECT type, exercises FROM fit_checkins WHERE user_id = ? AND is_makeup = 0',
    [userId],
  );
  const typeCounts = { strength: 0, cardio: 0, stretch: 0, other: 0 };
  const typeSet = new Set();
  for (const r of typeRows) {
    let list = null;
    if (r.exercises) {
      try {
        const parsed = typeof r.exercises === 'string' ? JSON.parse(r.exercises) : r.exercises;
        if (Array.isArray(parsed) && parsed.length) list = parsed;
      } catch {
        list = null;
      }
    }
    if (list) {
      for (const ex of list) {
        const t = ['strength', 'cardio', 'stretch', 'other'].includes(ex?.type) ? ex.type : 'other';
        typeCounts[t] += 1;
        typeSet.add(t);
      }
    } else {
      const t = ['strength', 'cardio', 'stretch', 'other'].includes(r.type) ? r.type : 'other';
      typeCounts[t] += 1;
      typeSet.add(t);
    }
  }

  return {
    streak: computeValidStreak(stats, today),
    total: Number(stats.total_days ?? stats.totalDays) || 0,
    week: Number(e.week_cnt) || 0,
    month: Number(e.month_cnt) || 0,
    photo: Number(e.photo_cnt) || 0,
    location: Number(e.loc_cnt) || 0,
    early: Number(e.early_cnt) || 0,
    weekend: Number(e.weekend_cnt) || 0,
    minutes: Number(e.minutes_cnt) || 0,
    notes: Number(e.notes_cnt) || 0,
    strength: typeCounts.strength,
    cardio: typeCounts.cardio,
    stretch: typeCounts.stretch,
    other: typeCounts.other,
    variety: typeSet.size,
  };
}

/**
 * 发放新达成的徽章：返回本次新解锁的徽章（已解锁的不重复发放）
 * - 正式打卡后调用；打开成就墙（GET /achievements）时也会调用一次做「懒补发」，让老用户升级后立刻看到已达成的新徽章
 */
export async function unlockAchievements(conn, userId, stats, today) {
  const [haveRows] = await conn.query('SELECT badge_code FROM fit_achievements WHERE user_id = ?', [userId]);
  const have = new Set(haveRows.map((r) => r.badge_code));
  const values = await computeBadgeValues(conn, userId, stats, today);
  const unlocked = [];
  for (const b of BADGES) {
    if (have.has(b.code)) continue;
    if ((values[b.metric] || 0) < b.target) continue;
    const [res] = await conn.query(
      'INSERT IGNORE INTO fit_achievements (id, user_id, badge_code, unlocked_at) VALUES (?, ?, ?, ?)',
      [newId('fita'), userId, b.code, nowIso()],
    );
    if (res.affectedRows > 0) unlocked.push({ code: b.code, title: b.title, desc: b.desc, category: b.category, icon: b.icon });
  }
  return unlocked;
}
