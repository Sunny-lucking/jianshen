import { Router } from 'express';
import { asyncRoute } from '../lib/async-route.js';
import { requireLogin } from '../lib/auth.js';
import { query } from '../mysql.js';
import { ensureUser } from '../lib/users.js';
import { computeValidStreak, goalLabel } from '../lib/calc.js';
import { addDays, BEIJING, dateInTz, nowIso, weekRange } from '../lib/date.js';

export const leaderboardApi = Router();

function userOf(row) {
  return {
    id: row.userId,
    name: row.name || '健身用户',
    avatar: row.avatar || null,
    avatarColor: row.avatarColor || '#ff2b4e',
  };
}

/**
 * 排行榜（需要登录）
 * board=week   周榜：本周一 00:00（北京时间）起正式打卡次数，相同比本周训练时长
 * board=streak 连续榜：当前连续天数（最近正式打卡日为今天或昨天），相同比最长连续；断签不上榜
 * board=total  总榜：累计正式打卡天数，相同比累计正式打卡总时长
 * board=goal   同目标榜：和「我」健身目标相同的用户的本周榜（v2.1）
 * board=rookie 新星榜：注册 30 天内的用户累计正式打卡天数（v2.1）
 * 只统计正式打卡（is_makeup=0）；补卡不上榜；并列同名次、下一名跳号；me.percent = 超过同榜多少比例的人
 */
