import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { CONFIG, ROOT } from './config.js';
import { ensureSchema, query } from './mysql.js';
import { attachUser } from './lib/auth.js';
import { HttpError, asyncRoute } from './lib/async-route.js';
import { UPLOAD_DIR, UPLOAD_URL_PREFIX, ensureUploadDir, cleanupOrphanPhotos } from './lib/uploads.js';
import { meApi } from './routes/me.js';
import { checkinsApi } from './routes/checkins.js';
import { feedApi } from './routes/feed.js';
import { statsApi } from './routes/stats.js';
import { leaderboardApi } from './routes/leaderboard.js';
import { feedbackApi } from './routes/feedback.js';
import { adminApi, adminPage } from './routes/admin.js';

// 启动时确保 fit_* 表存在（只建自己的表，不动主站表结构）
await ensureSchema().catch((err) => {
  console.error('[db] 建表失败，请检查 MySQL 配置：', err.message);
  process.exit(1);
});
// 打卡照片目录（server/uploads），静态地址 /fit/uploads/<文件名>
ensureUploadDir();
// 孤儿照片定期清理：上传了但没保存进打卡（取消弹层）的文件，超过 7 天删除；启动时 + 每 6 小时
cleanupOrphanPhotos();
setInterval(() => cleanupOrphanPhotos(), 6 * 60 * 60 * 1000).unref();

const app = express();
app.disable('x-powered-by');
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '1mb' }));

// 健康检查（无需登录）
app.get(
  '/fit/api/health',
  asyncRoute(async (_req, res) => {
    await query('SELECT 1');
    res.json({
      ok: true,
      time: new Date().toISOString(),
      database: CONFIG.mysql.database,
      authVerifyUrl: CONFIG.auth.verifyUrl,
    });
  }),
);

// 统一登录：解析共享 Cookie p_session 并向主站内网验票；失败按游客处理，不阻断公开接口
app.use('/fit/api', attachUser);

// 业务接口统一前缀 /fit/api（adminApi 需要 FIT_ADMIN_TOKEN 口令，仅 /fit/api/admin/* 生效）
app.use('/fit/api', meApi, checkinsApi, feedApi, statsApi, leaderboardApi, feedbackApi, adminApi);

// 管理后台页面：/fit/admin（举报处理 + 意见反馈；数据接口需口令）
app.use('/fit/admin', adminPage);

// 上传的打卡照片（/fit/uploads/xxx.jpg）
app.use(UPLOAD_URL_PREFIX, express.static(UPLOAD_DIR, { maxAge: '30d', fallthrough: true }));

// 同域子路径 /fit/ 托管前端构建产物（线上 VITE_BASE=/fit/ 构建后由 Express 静态托管，Nginx 只需把 /fit/ 整段反代到本服务）
const distDir = path.join(ROOT, 'web', 'dist');
if (fs.existsSync(distDir)) {
  app.use(CONFIG.basePath, express.static(distDir, { index: false, maxAge: '7d' }));
  app.get(/^\/fit(\/.*)?$/, (req, res, next) => {
    if (req.path.startsWith('/fit/api') || req.path.startsWith('/fit/uploads/') || req.path === '/fit/admin' || req.path.startsWith('/fit/admin/')) {
      return next();
    }
    // 入口 HTML 不缓存：每次发版后手机浏览器能立刻拿到新的带 hash 资源，避免停留在旧版本页面
    res.set('Cache-Control', 'no-cache, must-revalidate');
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use('/fit/api', (_req, res) => res.status(404).json({ error: '接口不存在' }));

// 统一错误处理
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: '请求内容不是合法的 JSON' });
  }
  if (err instanceof multer.MulterError) {
    const msg =
      err.code === 'LIMIT_FILE_SIZE'
        ? '单张照片不能超过 5MB'
        : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE'
          ? '单次最多上传 3 张照片（字段名 photos）'
          : '照片上传失败';
    return res.status(400).json({ error: msg, code: err.code });
  }
  const status = err instanceof HttpError ? err.status : 500;
  if (status >= 500) console.error('[error]', err);
  res.status(status).json({ error: err?.message || '服务器内部错误', code: err?.code });
});

app.listen(CONFIG.port, () => {
  console.log(`每日健身打卡 API 已启动: http://localhost:${CONFIG.port}/fit/api`);
  console.log(`  MySQL=${CONFIG.mysql.database}  |  验票=${CONFIG.auth.verifyUrl}  |  静态目录=${fs.existsSync(distDir) ? 'web/dist' : '未构建'}  |  照片=${UPLOAD_DIR}`);
});
