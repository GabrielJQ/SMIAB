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
}