leaderboardApi.get(
  '/leaderboard',
  requireLogin,
  asyncRoute(async (req, res) => {
    const { profile } = await ensureUser(req.user);
    const board = String(req.query.board || 'week');
    if (!['week', 'streak', 'total', 'goal', 'rookie'].includes(board)) {
      return res.status(400).json({ error: '榜单类型只能是 week / streak / total / goal / rookie' });
    }
    const limit = Math.max(1, Math.min(100, Math.round(Number(req.query.limit || 50)) || 50));
    // 全站榜统一按北京时间切日 / 切周，不受个人时区影响
    const today = dateInTz(BEIJING);

    const [setting] = await query('SELECT leaderboard_visible FROM fit_user_settings WHERE user_id = ?', [req.user.id]);
    const myVisible = !setting || Number(setting.leaderboard_visible) === 1;

    let rows = [];
    let period = null;
    let unit = '';
    let secondaryUnit = '';
    // 同目标榜返回「我的目标」；新星榜返回「我是否还在注册 30 天内」，供前端给出说明与引导
    let goalMeta = null;
    let rookieMeta = null;

    if (board === 'week') {
      const { start, end } = weekRange(today);
      period = { start, end, label: '本周（北京时间）' };
      unit = '次';
      secondaryUnit = '分钟';
      const raw = await query(
        `SELECT c.user_id, u.name, u.avatar, u.avatar_color, COUNT(*) AS v, COALESCE(SUM(c.duration_min), 0) AS s
           FROM fit_checkins c
           JOIN users u ON u.id = c.user_id
           JOIN fit_user_settings st ON st.user_id = c.user_id AND st.leaderboard_visible = 1
          WHERE c.is_makeup = 0 AND c.checkin_date BETWEEN ? AND ?
          GROUP BY c.user_id, u.name, u.avatar, u.avatar_color
          ORDER BY v DESC, s DESC, c.user_id ASC`,
        [start, end],
      );
      rows = raw.map((x) => ({
        userId: x.user_id,
        name: x.name,
        avatar: x.avatar,
        avatarColor: x.avatar_color,
        value: Number(x.v),
        secondary: Number(x.s),
      }));
    } else if (board === 'streak') {
      period = { start: null, end: today, label: '截至今天（北京时间）' };
      unit = '天';
      secondaryUnit = '天';
      const raw = await query(
        `SELECT s.user_id, s.current_streak, s.longest_streak, s.last_checkin_date, u.name, u.avatar, u.avatar_color
           FROM fit_user_stats s
           JOIN users u ON u.id = s.user_id
           JOIN fit_user_settings st ON st.user_id = s.user_id AND st.leaderboard_visible = 1
          WHERE s.current_streak > 0 AND s.last_checkin_date >= ?`,
        [addDays(today, -1)],
      );
      rows = raw
        .map((x) => ({
          userId: x.user_id,
          name: x.name,
          avatar: x.avatar,
          avatarColor: x.avatar_color,
          value: computeValidStreak({ current_streak: Number(x.current_streak), last_checkin_date: String(x.last_checkin_date) }, today),
          secondary: Number(x.longest_streak),
        }))
        .filter((x) => x.value > 0)
        .sort((a, b) => b.value - a.value || b.secondary - a.secondary || a.userId.localeCompare(b.userId));
    } else if (board === 'goal') {
      // 同目标榜：按「我」的健身目标和本周边界，只看目标相同的用户（榜单里都是同路人，更有可比性）
      const myGoal = profile?.goal || 'keep_fit';
      const { start, end } = weekRange(today);
      goalMeta = { code: myGoal, label: goalLabel(myGoal) };
      period = { start, end, label: `同目标「${goalLabel(myGoal)}」本周（北京时间）` };
      unit = '次';
      secondaryUnit = '分钟';
      const raw = await query(
        `SELECT c.user_id, u.name, u.avatar, u.avatar_color, COUNT(*) AS v, COALESCE(SUM(c.duration_min), 0) AS s
           FROM fit_checkins c
           JOIN users u ON u.id = c.user_id
           JOIN fit_user_settings st ON st.user_id = c.user_id AND st.leaderboard_visible = 1
           JOIN fit_user_profiles p ON p.user_id = c.user_id AND p.goal = ?
          WHERE c.is_makeup = 0 AND c.checkin_date BETWEEN ? AND ?
          GROUP BY c.user_id, u.name, u.avatar, u.avatar_color
          ORDER BY v DESC, s DESC, c.user_id ASC`,
        [myGoal, start, end],
      );
      rows = raw.map((x) => ({
        userId: x.user_id,
        name: x.name,
        avatar: x.avatar,
        avatarColor: x.avatar_color,
        value: Number(x.v),
        secondary: Number(x.s),
      }));
    } else if (board === 'rookie') {
      // 新星榜：注册 30 天内（主站 users.created_at）的用户累计正式打卡天数，给新用户一个能上榜的榜
      const since = addDays(today, -30);
      period = { start: since, end: today, label: '新星榜 · 注册 30 天内累计（北京时间）' };
      const [meUser] = await query('SELECT created_at FROM users WHERE id = ?', [req.user.id]);
      const myCreatedAt = meUser && meUser.created_at ? String(meUser.created_at) : '';
      rookieMeta = {
        eligible: Boolean(myCreatedAt) && myCreatedAt.slice(0, 10) >= since,
        since,
        createdAt: myCreatedAt ? myCreatedAt.slice(0, 10) : null,
      };
      unit = '天';
      secondaryUnit = '分钟';
      const raw = await query(
        `SELECT c.user_id, u.name, u.avatar, u.avatar_color, COUNT(*) AS v, COALESCE(SUM(c.duration_min), 0) AS s
           FROM fit_checkins c
           JOIN users u ON u.id = c.user_id
           JOIN fit_user_settings st ON st.user_id = c.user_id AND st.leaderboard_visible = 1
          WHERE c.is_makeup = 0 AND u.created_at >= ?
          GROUP BY c.user_id, u.name, u.avatar, u.avatar_color
          ORDER BY v DESC, s DESC, c.user_id ASC`,
        [since],
      );
      rows = raw.map((x) => ({
        userId: x.user_id,
        name: x.name,
        avatar: x.avatar,
        avatarColor: x.avatar_color,
        value: Number(x.v),
        secondary: Number(x.s),
      }));
    } else {
      period = { start: null, end: today, label: '累计（北京时间）' };
      unit = '天';
      secondaryUnit = '分钟';
      const raw = await query(
        `SELECT c.user_id, u.name, u.avatar, u.avatar_color, COUNT(*) AS v, COALESCE(SUM(c.duration_min), 0) AS s
           FROM fit_checkins c
           JOIN users u ON u.id = c.user_id
           JOIN fit_user_settings st ON st.user_id = c.user_id AND st.leaderboard_visible = 1
          WHERE c.is_makeup = 0
          GROUP BY c.user_id, u.name, u.avatar, u.avatar_color
          ORDER BY v DESC, s DESC, c.user_id ASC`,
      );
      rows = raw.map((x) => ({
        userId: x.user_id,
        name: x.name,
        avatar: x.avatar,
        avatarColor: x.avatar_color,
        value: Number(x.v),
        secondary: Number(x.s),
      }));
    }

    // 标准竞赛排名：与上一名的主/次指标都相同则并列，下一名跳号
    let rank = 0;
    let prev = null;
    rows.forEach((r, i) => {
      if (!prev || r.value !== prev.value || r.secondary !== prev.secondary) rank = i + 1;
      r.rank = rank;
      prev = r;
    });

    const myIdx = rows.findIndex((r) => r.userId === req.user.id);
    const meRow = myIdx >= 0 ? rows[myIdx] : null;
    let me = null;
    if (myVisible && meRow) {
      let gapText = '你目前排在第 1 名，继续保持！';
      if (meRow.rank > 1) {
        const firstSameIdx = rows.findIndex((r) => r.rank === meRow.rank);
        const prevRow = rows[firstSameIdx - 1];
        if (board === 'streak') {
          gapText = `再连续打卡 ${prevRow.value - meRow.value} 天可升至第 ${prevRow.rank} 名`;
        } else if (meRow.value < prevRow.value) {
          gapText = `再打卡 ${prevRow.value - meRow.value} 次可升至第 ${prevRow.rank} 名`;
        } else {
          gapText = `再训练 ${prevRow.secondary - meRow.secondary} 分钟可升至第 ${prevRow.rank} 名`;
        }
      }
      // 超过同榜多少比例的人：名次排在我后面的人数 / 上榜总人数（只有自己时算 100%）
      const below = rows.filter((r) => r.rank > meRow.rank).length;
      const percent = rows.length <= 1 ? 100 : Math.round((below / rows.length) * 100);
      me = { rank: meRow.rank, value: meRow.value, secondary: meRow.secondary, inTop: myIdx < limit, gapText, percent };
    } else if (myVisible) {
      // 公开上榜但还没进榜：也给出引导文案（前端显示"未上榜"卡片）
      let gapText = '还没有正式打卡记录，完成首次打卡即可上榜';
      if (board === 'week') gapText = '本周还没有正式打卡，完成 1 次正式打卡即可上榜';
      else if (board === 'streak') gapText = '当前没有有效连续，今天完成 1 次正式打卡即可上榜';
      else if (board === 'goal') gapText = '同目标本周还没有正式打卡，完成 1 次即可上榜';
      me = { rank: null, value: 0, secondary: 0, inTop: false, gapText, percent: 0 };
    }

    res.json({
      board,
      unit,
      secondaryUnit,
      period,
      updatedAt: nowIso(),
      visible: myVisible,
      total: rows.length,
      me,
      ...(goalMeta ? { goal: goalMeta } : {}),
      ...(rookieMeta ? { rookie: rookieMeta } : {}),
      list: rows.slice(0, limit).map((r) => ({
        rank: r.rank,
        user: userOf(r),
        value: r.value,
        secondary: r.secondary,
        isMe: r.userId === req.user.id,
      })),
    });
  }),
);
