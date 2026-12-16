import type { DailyReport } from '../types/report';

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
