// SillyTavern /scripts/RossAscends-mods.js ESM 兼容层
export function getMessageTimeStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} @${pad(d.getHours())}h ${pad(d.getMinutes())}m ${pad(d.getSeconds())}s`;
}

export default { getMessageTimeStamp };
