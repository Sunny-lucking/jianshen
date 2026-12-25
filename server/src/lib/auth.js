import { verifySharedUser } from '@peigexing/auth-kit/server';
import { CONFIG } from '../config.js';

/**
 * 解析共享会话 Cookie（p_session）并向主站内网验票：
 * - 成功：req.user = SharedUser
 * - 未登录 / 验票失败 / 超时：req.user = null（不阻断游客访问）
 */
export async function attachUser(req, _res, next) {
  try {
    req.user = await verifySharedUser(req, {
      verifyUrl: CONFIG.auth.verifyUrl,
      internalSecret: CONFIG.auth.internalSecret || undefined,
    });
  } catch {
    req.user = null;
  }
  next();
}

export function requireLogin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: '请先登录', code: 'UNAUTHORIZED' });
  }
  next();
}
