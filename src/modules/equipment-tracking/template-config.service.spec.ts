import { TemplateConfigService } from './template-config.service';

/**
 * Es una tabla de consulta con derivaciones — sin base de datos ni red—, así
 * que se prueba directamente, sin `Test.createTestingModule`.
 *
 * Lo que fija este spec es el **contrato de la tabla**: qué pasa con un código
 * que no está, y que las preguntas derivadas sigan respondiendo lo mismo
 * aunque alguien reordene las entradas.
 */
describe('TemplateConfigService', () => {
  const servicio = new TemplateConfigService();

  const PREUSO_TECLE = '3.04.P37.F24';
  const AMOLADORA = '1.02.P06.F39';
  const MAN_LIFT = '1.02.P06.F37';

  describe('getConfig', () => {
    it('devuelve la configuracion declarada del formulario', () => {
      const config = servicio.getConfig(AMOLADORA);

      expect(config.type).toBe('mensual');
      expect(config.intervalDays).toBe(30);
    });

    it('un codigo desconocido NO revienta: cae en pre-uso simple', () => {
      // Es la decision de diseno importante de esta tabla: una plantilla nueva
      // sin configurar sigue funcionando, solo que sin seguimiento especial.
      const config = servicio.getConfig('9.99.INVENTADO.F01');

      expect(config.type).toBe('pre-uso');
      expect(config.equipmentFieldName).toBe('TAG');
    });

    it('los tecles ya no estan en la tabla: su regla es el control de usos de la plantilla', () => {
      expect(servicio.getAllConfigs()[PREUSO_TECLE]).toBeUndefined();
      expect(servicio.getConfig(PREUSO_TECLE).type).toBe('pre-uso');
    });
  });

  describe('requiresTracking', () => {
    it('el pre-uso simple NO lleva seguimiento', () => {
      expect(servicio.requiresTracking(MAN_LIFT)).toBe(false);
    });

    it('los periodicos SI llevan seguimiento', () => {
      expect(servicio.requiresTracking(AMOLADORA)).toBe(true);
    });

    it('una plantilla sin configurar no lleva seguimiento', () => {
      expect(servicio.requiresTracking('9.99.INVENTADO.F01')).toBe(false);
    });
  });

  describe('getEquipmentFieldName', () => {
    it('cada formulario declara con que campo identifica su equipo', () => {
      // No es cosmetico: es el campo del que se lee el codigo para el
      // seguimiento. Si cambia, el equipo deja de reconocerse.
      expect(servicio.getEquipmentFieldName(AMOLADORA)).toBe(
        'IDENTIFICACIÓN INTERNA DEL EQUIPO',
      );
    });

    it('todas las entradas de la tabla declaran ese campo', () => {
      const sinCampo = Object.entries(servicio.getAllConfigs()).filter(
        ([, config]) => !config.equipmentFieldName,
      );

      expect(sinCampo).toEqual([]);
    });
  });
});
