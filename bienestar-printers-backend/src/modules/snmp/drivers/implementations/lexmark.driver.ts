import { BaseSnmpDriver } from './base-snmp.driver';
import { SnmpDriverConfig } from '../../constants/oids.constants';
import * as snmp from 'net-snmp';

export class LexmarkDriver extends BaseSnmpDriver {
  getBrand(): string {
    return 'Lexmark';
  }

  /**
   * @method getTotalPages
   * @description Usa el contador estándar (Printer MIB) definido en el perfil.
   *
   * Nota: se eliminaron los OIDs de facturación Lexmark (`641.2.1.2.1.6.1` y
   * `641.6.4.2.1.1.4`). El primero devuelve el número de serie del equipo
   * (un string, no un contador) y el segundo `null`, por lo que sólo añadían
   * latencia y riesgo de datos erróneos.
   */

  async getModelName(session: any): Promise<string> {
    const model = await this.snmpGetStr(
      session,
      '1.3.6.1.2.1.25.3.2.1.3.1',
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

  /**
   * @method getTonerLevel
   * @description Implementación con descubrimiento dinámico del cartucho negro para Lexmark.
   */
  async getTonerLevel(session: any, config: SnmpDriverConfig): Promise<number | null> {
    const dynamicConfig = { ...config };

    try {
      const discoveryOids = [
        '1.3.6.1.2.1.43.11.1.1.6.1.1',
        '1.3.6.1.2.1.43.11.1.1.6.1.2',
        '1.3.6.1.2.1.43.11.1.1.6.1.3',
        '1.3.6.1.2.1.43.11.1.1.6.1.4',
        '1.3.6.1.2.1.43.11.1.1.6.1.5',
      ];

      const descriptions = await this.readMultipleOids(session, discoveryOids);

      const normalize = (str: string) =>
        str.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

      descriptions.forEach((desc, i) => {
        if (!desc) return;
        const d = normalize(desc.toString());
        const idx = i + 1;

        if (
          d.includes('cartucho') ||
          d.includes('negro') ||
          d.includes('black') ||
          d.includes('ner')
        ) {
          dynamicConfig.tonerLevel = `1.3.6.1.2.1.43.11.1.1.9.1.${idx}`;
          dynamicConfig.tonerMaxCapacity = `1.3.6.1.2.1.43.11.1.1.8.1.${idx}`;
        }
      });
    } catch (e) {
      // Si falla el descubrimiento, usamos los OIDs por defecto de la config
    }

    return super.getTonerLevel(session, dynamicConfig);
  }

  /**
   * @method readMultipleOids
   * @private Helper para leer múltiples OIDs en una sola sesión, ignorando varbind errors.
   */
  private readMultipleOids(session: any, oids: string[]): Promise<any[]> {
    return new Promise((resolve, reject) => {
      session.get(oids, (error, varbinds) => {
        if (error) return reject(error);
        resolve(
          (varbinds || []).map((vb) =>
            snmp.isVarbindError(vb) ? null : vb.value,
          ),
        );
      });
    });
  }
}
