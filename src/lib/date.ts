/* 日期工具：全部以本地时区展示，存储使用 ISO 字符串。 */

function toDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function formatDate(value: string | number | Date | null | undefined, fallback = '—'): string {
  const d = toDate(value);
  if (!d) return fallback;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatDateCN(value: string | number | Date | null | undefined, fallback = '—'): string {
  const d = toDate(value);
  if (!d) return fallback;
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

export function formatMonthDay(value: string | number | Date | null | undefined, fallback = '—'): string {
  const d = toDate(value);
  if (!d) return fallback;
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

export function formatDateTime(value: string | number | Date | null | undefined, fallback = '—'): string {
  const d = toDate(value);
  if (!d) return fallback;
  return `${formatDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function startOfDay(value: string | number | Date = new Date()): Date {
  const d = toDate(value) ?? new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(value: string | number | Date, days: number): Date {
  const d = toDate(value) ?? new Date();
  const next = new Date(d.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

export function addMinutes(value: string | number | Date, minutes: number): Date {
  const d = toDate(value) ?? new Date();
  return new Date(d.getTime() + minutes * 60_000);
}

export function dayKey(value: string | number | Date = new Date()): string {
  const d = toDate(value) ?? new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function isSameDay(a: string | number | Date, b: string | number | Date): boolean {
  return dayKey(a) === dayKey(b);
}

export function isDue(dueAt: string | null | undefined, now: string | number | Date = Date.now()): boolean {
  const d = toDate(dueAt);
  if (!d) return false;
  return d.getTime() <= new Date(now).getTime();
}

export function daysDiff(target: string | number | Date, base: string | number | Date = new Date()): number {
  const a = startOfDay(target).getTime();
  const b = startOfDay(base).getTime();
  return Math.round((a - b) / 86_400_000);
}

export function formatRelative(
  value: string | number | Date | null | undefined,
  now: string | number | Date = new Date(),
  fallback = '—',
): string {
  const d = toDate(value);
  if (!d) return fallback;
  const nowMs = new Date(now).getTime();
  const diffMs = nowMs - d.getTime();
  const abs = Math.abs(diffMs);
  const suffix = diffMs >= 0 ? '前' : '后';
  if (abs < 60_000) return '刚刚';
  if (abs < 3_600_000) return `${Math.round(abs / 60_000)} 分钟${suffix}`;
  if (abs < 86_400_000) return `${Math.round(abs / 3_600_000)} 小时${suffix}`;
  const days = Math.round(abs / 86_400_000);
  if (days <= 30) return `${days} 天${suffix}`;
  return formatDate(d);
}

export function formatDue(value: string | null | undefined, now: string | number | Date = new Date()): string {
  const d = toDate(value);
  if (!d) return '尚未安排';
  const diff = daysDiff(d, now);
  if (diff < 0) return `已到期 ${Math.abs(diff)} 天`;
  if (diff === 0) return '今天到期';
  if (diff === 1) return '明天到期';
  if (diff <= 30) return `${diff} 天后到期`;
  return formatDate(d);
}

export function formatMinutes(minutes: number | undefined | null): string {
  if (!minutes || minutes <= 0) return '';
  if (minutes < 60) return `约 ${minutes} 分钟`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `约 ${h} 小时 ${m} 分钟` : `约 ${h} 小时`;
}

export function timeGreeting(now: string | number | Date = new Date()): string {
  const h = new Date(now).getHours();
  if (h < 6) return '夜深了';
  if (h < 11) return '早上好';
  if (h < 13) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}
