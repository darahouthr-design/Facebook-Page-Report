import type { DailyReport, PageInteraction } from '../types/report';

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportReportsToCsv(reports: DailyReport[], filenamePrefix = 'fb-page-daily-reports'): void {
  const headers = [
    'កាលបរិច្ឆេទ (Date)',
    'ឈ្មោះ Page (Page Name)',
    'អ្នកចូល Chat (Chats)',
    'ចំនួន Comment (Comments)',
    'សរុប (Total)',
    'កំណត់ចំណាំ (Note)',
  ];

  const rows = reports.map((r) => [
    escapeCsvCell(r.date),
    escapeCsvCell(r.pageName),
    escapeCsvCell(r.chatCount),
    escapeCsvCell(r.commentCount),
    escapeCsvCell(r.chatCount + r.commentCount),
    escapeCsvCell(r.note || ''),
  ]);

  const csvContent = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const today = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `${filenamePrefix}-${today}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportInteractionsToCsv(pageName: string, interactions: PageInteraction[]): void {
  const headers = [
    'កាលបរិច្ឆេទ (Date)',
    'ម៉ោង (Time)',
    'ឈ្មោះ Page (Page Name)',
    'ប្រភេទ (Type)',
    'ឈ្មោះអ្នកប្រើប្រាស់ (User Name)',
    'ខ្លឹមសារ (Message)',
    'តំណភ្ជាប់ (Link)',
  ];

  const rows = interactions.map((item) => [
    escapeCsvCell(item.date),
    escapeCsvCell(item.occurredAt ? item.occurredAt.slice(11, 16) : ''),
    escapeCsvCell(pageName),
    escapeCsvCell(item.interactionType === 'chat' ? 'Chat' : 'Comment'),
    escapeCsvCell(item.actorName),
    escapeCsvCell(item.message || ''),
    escapeCsvCell(item.permalinkUrl || ''),
  ]);

  const csvContent =
    '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const today = new Date().toISOString().slice(0, 10);
  const safeSlug = pageName.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 30) || 'page';
  link.href = url;
  link.download = `fb-interactions-${safeSlug}-${today}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
