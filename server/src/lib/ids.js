/** 生成带前缀的业务 ID（与主站 newId 风格一致） */
export function newId(prefix = 'fit') {
  const time = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${time}${rand}`;
}
