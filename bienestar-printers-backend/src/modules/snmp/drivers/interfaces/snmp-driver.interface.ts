/**
 * @interface SnmpDriver
 * @description Define el contrato estándar que deben seguir todos los drivers de marcas de impresoras.
 * Permite que el SnmpService trabaje con abstracciones en lugar de implementaciones concretas (SOLID - DIP).
 */
export interface SnmpDriver {
  /**
   * @method getBrand
   * @returns {string} El nombre de la marca que maneja el driver.
   */
  getBrand(): string;

  /**
   * @method getTonerLevel
   * @description Obtiene el nivel de tóner normalizado (0-100).
   * Retorna null cuando el dispositivo no reporta un nivel válido.
   */
  getTonerLevel(session: any, oids: any): Promise<number | null>;

  /**
   * @method getTotalPages
   * @description Obtiene el contador total de impresiones.
   */
  getTotalPages(session: any, oids: any): Promise<number>;

  /**
   * @method getPrintOnlyPages
   * @description Contador solo de impresión (sin copias). null si el OID no aplica.
   */
  getPrintOnlyPages(session: any, oids: any): Promise<number | null>;

  /**
   * @method getCopyOnlyPages
   * @description Contador solo de copias. null si el OID no aplica.
   */
  getCopyOnlyPages(session: any, oids: any): Promise<number | null>;

  /**
   * @method getMaintenanceKitLevel
   * @description Obtiene el nivel del kit de mantenimiento (0-100) o null si no aplica.
   */
  getMaintenanceKitLevel(session: any, oids: any): Promise<number | null>;

  /**
   * @method getImageUnitLevel
   * @description Obtiene el nivel de la unidad de imagen (0-100) o null si no aplica.
   */
  getImageUnitLevel(session: any, oids: any): Promise<number | null>;

  /**
   * @method getModelName
   * @description Obtiene el nombre del modelo reportado por el dispositivo.
   */
  getModelName(session: any, oids: any): Promise<string>;

  /**
   * @method getSerialNumber
   * @description Obtiene el número de serie único del dispositivo.
   */
  getSerialNumber(session: any, oids: any): Promise<string>;
}
