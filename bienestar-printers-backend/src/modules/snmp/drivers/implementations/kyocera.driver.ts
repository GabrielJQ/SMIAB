import { BaseSnmpDriver } from './base-snmp.driver';

export class KyoceraDriver extends BaseSnmpDriver {
  getBrand(): string {
    return 'Kyocera';
  }

  /**
   * @method getTotalPages
   * @description Usa el contador propietario de Kyocera definido en el perfil
   * (`1.3.6.1.4.1.1347.43.10.1.1.12.1.1`), que es el que responde de forma fiable en la red.
   *
   * Nota: se eliminó el intento previo al OID de facturación `1347.46.10.1.1.5.1`
   * porque devuelve `NoSuchName` en todas las Kyocera de la red, añadiendo latencia
   * (timeout x reintentos) sin aportar ningún dato.
   */

  async getModelName(session: any): Promise<string> {
    const model = await this.snmpGetStr(
      session,
      '1.3.6.1.4.1.1347.43.5.1.1.1.1',
    );
    return model?.trim() || 'Desconocido';
  }

  async getSerialNumber(session: any): Promise<string> {
    const serial = await this.snmpGetStr(
      session,
      '1.3.6.1.2.1.43.5.1.1.17.1',
    );
    return serial?.trim() || 'N/A';
  }
}
