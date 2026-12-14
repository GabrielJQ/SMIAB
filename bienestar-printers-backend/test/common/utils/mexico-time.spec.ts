import {
  getMexicoCityDate,
  getMexicoCityDateString,
  MEXICO_CITY_TZ,
} from '../../../src/common/utils/mexico-time';

describe('mexico-time', () => {
  it('exporta la zona operativa CDMX', () => {
    expect(MEXICO_CITY_TZ).toBe('America/Mexico_City');
  });

  it('getMexicoCityDateString usa formato YYYY-MM-DD', () => {
    const s = getMexicoCityDateString(new Date('2026-12-14T18:00:00.000Z'));
    expect(s).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('getMexicoCityDate devuelve un Date válido', () => {
    const d = getMexicoCityDate(new Date('2026-12-14T18:00:00.000Z'));
    expect(d).toBeInstanceOf(Date);
    expect(Number.isNaN(d.getTime())).toBe(false);
  });
});
