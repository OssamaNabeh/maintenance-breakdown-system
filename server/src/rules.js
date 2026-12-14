export class ApiError extends Error {
  constructor(status, code, message, field = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

export function normalizeArabic(text) {
  if (!text) return '';
  return String(text)
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase();
}

export function buildUniqueKey(machineName, description) {
  return `${normalizeArabic(machineName)} | ${normalizeArabic(description)}`;
}

export function getSettings(db) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    classification_threshold_minutes: Number(map.classification_threshold_minutes ?? 300),
    classification_boundary_rule: map.classification_boundary_rule === 'major' ? 'major' : 'minor',
    hours_per_day: Number(map.hours_per_day ?? 24),
  };
}

export function calculateDurationMinutes(startAt, endAt) {
  const start = new Date(startAt);
  const end = new Date(endAt);
  if (Number.isNaN(start.getTime())) {
    throw new ApiError(422, 'VALIDATION_FAILED', 'Invalid start date/time.', 'start_at');
  }
  if (Number.isNaN(end.getTime())) {
    throw new ApiError(422, 'VALIDATION_FAILED', 'Invalid end date/time.', 'end_at');
  }
  const diffMs = end.getTime() - start.getTime();
  if (diffMs < 0) {
    throw new ApiError(422, 'END_BEFORE_START', 'End date/time must not precede start date/time.', 'end_at');
  }
  return Math.round(diffMs / 60000);
}

export function extractDateOnly(isoOrDate) {
  if (!isoOrDate) return null;
  const s = String(isoOrDate).trim();
  const match = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function classifyBreakdown(durationMinutes, settings) {
  const threshold = settings.classification_threshold_minutes;
  if (durationMinutes < threshold) return 'Minor';
  if (durationMinutes > threshold) return 'Major';
  return settings.classification_boundary_rule === 'major' ? 'Major' : 'Minor';
}

export function getCalendarDays(year, month) {
  return new Date(year, month, 0).getDate();
}

export function getTodayDateString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getUpToDateRange(year, todayStr = getTodayDateString()) {
  const currentYear = Number(todayStr.slice(0, 4));
  const from = `${year}-01-01`;
  const to = year === currentYear ? todayStr : `${year}-12-31`;
  return { from, to, isCurrentYear: year === currentYear };
}

export function daysBetweenInclusive(fromStr, toStr) {
  const [fy, fm, fd] = fromStr.split('-').map(Number);
  const [ty, tm, td] = toStr.split('-').map(Number);
  const start = Date.UTC(fy, fm - 1, fd);
  const end = Date.UTC(ty, tm - 1, td);
  if (end < start) return 0;
  return Math.floor((end - start) / 86400000) + 1;
}

export function getAvailableMinutesForMonth(db, year, month, hoursPerDay, plantId = null) {
  const calDays = getCalendarDays(year, month);
  const row = db
    .prepare(
      `SELECT days_off FROM days_off_monthly
       WHERE COALESCE(plant_id, -1) = COALESCE(?, -1) AND year = ? AND month = ?`
    )
    .get(plantId, year, month);
  const daysOff = row ? Number(row.days_off) : 0;
  const workingDays = Math.max(0, calDays - daysOff);
  return {
    calendar_days: calDays,
    days_off: daysOff,
    working_days: workingDays,
    available_minutes: Math.round(workingDays * hoursPerDay * 60),
  };
}

export function getAvailableMinutesForUpToDate(db, year, rangeFrom, rangeTo, hoursPerDay) {
  const totalCalendarDays = daysBetweenInclusive(rangeFrom, rangeTo);
  const maxMonth = Number(rangeTo.slice(5, 7));
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(days_off), 0) AS total_off
       FROM days_off_monthly
       WHERE plant_id IS NULL AND year = ? AND month BETWEEN 1 AND ?`
    )
    .get(year, maxMonth);
  const daysOff = Number(row?.total_off ?? 0);
  const workingDays = Math.max(0, totalCalendarDays - daysOff);
  return {
    calendar_days: totalCalendarDays,
    days_off: daysOff,
    working_days: workingDays,
    available_minutes: Math.round(workingDays * hoursPerDay * 60),
  };
}

export const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'ابريل',
  'مايو',
  'يونيه',
  'يوليو',
  'اغسطس',
  'سبتمبر',
  'اكتوبر',
  'نوفمبر',
  'ديسمبر',
];
