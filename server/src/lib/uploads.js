import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { ROOT } from '../config.js';
import { query } from '../mysql.js';
import { HttpError } from './async-route.js';

/** 打卡照片存放目录：server/uploads（线上 /opt/fitness/server/uploads），静态地址 /fit/uploads/<文件名> */
export const UPLOAD_DIR = path.join(ROOT, 'server', 'uploads');
export const UPLOAD_URL_PREFIX = '/fit/uploads';
export const MAX_PHOTOS = 3;
export const MAX_PHOTO_SIZE = 5 * 1024 * 1024;

const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export function ensureUploadDir() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination(_req, _file, cb) {
    try {
      ensureUploadDir();
      cb(null, UPLOAD_DIR);
    } catch (err) {
      cb(err);
    }
  },
  filename(_req, file, cb) {
    const ext = EXT_BY_MIME[file.mimetype] || '.jpg';
    cb(null, `fitimg_${Date.now().toString(36)}${crypto.randomBytes(6).toString('hex')}${ext}`);
  },
});

/** 单次最多 3 张、单张 ≤ 5MB，仅 JPG / PNG / WebP */
export const photoUpload = multer({
  storage,
  limits: { fileSize: MAX_PHOTO_SIZE, files: MAX_PHOTOS },
  fileFilter(_req, file, cb) {
    if (!EXT_BY_MIME[file.mimetype]) {
      cb(new HttpError(400, '仅支持 JPG / PNG / WebP 图片', 'BAD_IMAGE_TYPE'));
      return;
    }
    cb(null, true);
  },
}).array('photos', MAX_PHOTOS);

const PHOTO_URL_RE = /^\/fit\/uploads\/(fitimg_[a-z0-9]+\.(?:jpg|jpeg|png|webp))$/;

/** 校验并规整打卡里提交的照片地址：只接受本站上传路径，去重、最多 3 张 */
export function sanitizePhotos(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  for (const raw of input) {
    const s = String(raw || '').trim();
    if (!PHOTO_URL_RE.test(s)) continue;
    if (!out.includes(s)) out.push(s);
    if (out.length >= MAX_PHOTOS) break;
  }
  return out;
}

/** 删除本站上传的照片文件（撤销打卡时调用；失败忽略） */
export function removePhotoFiles(photos) {
  if (!Array.isArray(photos)) return 0;
  let removed = 0;
  for (const p of photos) {
    const m = PHOTO_URL_RE.exec(String(p || ''));
    if (!m) continue;
    try {
      fs.unlinkSync(path.join(UPLOAD_DIR, m[1]));
      removed += 1;
    } catch {
      /* 文件不存在或删除失败不影响主流程 */
    }
  }
  return removed;
}

/** 孤儿照片清理：曾被上传但最终没保存进任何打卡（用户取消/关掉弹层）的文件，超过 maxAgeMs 后删除 */
export async function cleanupOrphanPhotos(maxAgeMs = 7 * 24 * 60 * 60 * 1000) {
  try {
    ensureUploadDir();
    const rows = await query('SELECT photos FROM fit_checkins WHERE photos IS NOT NULL');
    const used = new Set();
    for (const r of rows) {
      let arr = r.photos;
      if (typeof arr === 'string') {
        try {
          arr = JSON.parse(arr);
        } catch {
          arr = [];
        }
      }
      if (!Array.isArray(arr)) continue;
      for (const u of arr) {
        const m = PHOTO_URL_RE.exec(String(u || ''));
        if (m) used.add(m[1]);
      }
    }
    const now = Date.now();
    let removed = 0;
    for (const name of fs.readdirSync(UPLOAD_DIR)) {
      if (!name.startsWith('fitimg_') || used.has(name)) continue;
      try {
        const full = path.join(UPLOAD_DIR, name);
        if (now - fs.statSync(full).mtimeMs > maxAgeMs) {
          fs.unlinkSync(full);
          removed += 1;
        }
      } catch {
        /* 单个文件清理失败不影响其它文件 */
      }
    }
    if (removed) console.log(`[uploads] 清理孤儿照片 ${removed} 张`);
    return removed;
  } catch (err) {
    console.error('[uploads] 清理孤儿照片失败：', err.message);
    return 0;
  }
}
