export type DateRangeKey = '1d' | '7d' | '14d' | '30d' | 'month';

export function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDateDaysAgo(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDateRangeBounds(range: DateRangeKey): { start: string; end: string } {
  const end = getTodayDateString();
  if (range === '1d') return { start: end, end };
  if (range === '7d') return { start: getDateDaysAgo(6), end };
  if (range === '14d') return { start: getDateDaysAgo(13), end };
  if (range === '30d') return { start: getDateDaysAgo(29), end };
  const now = new Date();
  const start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  return { start, end };
}

export function getDaysCountForRange(range: DateRangeKey): number {
  if (range === '1d') return 1;
  if (range === '7d') return 7;
  if (range === '14d') return 14;
  if (range === '30d') return 30;
  return Math.max(1, Math.min(31, new Date().getDate()));
}

export function enumerateDatesBetween(start: string, end: string): string[] {
  const result: string[] = [];
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);
  const cursor = new Date(sy, sm - 1, sd);
  const endDate = new Date(ey, em - 1, ed);
  let safety = 0;
  while (cursor <= endDate && safety < 62) {
    const year = cursor.getFullYear();
    const month = String(cursor.getMonth() + 1).padStart(2, '0');
    const day = String(cursor.getDate()).padStart(2, '0');
    result.push(`${year}-${month}-${day}`);
    cursor.setDate(cursor.getDate() + 1);
    safety += 1;
  }
  return result;
}

export function formatShortDate(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}`;
}

export function formatDisplayDate(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatDisplayDateTime(isoStr: string, fallbackDate: string): string {
  if (!isoStr) return formatDisplayDate(fallbackDate);
  const ms = Date.parse(isoStr);
  if (Number.isNaN(ms)) return formatDisplayDate(fallbackDate);
  const d = new Date(ms);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const hours = String(d.getHours()).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');
  return `${day}/${month}/${year} ${hours}:${mins}`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}
