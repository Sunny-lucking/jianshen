import type { SharedUser } from '@peigexing/auth-kit/vue';

export type { SharedUser };
export type Goal = 'lose_fat' | 'muscle_gain' | 'keep_fit' | 'endurance';
export type TrainingType = 'strength' | 'cardio' | 'stretch' | 'other';

export interface FitnessProfile {
  heightCm: number | null;
  weightKg: number | null;
  /** 起点体重：目标体重进度条基线（首次记录体重前的体重或最早一条体重记录） */
  startWeightKg?: number | null;
  targetWeightKg: number | null;
  goal: Goal;
  timezone: string;
}

export interface FitnessSettings {
  remindEnabled: boolean;
  remindTime: string;
  makeupCards: number;
  leaderboardVisible: boolean;
  feedVisible: boolean;
}

export interface FitnessStats {
  currentStreak: number;
  longestStreak: number;
  totalDays: number;
  makeupDays: number;
  totalMinutes: number;
  totalCount: number;
  lastCheckinDate: string | null;
  checkedInToday: boolean;
  today: string;
}

export interface GoalOption {
  code: Goal;
  label: string;
}

export interface MeResponse {
  user: SharedUser | null;
  profile: FitnessProfile | null;
  settings: FitnessSettings | null;
  stats: FitnessStats | null;
  today: string | null;
  goals: GoalOption[];
}

export interface CheckinItem {
  title: string;
  meta?: string;
}

/** 地点选择器里的一个候选地点（高德 POI） */
export interface PlaceItem {
  name: string;
  address: string;
  district: string;
  city: string;
  distance: number | null;
}

/** 一次打卡里的一项运动（v5.0 多项运动）：如 有氧 25 分钟 + 力量 30 分钟 */
export interface CheckinExercise {
  type: TrainingType;
  /** type=other 时的自定义项目名称（如 爬山 / 瑜伽），其它类型为空串 */
  typeCustom?: string;
  /** 展示名：有氧 / 力量 / 拉伸 / 其他，或「其他」时填写的自定义名称 */
  typeLabel: string;
  durationMin: number;
}

export interface Checkin {
  id: string;
  planId?: string | null;
  checkinDate: string;
  type: TrainingType;
  /** type=other 时的自定义项目名称（如 游泳 / 瑜伽），其它类型为空串（多项运动时为第一项） */
  typeCustom?: string;
  typeLabel: string;
  /** 运动项目列表（至少 1 项）；老数据由服务端回退为单个项目 */
  exercises?: CheckinExercise[];
  /** 所有运动合计时长（分钟） */
  durationMin: number;
  calories: number | null;
  note: string;
  /** 打卡定位地点名称（选填，如「广东省深圳市南山区·深圳大学」；空串表示未带定位） */
  location: string;
  items: CheckinItem[];
  photos: string[];
  isMakeup: boolean;
  isPublic: boolean;
  createdAt: string;
  updatedAt?: string;
  canUndo?: boolean;
}

export interface WeekDay {
  date: string;
  weekday: number;
  isToday: boolean;
  state: 'done' | 'makeup' | 'missed' | 'today' | 'todo';
}

export interface TodayResponse {
  date: string;
  weekday: number;
  checkedIn: boolean;
  checkin: Checkin | null;
  makeupCards: number;
  week: WeekDay[];
}

export interface MonthDay {
  id: string;
  date: string;
  type: TrainingType;
  typeLabel: string;
  exercises?: CheckinExercise[];
  durationMin: number;
  calories: number | null;
  isMakeup: boolean;
  isPublic: boolean;
  hasNote: boolean;
}

export interface MonthResponse {
  month: string;
  today: string;
  makeupCards: number;
  days: MonthDay[];
}

export interface FeedUser {
  id: string;
  name: string;
  avatar: string | null;
  avatarColor: string;
}

export interface FeedItem {
  id: string;
  user: FeedUser;
  createdAt: string;
  checkinDate: string;
  type: TrainingType;
  typeLabel: string;
  /** 运动项目列表（至少 1 项） */
  exercises?: CheckinExercise[];
  durationMin: number;
  calories: number | null;
  note: string;
  location: string;
  items: CheckinItem[];
  photos: string[];
  streakDays: number;
  likeCount: number;
  likedByMe: boolean;
  /** 快捷回应（4 个预设标签的计数与「我是否回应过」） */
  reactions: ReactionItem[];
  isMine: boolean;
}

export interface ReactionItem {
  code: string;
  count: number;
  mine: boolean;
}

export interface FeedResponse {
  items: FeedItem[];
  nextCursor: string | null;
  today: string;
}

export interface UnlockedBadge {
  code: string;
  title: string;
  desc: string;
}

export interface CheckinResult {
  checkin: Checkin;
  stats: FitnessStats;
  unlocked: UnlockedBadge[];
  makeupCards: number;
}

export interface Achievement {
  code: string;
  title: string;
  desc: string;
  /** 成就分类 key（total / streak / minutes / period / type / habit / photo / location / notes / variety） */
  category?: string;
  /** 徽章图标（AppIcon 名称） */
  icon?: string;
  unlocked: boolean;
  unlockedAt: string | null;
  /** 成就进度（未解锁时展示进度条与 current/target） */
  progress?: { current: number; target: number };
}

export interface BadgeCategory {
  key: string;
  label: string;
}

export interface StatsSummary {
  today: string;
  stats: FitnessStats;
  week: { start: string; end: string; count: number; minutes: number };
  /** 上周（上周一至上周日）正式打卡，用于「本周 vs 上周」对比 */
  lastWeek: { start: string; end: string; count: number; minutes: number };
  month: { month: string; count: number; minutes: number };
}

export interface TrendPoint {
  date: string;
  count: number;
  minutes: number;
}

export interface TypeDistItem {
  type: TrainingType;
  label: string;
  count: number;
  minutes: number;
  pct: number;
}

export interface TrendResponse {
  range: 'week' | 'month' | '90d';
  start: string;
  end: string;
  today: string;
  series: TrendPoint[];
  typeDist: TypeDistItem[];
  totalMinutes: number;
  totalCount: number;
}

export interface BodyRecord {
  id: string;
  recordDate: string;
  weightKg: number | null;
  bodyFatPct: number | null;
}

export type BoardType = 'week' | 'streak' | 'total' | 'goal' | 'rookie';

export interface LeaderboardEntry {
  rank: number;
  user: FeedUser;
  value: number;
  secondary: number;
  isMe: boolean;
}

export interface LeaderboardResponse {
  board: BoardType;
  unit: string;
  secondaryUnit: string;
  period: { start: string | null; end: string; label: string };
  updatedAt: string;
  visible: boolean;
  total: number;
  me: { rank: number | null; value: number; secondary: number; inTop: boolean; gapText: string; percent?: number } | null;
  /** 同目标榜：当前用户档案里的健身目标（改目标后榜单随之切换） */
  goal?: { code: Goal; label: string };
  /** 新星榜：当前用户是否还在「注册 30 天内」的新星期 */
  rookie?: { eligible: boolean; since: string; createdAt: string | null };
  list: LeaderboardEntry[];
}
