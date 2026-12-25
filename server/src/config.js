import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** 仓库根目录（server/src/../..） */
export const ROOT = path.resolve(__dirname, '../..');

// 统一读取仓库根目录的 .env / .env.local，前后端共用一份配置
for (const file of ['.env', '.env.local']) {
  dotenv.config({ path: path.join(ROOT, file), override: false, quiet: true });
}

export const CONFIG = {
  port: Number(process.env.PORT || 8792),
  /** 线上同域子路径：https://<主站域名>/fit/ */
  basePath: '/fit',
  // MySQL：与主站共用同一个库（peigexing），本项目只建 fit_* 表
  mysql: {
    host: (process.env.MYSQL_HOST || '127.0.0.1').trim(),
    port: Number(process.env.MYSQL_PORT || 3306),
    user: (process.env.MYSQL_USER || 'root').trim(),
    password: process.env.MYSQL_PASSWORD || '',
    database: (process.env.MYSQL_DATABASE || 'peigexing').trim(),
    connectionLimit: Number(process.env.MYSQL_POOL_LIMIT || 10),
  },
  // 统一登录：主站内网验票
  auth: {
    verifyUrl: (process.env.AUTH_VERIFY_URL || 'http://127.0.0.1:8787/api/auth/verify').trim(),
    internalSecret: (process.env.AUTH_INTERNAL_SECRET || '').trim(),
  },
  // 高德地图 Web 服务 Key：打卡定位把浏览器经纬度逆地理编码成地点名称（与主站共用同一个 Key）
  amap: {
    key: (process.env.AMAP_WEB_SERVICE_KEY || '').trim(),
  },
  // 管理后台口令（/fit/admin 与 /fit/api/admin/*）：未配置时后台不可用
  admin: {
    token: (process.env.FIT_ADMIN_TOKEN || '').trim(),
  },
};
