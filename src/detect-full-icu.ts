/**
 * Whether the process has full ICU data. A `small-icu` build knows only
 * English: it returns a month name requested in Russian in English, without an error.
 * That is why the formatting result is checked, not the presence of `Intl`.
 */
export function detectFullIcu(): boolean {
  if (typeof Intl !== 'object' || typeof Intl.DateTimeFormat !== 'function') {
    return false;
  }
  try {
    const january = new Date(Date.UTC(2020, 0, 15));
    // small-icu returns "January", a full one returns Cyrillic letters (the Russian name of the month;
    // its form depends on the ICU version). The class below is Cyrillic a–ya plus yo (U+0430–U+044F, U+0451).
    return /^[\u0430-\u044f\u0451]+$/.test(
      new Intl.DateTimeFormat('ru', { month: 'long', timeZone: 'UTC' }).format(january),
    );
  } catch {
    return false;
  }
}
