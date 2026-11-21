/**
 * Есть ли у процесса полные данные ICU. Сборка `small-icu` знает только
 * английский: название месяца по-русски она отдаст по-английски, без ошибки.
 * Поэтому проверяется результат форматирования, а не наличие `Intl`.
 */
export function detectFullIcu(): boolean {
  if (typeof Intl !== 'object' || typeof Intl.DateTimeFormat !== 'function') {
    return false;
  }
  try {
    const january = new Date(Date.UTC(2020, 0, 15));
    // small-icu отдаёт «January», полный — кириллицу («январь»; форма зависит от версии ICU).
    return /^[\u0430-\u044f\u0451]+$/.test(
      new Intl.DateTimeFormat('ru', { month: 'long', timeZone: 'UTC' }).format(january),
    );
  } catch {
    return false;
  }
}
