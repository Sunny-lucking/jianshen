/**
 * 每日提醒的前端实现（页面打开期间生效）：
 * 到了提醒时间且今天还没打卡 → 系统通知（用户已授权浏览器通知时）+ 站内 toast；同一天只提醒一次。
 */
export type NotifyPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export function currentHm(d = new Date()): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function localDateKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 申请浏览器通知权限：需要在用户点击事件的处理链里尽早调用（先于其它 await） */
export async function requestNotifyPermission(): Promise<NotifyPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try {
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    const res = await Notification.requestPermission();
    return res === 'granted' ? 'granted' : res === 'denied' ? 'denied' : 'default';
  } catch {
    return 'default';
  }
}

/** 尝试弹系统通知；未授权或环境不支持返回 false */
export function showSystemNotification(title: string, body: string): boolean {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
    const n = new Notification(title, { body, tag: 'fit-daily-remind' });
    n.onclick = () => {
      try {
        window.focus();
        n.close();
      } catch {
        /* ignore */
      }
    };
    return true;
  } catch {
    return false;
  }
}

/** 当天已提醒过的本地标记 key（按用户 + 日期） */
export function remindSeenKey(userId: string, date: string): string {
  return `fit:remind:${userId}:${date}`;
}
