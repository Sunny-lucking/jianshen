import { CONFIG } from '../config.js';
import { HttpError } from './async-route.js';

/**
 * 打卡定位：浏览器拿到经纬度 → 服务端用高德逆地理编码转成「省市区·地点」名称 → 随打卡保存。
 * 只保存地点名称文本，不保存经纬度。
 */

const AMAP_BASE = 'https://restapi.amap.com';
const MAX_LOCATION_LEN = 120;

/** 规整打卡定位名称：去控制字符 / 压缩空白 / 限长；空串表示不带定位 */
export function sanitizeLocation(input) {
  if (typeof input !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const s = input
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s.slice(0, MAX_LOCATION_LEN);
}

/** 高德逆地理编码结果 → 简短地点名：优先「省市区·最近地点」，否则「省市区+街道」，再不行用完整地址 */
export function formatRegeo(rg) {
  const ac = rg?.addressComponent || {};
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  const province = str(ac.province);
  const city = str(ac.city) || province;
  const district = str(ac.district);
  const township = str(ac.township);
  const area = `${province}${city && city !== province ? city : ''}${district}`;
  const pick = (list) => {
    if (!Array.isArray(list)) return '';
    const hit = list.find((x) => typeof x?.name === 'string' && x.name.trim().length >= 2 && x.name.trim().length <= 24);
    return hit ? hit.name.trim() : '';
  };
  const place = pick(rg?.pois) || pick(rg?.aois);
  let name = '';
  if (area && place) name = `${area}·${place}`;
  else if (area) name = `${area}${township}`;
  else name = str(rg?.formatted_address);
  return sanitizeLocation(name);
}

/* 高德个人 Key QPS 很低：所有逆地理请求按 140ms 间隔串行，结果按坐标缓存 24 小时 */
const MIN_GAP_MS = 140;
let chain = Promise.resolve();
let lastCalledAt = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function enqueue(fn) {
  const run = chain.then(async () => {
    const wait = MIN_GAP_MS - (Date.now() - lastCalledAt);
    if (wait > 0) await sleep(wait);
    lastCalledAt = Date.now();
    return fn();
  });
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

const OK_TTL = 24 * 60 * 60 * 1000;
const MAX_CACHE = 3000;
const cache = new Map();

/** 取客户端真实 IP：线上 Nginx 已用 $remote_addr 覆盖 X-Real-IP；内网 / 本地地址返回 '' */
export function clientIp(req) {
  const norm = (v) => {
    let s = String(v || '').trim();
    const comma = s.indexOf(',');
    if (comma >= 0) s = s.slice(0, comma).trim();
    if (s.startsWith('::ffff:')) s = s.slice(7);
    if (s === '::1') return '127.0.0.1';
    return s;
  };
  let ip = norm(req.headers?.['x-real-ip']);
  if (!ip) {
    const xffRaw = req.headers?.['x-forwarded-for'];
    const list = (Array.isArray(xffRaw) ? xffRaw.join(',') : String(xffRaw || ''))
      .split(',')
      .map((s) => norm(s))
      .filter(Boolean);
    if (list.length) ip = list[list.length - 1];
  }
  if (!ip) ip = norm(req.socket?.remoteAddress || '');
  if (!ip || ip === '127.0.0.1') return '';
  if (ip.includes(':')) return /^[23][0-9a-f]{3}:/i.test(ip) ? ip : ''; // IPv6 只认 2000::/3 公网段
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return '';
  const [a, b] = ip.split('.').map(Number);
  if (a === 10 || a === 127 || a === 0) return '';
  if (a === 169 && b === 254) return '';
  if (a === 172 && b >= 16 && b <= 31) return '';
  if (a === 192 && b === 168) return '';
  if (a === 100 && b >= 64 && b <= 127) return '';
  if (a >= 224) return '';
  return ip;
}

const IP_TTL = 12 * 60 * 60 * 1000;
const ipCache = new Map(); // ip -> { name, city, expires }
const EMPTY_IP = Object.freeze({ name: '', city: '' });

/** 「广东省深圳市」→「深圳市」；「内蒙古自治区呼和浩特市」→「呼和浩特市」；「北京市」→「北京市」 */
export function cityFromIpName(name) {
  const s = String(name || '').trim();
  if (!s) return '';
  if (/市$/.test(s)) {
    const i = Math.max(s.lastIndexOf('省'), s.lastIndexOf('自治区'));
    return i >= 0 ? s.slice(i + (s[i] === '省' ? 1 : 3)) : s;
  }
  const m = s.match(/([^省市自治区]{2,8}?(?:自治州|地区|盟))$/);
  return m ? m[1] : '';
}

async function amapIpInfo(ip) {
  const qs = new URLSearchParams({ key: CONFIG.amap.key, ip });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const data = await enqueue(async () => {
      const res = await fetch(`${AMAP_BASE}/v3/ip?${qs}`, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    });
    if (String(data?.status) === '1') {
      const str = (v) => (typeof v === 'string' ? v.trim() : '');
      const province = str(data.province);
      const city = str(data.city);
      if (!province) return EMPTY_IP;
      const name = sanitizeLocation(`${province}${city && city !== province ? city : ''}`);
      return { name, city: city || province };
    }
    // 个人 Key QPS 很低：遇到限流退避重试，其它错误直接放弃
    if (!/CUQPS|10021|10019/i.test(`${data?.info || ''} ${data?.infocode || ''}`)) return EMPTY_IP;
    await sleep(450 * (attempt + 1));
  }
  return EMPTY_IP;
}

/** 百度开放数据 IP 定位（中文「省+市」，如「江苏省南京市 电信」）：高德 IP 库查不到时的兜底 */
async function baiduIpInfo(ip) {
  try {
    const url = `https://opendata.baidu.com/api.php?query=${encodeURIComponent(ip)}&resource_id=6006&ie=utf8&oe=utf8`;
    const data = await enqueue(async () => {
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    });
    const loc = String(data?.data?.[0]?.location || '').trim();
    if (!loc) return EMPTY_IP;
    // 去掉运营商后缀：「江苏省南京市 电信」→「江苏省南京市」
    const name = sanitizeLocation(loc.split(/\s+/)[0]);
    return { name, city: cityFromIpName(name) };
  } catch (err) {
    console.warn('[location] 百度 IP 定位失败：', err.message);
    return EMPTY_IP;
  }
}

/**
 * 浏览器定位不可用时的兜底：按访问 IP 估算到城市级。
 * 返回 { name: '广东省深圳市', city: '深圳市' }（city 用于高德地点搜索的 city 参数）；内网 IP 或查询失败返回空对象。
 * 先查高德 IP 定位（部分 IP 返回空），再用百度开放数据兜底。
 */
export async function ipLocate(ip) {
  if (!CONFIG.amap.key || !ip) return EMPTY_IP;
  const hit = ipCache.get(ip);
  if (hit && hit.expires > Date.now()) return { name: hit.name, city: hit.city };
  let info = EMPTY_IP;
  try {
    info = await amapIpInfo(ip);
  } catch (err) {
    console.warn('[location] 高德 IP 定位失败：', err.message);
    info = EMPTY_IP;
  }
  if (!info.name) info = await baiduIpInfo(ip);
  if (ipCache.size >= MAX_CACHE) ipCache.clear();
  ipCache.set(ip, { ...info, expires: Date.now() + (info.name ? IP_TTL : 20 * 60 * 1000) });
  return info;
}

/** 两点球面距离（米），用于给搜索结果按距离排序 / 显示距离 */
function haversine(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** 不适合作为打卡地点的高德 POI（公共厕所、停车场等琐碎设施） */
const POI_SKIP_RE = /(公共厕所|卫生间|停车场|停车位|停车库|出入口|垃圾|收费处|售票处)/;

async function amapGetJson(pathAndQuery) {
  const res = await fetch(`${AMAP_BASE}${pathAndQuery}`, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/**
 * 地点选择（类微信朋友圈“所在位置”）：
 * - 无 keyword + 有经纬度 → 高德周边搜索 v3/place/around（2km 内按距离排序，最多 20 个）
 * - 有 keyword → 高德文本搜索 v3/place/text（有坐标时按直线距离排序并显示距离；无坐标时用 city 限定城市 + citylimit）
 * 返回 [{ name, address, district, city, distance }]
 */
export async function searchPlaces({ lng, lat, keyword, city }) {
  if (!CONFIG.amap.key) throw new HttpError(503, '定位服务暂未配置，请稍后再试', 'GEO_UNAVAILABLE');
  const kw = String(keyword || '').trim().slice(0, 40);
  const cityName = String(city || '').trim().slice(0, 20);
  const hasCoords =
    Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 90 && !(lng === 0 && lat === 0);
  if (!kw && !hasCoords) throw new HttpError(400, '请提供定位坐标或搜索关键词', 'BAD_PLACE_QUERY');

  let path;
  if (!kw) {
    const qs = new URLSearchParams({
      key: CONFIG.amap.key,
      location: `${lng.toFixed(6)},${lat.toFixed(6)}`,
      radius: '2000',
      offset: '20',
      page: '1',
      extensions: 'base',
      sortrule: 'distance',
    });
    path = `/v3/place/around?${qs}`;
  } else {
    const qs = new URLSearchParams({ key: CONFIG.amap.key, keywords: kw, offset: '20', page: '1', extensions: 'base' });
    if (hasCoords) qs.set('location', `${lng.toFixed(6)},${lat.toFixed(6)}`);
    else if (cityName) {
      qs.set('city', cityName);
      qs.set('citylimit', 'true');
    }
    path = `/v3/place/text?${qs}`;
  }

  let data;
  try {
    data = await enqueue(() => amapGetJson(path));
  } catch (err) {
    console.warn('[location] 高德地点搜索失败：', err.message);
    throw new HttpError(502, '地点搜索失败，请稍后重试', 'GEO_FAILED');
  }
  if (String(data?.status) !== '1') {
    console.warn('[location] 高德地点搜索返回错误：', data?.info, data?.infocode);
    throw new HttpError(502, '地点搜索失败，请稍后重试', 'GEO_FAILED');
  }

  const seen = new Set();
  let list = (Array.isArray(data.pois) ? data.pois : [])
    .map((p) => {
      const name = typeof p?.name === 'string' ? p.name.trim().slice(0, 60) : '';
      const [pLng, pLat] = String(p?.location || '')
        .split(',')
        .map(Number);
      let distance = null;
      if (p?.distance !== undefined && p?.distance !== null && String(p.distance) !== '' && Number.isFinite(Number(p.distance))) {
        distance = Math.round(Number(p.distance));
      } else if (hasCoords && Number.isFinite(pLng) && Number.isFinite(pLat)) {
        distance = Math.round(haversine(lat, lng, pLat, pLng));
      }
      return {
        name,
        address: typeof p?.address === 'string' ? p.address.trim().slice(0, 80) : '',
        district: typeof p?.adname === 'string' ? p.adname.trim() : '',
        city: typeof p?.cityname === 'string' ? p.cityname.trim() : '',
        distance,
      };
    })
    .filter((p) => p.name && !POI_SKIP_RE.test(p.name))
    .filter((p) => {
      const k = `${p.name}|${p.address}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  if (kw && hasCoords) list.sort((a, b) => (a.distance ?? 1e12) - (b.distance ?? 1e12));
  return list.slice(0, 20);
}

/** 经纬度 → 地点名称；失败抛出 HttpError（400 坐标不合法 / 503 未配置 / 502 高德查询失败） */
export async function reverseGeocode(lng, lat) {
  const key = CONFIG.amap.key;
  if (!key) throw new HttpError(503, '定位服务暂未配置，请稍后再试', 'GEO_UNAVAILABLE');
  const x = Number(lng);
  const y = Number(lat);
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90 || (x === 0 && y === 0)) {
    throw new HttpError(400, '定位坐标不合法', 'BAD_COORD');
  }
  const cacheKey = `${x.toFixed(4)},${y.toFixed(4)}`;
  const hit = cache.get(cacheKey);
  if (hit && hit.expires > Date.now()) return hit.name;

  const qs = new URLSearchParams({
    key,
    location: `${x.toFixed(6)},${y.toFixed(6)}`,
    extensions: 'all',
    radius: '300',
  });
  let data;
  try {
    data = await enqueue(async () => {
      const res = await fetch(`${AMAP_BASE}/v3/geocode/regeo?${qs}`, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    });
  } catch (err) {
    console.warn('[location] 高德逆地理编码请求失败：', err.message);
    throw new HttpError(502, '定位解析失败，请稍后重试', 'GEO_FAILED');
  }
  if (String(data?.status) !== '1') {
    console.warn('[location] 高德逆地理编码返回错误：', data?.info, data?.infocode);
    throw new HttpError(502, '定位解析失败，请稍后重试', 'GEO_FAILED');
  }
  const name = formatRegeo(data.regeocode || {});
  if (!name) throw new HttpError(502, '未能解析出位置名称，请稍后重试', 'GEO_EMPTY');
  if (cache.size >= MAX_CACHE) cache.clear();
  cache.set(cacheKey, { name, expires: Date.now() + OK_TTL });
  return name;
}
