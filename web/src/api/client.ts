import type {
  Achievement,
  BadgeCategory,
  BoardType,
  BodyRecord,
  CheckinResult,
  FeedResponse,
  FitnessProfile,
  FitnessSettings,
  LeaderboardResponse,
  MeResponse,
  MonthResponse,
  StatsSummary,
  TodayResponse,
  TrendResponse,
} from '@/types';

/** 业务接口统一前缀 /fit/api（本地由 Vite 代理到 8792，线上由 Nginx 反代到 fitness 服务） */
const API_BASE = '/fit/api';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

let unauthorizedHandler: (() => void) | null = null;

/** 全局 401 回调：会话失效或游客访问受限接口时弹出共享登录弹窗 */
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn;
}

async function request<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: opts.method || 'GET',
    credentials: 'include',
    headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = new ApiError(
      typeof data.error === 'string' ? data.error : `请求失败（${res.status}）`,
      res.status,
      typeof data.code === 'string' ? data.code : undefined,
    );
    if (res.status === 401 && unauthorizedHandler) unauthorizedHandler();
    throw err;
  }
  return data as T;
}

export const api = {
  // 资料与设置
  me: () => request<MeResponse>('/me'),
  updateProfile: (body: Partial<Record<'heightCm' | 'weightKg' | 'targetWeightKg' | 'goal', unknown>>) =>
    request<{ profile: FitnessProfile }>('/me/profile', { method: 'PUT', body }),
  updateSettings: (body: Partial<Record<'remindEnabled' | 'remindTime' | 'leaderboardVisible' | 'feedVisible', unknown>>) =>
    request<{ settings: FitnessSettings }>('/me/settings', { method: 'PUT', body }),
  achievements: () => request<{ badges: Achievement[]; categories: BadgeCategory[] }>('/achievements'),
  /** 提交意见反馈（内容 1–500 字，联系方式选填；同一用户 30 秒内只能提交一次） */
  sendFeedback: (body: { content: string; contact?: string; page?: string }) =>
    request<{ ok: boolean }>('/feedback', { method: 'POST', body }),

  // 打卡
  today: () => request<TodayResponse>('/today'),
  createCheckin: (body: unknown) => request<CheckinResult>('/checkins', { method: 'POST', body }),
  /** 上传打卡照片：multipart 字段名 photos，单次 1–3 张，返回 { urls } */
  uploadPhotos: async (files: File[]): Promise<{ urls: string[] }> => {
    const form = new FormData();
    for (const f of files) form.append('photos', f);
    const res = await fetch(`${API_BASE}/uploads`, { method: 'POST', credentials: 'include', body: form });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const err = new ApiError(
        typeof data.error === 'string' ? data.error : `上传失败（${res.status}）`,
        res.status,
        typeof data.code === 'string' ? data.code : undefined,
      );
      if (res.status === 401 && unauthorizedHandler) unauthorizedHandler();
      throw err;
    }
    return data as { urls: string[] };
  },
  /** 定位逆地理编码：经纬度 → 地点名称（经纬度不落库，只把返回的 name 放进 createCheckin 的 location） */
  reverseGeocode: (lng: number, lat: number) =>
    request<{ name: string }>(`/geo/reverse?lng=${encodeURIComponent(lng)}&lat=${encodeURIComponent(lat)}`),
  /** 浏览器定位不可用时的兜底：按访问 IP 估算到城市级（WebView 里常见）；city 为高德城市名，用于限定搜索范围 */
  ipLocation: () => request<{ name: string; city: string }>('/geo/ip'),
  /** 地点选择器：不传 keyword（需坐标）→ 附近地点；传 keyword → 搜索地点（有坐标按距离排序，否则用 city 限定） */
  places: (params: { lng?: number; lat?: number; keyword?: string; city?: string }) => {
    const q = new URLSearchParams();
    if (params.lng !== undefined && params.lat !== undefined) {
      q.set('lng', String(params.lng));
      q.set('lat', String(params.lat));
    }
    if (params.keyword) q.set('keyword', params.keyword);
    if (params.city) q.set('city', params.city);
    return request<{ places: import('@/types').PlaceItem[] }>(`/geo/places?${q.toString()}`);
  },
  monthCheckins: (month: string) => request<MonthResponse>(`/checkins?month=${encodeURIComponent(month)}`),
  dayCheckin: (date: string) => request<{ checkin: import('@/types').Checkin }>(`/checkins/${encodeURIComponent(date)}`),
  deleteCheckin: (id: string) => request<{ ok: boolean; stats: import('@/types').FitnessStats }>(`/checkins/${id}`, { method: 'DELETE' }),

  // 首页动态流与互动
  feed: (cursor?: string | null, limit = 20) =>
    request<FeedResponse>(`/feed?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`),
  like: (id: string) => request<{ liked: boolean; likeCount: number }>(`/checkins/${id}/like`, { method: 'POST' }),
  unlike: (id: string) => request<{ liked: boolean; likeCount: number }>(`/checkins/${id}/like`, { method: 'DELETE' }),
  /** 快捷回应（切换）：已回应则取消，否则加上；返回该动态最新的 4 个预设回应 */
  toggleReaction: (id: string, code: string) =>
    request<{ reactions: import('@/types').ReactionItem[] }>(`/checkins/${id}/reactions`, { method: 'POST', body: { code } }),
  report: (id: string, body: { reason: string; detail?: string }) =>
    request<{ ok: boolean }>(`/checkins/${id}/report`, { method: 'POST', body }),

  // 统计与体重
  statsSummary: () => request<StatsSummary>('/stats/summary'),
  statsTrend: (range: 'week' | 'month' | '90d') => request<TrendResponse>(`/stats/trend?range=${range}`),
  bodyRecords: () => request<{ records: BodyRecord[] }>('/body-records'),
  saveBodyRecord: (body: { recordDate?: string; weightKg?: number | string | null; bodyFatPct?: number | string | null }) =>
    request<{ record: BodyRecord }>('/body-records', { method: 'POST', body }),
  deleteBodyRecord: (id: string) => request<{ ok: boolean }>(`/body-records/${id}`, { method: 'DELETE' }),

  // 排行榜
  leaderboard: (board: BoardType, limit = 50) => request<LeaderboardResponse>(`/leaderboard?board=${board}&limit=${limit}`),
};
