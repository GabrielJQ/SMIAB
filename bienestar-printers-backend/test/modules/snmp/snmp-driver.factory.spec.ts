import { SnmpDriverFactory } from '../../../src/modules/snmp/drivers/snmp-driver.factory';
import { SNMP_DRIVERS_CONFIG } from '../../../src/modules/snmp/constants/oids.constants';

describe('SnmpDriverFactory', () => {
  it('selecciona Kyocera por sysDescr', () => {
    expect(SnmpDriverFactory.getDriver('KYOCERA Document Solutions ECOSYS').getBrand()).toBe(
      'Kyocera',
    );
  });

  it('selecciona Lexmark por sysDescr', () => {
    expect(SnmpDriverFactory.getDriver('Lexmark MX622ade').getBrand()).toBe('Lexmark');
  });

  it('cae a Generic si la marca no se reconoce', () => {
    expect(SnmpDriverFactory.getDriver('Unknown Printer OS').getBrand()).toBe('Generic');
  });
});

describe('OIDs de facturación (correcciones altas #1)', () => {
  const deadBillingOids = [
    '1.3.6.1.4.1.1347.46.10.1.1.5.1',
    '1.3.6.1.4.1.641.2.1.2.1.6.1',
    '1.3.6.1.4.1.641.6.4.2.1.1.4',
  ];

  it('no incluye OIDs de billing muertos en la configuración activa', () => {
    const serialized = JSON.stringify(SNMP_DRIVERS_CONFIG);
    for (const oid of deadBillingOids) {
      expect(serialized).not.toContain(oid);
    }
  });

  it('Kyocera expone print/copy KMCOMMON', () => {
    expect(SNMP_DRIVERS_CONFIG.kyocera.printOnly).toContain('1347.42.3.1.1.1.1.1');
    expect(SNMP_DRIVERS_CONFIG.kyocera.copyOnly).toContain('1347.42.3.1.1.1.1.2');
  });
});
