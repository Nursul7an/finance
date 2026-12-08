/** Повторяющиеся события для Календаря iPhone: напоминания без сервера */
const pad = (n: number) => String(n).padStart(2, '0');

export function remindersIcs(opts: { sadaqaDay?: number; reviewDay?: number }): string {
  const now = new Date();
  const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}00Z`;
  const start = (day: number) => {
    const d = new Date(now.getFullYear(), now.getMonth() + (now.getDate() > day ? 1 : 0), day);
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  };
  const event = (uid: string, day: number, title: string, desc: string, hour: number) => [
    'BEGIN:VEVENT', `UID:${uid}@finance.local`, `DTSTAMP:${stamp}`, `DTSTART:${start(day)}T${pad(hour)}0000`, `DURATION:PT15M`,
    `RRULE:FREQ=MONTHLY;BYMONTHDAY=${day}`, `SUMMARY:${title}`, `DESCRIPTION:${desc}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${title}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT',
  ];
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Finance//RU', 'CALSCALE:GREGORIAN'];
  lines.push(...event('review', opts.reviewDay ?? 1, 'Finance: разбор месяца', 'Откройте Finance — готов разбор прошлого месяца.', 10));
  if (opts.sadaqaDay) lines.push(...event('sadaqa', opts.sadaqaDay, 'Finance: садака', 'Проверьте, выплачена ли садака за месяц.', 11));
  lines.push(...event('backup', 15, 'Finance: резервная копия', 'Сохраните резервную копию в Файлы (iCloud Drive).', 12));
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
