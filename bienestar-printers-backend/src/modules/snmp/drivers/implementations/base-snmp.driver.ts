import { SnmpDriver } from '../interfaces/snmp-driver.interface';
import { SnmpDriverConfig } from '../../constants/oids.constants';
import * as snmp from 'net-snmp';

/**
 * @class BaseSnmpDriver
 * @description Clase base abstracta que implementa la lógica común de lectura SNMP.
 * Proporciona métodos genéricos para evitar duplicidad de código en drivers específicos.
 */
export abstract class BaseSnmpDriver implements SnmpDriver {
  abstract getBrand(): string;

  /**
   * @method getTonerLevel
   * @description Implementación estándar: Lee el nivel actual y lo compara con el máximo para obtener el %.
   * Respeta los valores especiales del RFC 3805 (prtMarkerSupplies):
   *   -1 = otro / desconocido, -2 = sin restricción, -3 = algo presente pero sin nivel exacto.
   */
  async getTonerLevel(session: any, config: SnmpDriverConfig): Promise<number | null> {
    const current = await this.snmpGet(session, config.tonerLevel);

    // Valor especial o ausente: no podemos derivar un porcentaje fiable.
    if (current === null || current < 0) return null;

    const max = config.tonerMaxCapacity
      ? await this.snmpGet(session, config.tonerMaxCapacity)
      : 100;

    // Sin máximo válido no se puede normalizar: se descarta en lugar de guardar el valor crudo.
    if (max === null || max <= 0) return null;

    const percentage = Math.round((current / max) * 100);
    if (percentage < 0) return 0;
    return percentage > 100 ? 100 : percentage;
  }

  async getTotalPages(session: any, config: SnmpDriverConfig): Promise<number> {
    const total = await this.snmpGet(session, config.totalPages);
    if (total === null || total < 0) {
      throw new Error(`OID de páginas totales inválido (${config.totalPages})`);
    }
    return total;
  }

  async getPrintOnlyPages(
    session: any,
    config: SnmpDriverConfig,
  ): Promise<number | null> {
    return this.getOptionalCounter(session, config.printOnly);
  }

  async getCopyOnlyPages(
    session: any,
    config: SnmpDriverConfig,
  ): Promise<number | null> {
    return this.getOptionalCounter(session, config.copyOnly);
  }

  async getMaintenanceKitLevel(
    session: any,
    config: SnmpDriverConfig,
  ): Promise<number | null> {
    return this.getSupplyPercentage(
      session,
      config.maintenanceKit,
      config.maintenanceKitMax,
    );
  }

  async getImageUnitLevel(
    session: any,
    config: SnmpDriverConfig,
  ): Promise<number | null> {
    return this.getSupplyPercentage(
      session,
      config.imageUnit,
      config.imageUnitMax,
    );
  }

  async getModelName(session: any, oids: any): Promise<string> {
    // Implementación por defecto usando el OID de descripción del sistema o modelo si existe
    return 'Desconocido';
  }

  async getSerialNumber(session: any, oids: any): Promise<string> {
    return 'N/A';
  }

  /**
   * @method getOptionalCounter
   * @description Lee un contador opcional (impresión/copia). null si el OID no está
   * configurado o el dispositivo no lo expone.
   * @protected
   */
  protected async getOptionalCounter(
    session: any,
    oid: string | null,
  ): Promise<number | null> {
    if (!oid) return null;
    const value = await this.snmpGet(session, oid);
    if (value === null || value < 0) return null;
    return value;
  }

  /**
   * @method getSupplyPercentage
   * @description Lee un consumible (nivel actual + capacidad máxima) y lo normaliza a 0-100.
   * Devuelve null si el OID no existe o reporta un valor especial RFC 3805.
   * @protected
   */
  protected async getSupplyPercentage(
    session: any,
    levelOid: string | null,
    maxOid: string | null,
  ): Promise<number | null> {
    if (!levelOid) return null;

    const current = await this.snmpGet(session, levelOid);
    if (current === null || current < 0) return null;

    const max = maxOid ? await this.snmpGet(session, maxOid) : 100;
    if (max === null || max <= 0) return null;

    const percentage = Math.round((current / max) * 100);
    if (percentage < 0) return 0;
    return percentage > 100 ? 100 : percentage;
  }

  /**
   * @method snmpGet
   * @description Envuelve la llamada callback de net-snmp en una Promesa.
   * Detecta explícitamente los "varbind errors" (noSuchObject / noSuchInstance / endOfMibView),
   * que en SNMPv2c NO llegan como error de sesión sino como un varbind especial con value=null.
   * Retorna null cuando el OID no existe o no es numérico, en lugar de devolver 0 (Number(null)).
   * @protected
   */
  protected snmpGet(session: any, oid: string): Promise<number | null> {
    return new Promise((resolve, reject) => {
      session.get([oid], (error, varbinds) => {
        if (error) {
          return reject(error);
        }
        if (!varbinds || !varbinds[0] || snmp.isVarbindError(varbinds[0])) {
          return resolve(null);
        }
        const raw = varbinds[0].value;
        if (raw === null || raw === undefined) return resolve(null);
        const value = Number(raw);
        resolve(Number.isNaN(value) ? null : value);
      });
    });
  }

  /**
   * @method snmpGetStr
   * @description Versión para obtener strings (Modelo, Serie).
   * @protected
   */
  protected snmpGetStr(session: any, oid: string): Promise<string | null> {
    return new Promise((resolve, reject) => {
      session.get([oid], (error, varbinds) => {
        if (error) return reject(error);
        if (!varbinds || !varbinds[0] || snmp.isVarbindError(varbinds[0])) {
          return resolve(null);
        }
        const raw = varbinds[0].value;
        if (raw === null || raw === undefined) return resolve(null);
        resolve(raw.toString());
      });
    });
  }
}
