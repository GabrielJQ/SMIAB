import { GenericDriver } from '../../../src/modules/snmp/drivers/implementations/generic.driver';
import { SNMP_DRIVERS_CONFIG } from '../../../src/modules/snmp/constants/oids.constants';

describe('BaseSnmpDriver.getTonerLevel (RFC 3805 / tóner -2)', () => {
  const driver = new GenericDriver();
  const config = SNMP_DRIVERS_CONFIG.generic;

  const mockSession = (values: Record<string, number | null>) => ({
    get: (oids: string[], cb: (err: Error | null, varbinds?: any[]) => void) => {
      const oid = oids[0];
      const value = values[oid];
      if (value === undefined) {
        return cb(null, [{ value: null }]);
      }
      cb(null, [{ value }]);
    },
  });

  it('devuelve null cuando cur=-2 (unknown del sensor)', async () => {
    const session = mockSession({
      [config.tonerLevel]: -2,
      [config.tonerMaxCapacity!]: -2,
    });
    await expect(driver.getTonerLevel(session, config)).resolves.toBeNull();
  });

  it('devuelve null cuando max=-2 aunque cur sea positivo', async () => {
    const session = mockSession({
      [config.tonerLevel]: 50,
      [config.tonerMaxCapacity!]: -2,
    });
    await expect(driver.getTonerLevel(session, config)).resolves.toBeNull();
  });

  it('normaliza porcentaje cuando cur/max son válidos', async () => {
    const session = mockSession({
      [config.tonerLevel]: 55,
      [config.tonerMaxCapacity!]: 100,
    });
    await expect(driver.getTonerLevel(session, config)).resolves.toBe(55);
  });
});
