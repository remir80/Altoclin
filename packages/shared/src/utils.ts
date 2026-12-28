export function formatDateBR(isoOrDate: string | Date, timeZone = 'America/Sao_Paulo'): string {
  const date = typeof isoOrDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)
    ? new Date(`${isoOrDate}T12:00:00Z`)
    : new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone,
  }).format(date);
}

export function formatTimeBR(isoOrDate: string | Date, timeZone = 'America/Sao_Paulo'): string {
  const date = new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(date);
}

export function formatDateTimeBR(isoOrDate: string | Date, timeZone = 'America/Sao_Paulo'): string {
  const date = new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) return '—';
  return `${formatDateBR(date, timeZone)} ${formatTimeBR(date, timeZone)}`;
}

export function formatCurrencyBRL(cents: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format((cents || 0) / 100);
}

export function maskCPF(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length !== 11) return raw;
  return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
}

export function normalizeDigits(raw: string): string {
  return raw.replace(/\D/g, '');
}

export function getClinicLocalDayAndTime(
  now: Date,
  timeZone: string
): { dayOfWeek: number; timeHHmm: string; dateYmd: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }

  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  const hour = map.hour === '24' ? '00' : map.hour;
  return {
    dayOfWeek: weekdayMap[map.weekday] ?? now.getUTCDay(),
    timeHHmm: `${hour}:${map.minute}`,
    dateYmd: `${map.year}-${map.month}-${map.day}`,
  };
}
