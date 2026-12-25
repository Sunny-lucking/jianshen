/** 备注 / 公开内容的最小敏感词表（命中即禁止公开到首页） */
const WORDS = [
  '加微信', '加我微信', '加v', 'vx', '威信', '代刷', '刷单', '兼职日结', '招代理',
  '博彩', '赌博', '赌场', '彩票', '六合彩', '色情', '裸聊', '约炮', '招嫖', '卖淫',
  '毒品', '冰毒', '大麻', '代考', '办证', '发票', '贷款', '套现', '返利', '刷流水',
  '二维码', '扫码领', '免费领', '点击链接', 'http://', 'https://', 'www.',
];

/** 返回命中的敏感词；未命中返回空串 */
export function findSensitive(text) {
  const s = String(text || '').toLowerCase();
  if (!s) return '';
  for (const w of WORDS) {
    if (s.includes(w.toLowerCase())) return w;
  }
  return '';
}
