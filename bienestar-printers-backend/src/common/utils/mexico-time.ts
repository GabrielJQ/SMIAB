/** Zona horaria operativa de SMIAB (barridos, cierres, logs diarios). */
export const MEXICO_CITY_TZ = 'America/Mexico_City';

/**
 * Fecha “civil” en Ciudad de México a partir de un instante UTC.
 * Útil para cronología de días hábiles y ventanas de cierre mensual.
 */
export function getMexicoCityDate(date: Date = new Date()): Date {
  return new Date(date.toLocaleString('en-US', { timeZone: MEXICO_CITY_TZ }));
}

/** YYYY-MM-DD en zona México (comparar logs diarios). */
export function getMexicoCityDateString(date: Date = new Date()): string {
  return date.toLocaleDateString('en-CA', { timeZone: MEXICO_CITY_TZ });
}
