import * as fs from 'fs';
import * as path from 'path';

/**
 * Verifica que las correcciones “alta/media ya hechas” siguen presentes en el código.
 */
describe('Correcciones futuras — verificación de listos', () => {
  const root = path.resolve(__dirname, '../../..');
  const snmpService = fs.readFileSync(
    path.join(root, 'src/modules/snmp/snmp.service.ts'),
    'utf8',
  );
  const appModule = fs.readFileSync(path.join(root, 'src/app.module.ts'), 'utf8');
  const gitignore = fs.readFileSync(path.join(root, '../.gitignore'), 'utf8');

  it('#2 log de lectura SNMP exitosa presente', () => {
    expect(snmpService).toContain('Lectura SNMP exitosa');
  });

  it('#3 errores de programación no se tratan como fallo de red', () => {
    expect(snmpService).toContain('TypeError');
    expect(snmpService).toContain('ReferenceError');
    expect(snmpService).toContain('Error de programación en lectura SNMP');
  });

  it('#4 EventEmitterModule.forRoot solo una vez', () => {
    const matches = appModule.match(/EventEmitterModule\.forRoot\(\)/g) || [];
    expect(matches).toHaveLength(1);
  });

  it('#5 existe .env.example', () => {
    expect(fs.existsSync(path.join(root, '.env.example'))).toBe(true);
  });

  it('#6 timeouts SNMP leen ConfigService', () => {
    expect(snmpService).toContain('SNMP_TIMEOUT_MS');
    expect(snmpService).toContain('SNMP_RETRIES');
  });

  it('#7 next-env.d.ts está en .gitignore', () => {
    expect(gitignore).toMatch(/next-env\.d\.ts/);
  });

  it('#9 helper de zona México está cableado', () => {
    expect(snmpService).toContain('getMexicoCityDate');
    expect(snmpService).toContain('MEXICO_CITY_TZ');
    expect(
      fs.existsSync(path.join(root, 'src/common/utils/mexico-time.ts')),
    ).toBe(true);
  });
});
