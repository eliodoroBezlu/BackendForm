import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { EquipmentTrackingService } from './equipment-tracking.service';
import { TemplateConfigService } from './template-config.service';
import { EquipmentInspectionTracking } from './schemas/equipment-tracking.schema';
import { TemplateHerraEquiposService } from '../template-herra-equipos/template-herra-equipos.service';
import { EquiposService } from '../equipos/equipos.service';
import type { ControlDeUsos } from '../template-herra-equipos/domain/control-de-usos';

/**
 * El control de usos: la regla vive en la plantilla (no en el código), y la
 * cuenta va por equipo, con su código normalizado. Es lo que impide que un
 * tecle se use más de seis veces sin pasar por la inspección frecuente.
 *
 * El modelo de seguimiento está simulado: importa la decisión y la cuenta,
 * no cómo se guardan.
 */

const PREUSO = '3.04.P37.F24';
const FRECUENTE = '3.04.P37.F25';
const REGLA: ControlDeUsos = {
  activo: true,
  usos: 6,
  plantillaSiguiente: FRECUENTE,
};

interface Seguimiento {
  equipmentId: string;
  templateCode: string;
  preUsoCount?: number;
  preUsoInspections?: unknown[];
  needsFrecuenteInspection?: boolean;
  status?: string;
  save: jest.Mock;
}

/** Un modelo en memoria: `findOne` por (equipmentId, templateCode) y `new`. */
const modeloEnMemoria = (iniciales: Omit<Seguimiento, 'save'>[] = []) => {
  const docs: Seguimiento[] = iniciales.map((d) => ({
    ...d,
    save: jest.fn(),
  }));
  const buscar = (f: { equipmentId: string; templateCode: string }) =>
    docs.find(
      (d) =>
        d.equipmentId === f.equipmentId && d.templateCode === f.templateCode,
    ) ?? null;
  const modelo = jest.fn().mockImplementation((datos: Seguimiento) => {
    const doc: Seguimiento = { ...datos, save: jest.fn() };
    doc.save.mockImplementation(() => {
      if (!docs.includes(doc)) docs.push(doc);
      return Promise.resolve(doc);
    });
    return doc;
  });
  Object.assign(modelo, {
    findOne: jest.fn((f: { equipmentId: string; templateCode: string }) => ({
      exec: () => Promise.resolve(buscar(f)),
      select: () => ({
        lean: () => ({ exec: () => Promise.resolve(buscar(f)) }),
      }),
    })),
  });
  return { modelo, docs };
};

const construir = async (
  modelo: unknown,
  reglas: Record<string, ControlDeUsos>,
) => {
  const plantillas = {
    reglaPropia: jest.fn((c: string) => Promise.resolve(reglas[c] ?? null)),
    reglaQueExige: jest.fn((c: string) => {
      const previa = Object.entries(reglas).find(
        ([, r]) => r.activo && r.plantillaSiguiente === c,
      );
      return Promise.resolve(
        previa ? { plantilla: previa[0], control: previa[1] } : null,
      );
    }),
  };
  const modulo = await Test.createTestingModule({
    providers: [
      EquipmentTrackingService,
      TemplateConfigService,
      {
        provide: getModelToken(EquipmentInspectionTracking.name),
        useValue: modelo,
      },
      { provide: TemplateHerraEquiposService, useValue: plantillas },
      { provide: EquiposService, useValue: { findAll: jest.fn() } },
    ],
  }).compile();
  return modulo.get(EquipmentTrackingService);
};

describe('EquipmentTrackingService · control de usos', () => {
  describe('verificarControlDeUsos', () => {
    it('cuenta por el código normalizado: «210 hs 01» es 210HS01', async () => {
      const { modelo } = modeloEnMemoria([
        { equipmentId: '210HS01', templateCode: PREUSO, preUsoCount: 4 },
      ]);
      const servicio = await construir(modelo, { [PREUSO]: REGLA });

      const d = await servicio.verificarControlDeUsos({
        codigo: '210 hs 01',
        templateCode: PREUSO,
      });

      expect(d).toMatchObject({ aplica: true, redirigir: false, faltan: 2 });
    });

    it('con los usos completos, el pre-uso manda a la frecuente', async () => {
      const { modelo } = modeloEnMemoria([
        { equipmentId: '210HS01', templateCode: PREUSO, preUsoCount: 6 },
      ]);
      const servicio = await construir(modelo, { [PREUSO]: REGLA });

      await expect(
        servicio.verificarControlDeUsos({
          codigo: '210HS01',
          templateCode: PREUSO,
        }),
      ).resolves.toMatchObject({ abrir: FRECUENTE, redirigir: true });
    });

    it('la frecuente, sin historial, manda al pre-uso', async () => {
      const { modelo } = modeloEnMemoria();
      const servicio = await construir(modelo, { [PREUSO]: REGLA });

      await expect(
        servicio.verificarControlDeUsos({
          codigo: '210HS01',
          templateCode: FRECUENTE,
        }),
      ).resolves.toMatchObject({ abrir: PREUSO, redirigir: true, faltan: 6 });
    });

    it('una plantilla sin regla no aplica y no consulta la cuenta', async () => {
      const { modelo } = modeloEnMemoria();
      const servicio = await construir(modelo, {});

      await expect(
        servicio.verificarControlDeUsos({
          codigo: '210HS01',
          templateCode: '1.02.P06.F39',
        }),
      ).resolves.toMatchObject({ aplica: false, redirigir: false });
      expect(
        (modelo as unknown as { findOne: jest.Mock }).findOne,
      ).not.toHaveBeenCalled();
    });
  });

  describe('registrarControlDeUsos', () => {
    it('el pre-uso suma un uso y al sexto exige la frecuente', async () => {
      const { modelo, docs } = modeloEnMemoria([
        { equipmentId: '210HS01', templateCode: PREUSO, preUsoCount: 5 },
      ]);
      const servicio = await construir(modelo, { [PREUSO]: REGLA });

      await servicio.registrarControlDeUsos({
        codigo: '210hs01',
        templateCode: PREUSO,
        inspectionId: 'i6',
        inspector: 'jperez',
      });

      expect(docs[0]).toMatchObject({
        preUsoCount: 6,
        needsFrecuenteInspection: true,
        status: 'requires-frecuente',
      });
      expect(docs[0].save).toHaveBeenCalled();
    });

    it('el primer pre-uso de un equipo crea su cuenta', async () => {
      const { modelo, docs } = modeloEnMemoria();
      const servicio = await construir(modelo, { [PREUSO]: REGLA });

      await servicio.registrarControlDeUsos({
        codigo: '250 HS 064',
        templateCode: PREUSO,
        inspectionId: 'i1',
      });

      expect(docs).toHaveLength(1);
      expect(docs[0]).toMatchObject({
        equipmentId: '250HS064',
        templateCode: PREUSO,
        preUsoCount: 1,
      });
    });

    it('la frecuente pone en cero la cuenta del pre-uso', async () => {
      const { modelo, docs } = modeloEnMemoria([
        {
          equipmentId: '210HS01',
          templateCode: PREUSO,
          preUsoCount: 6,
          needsFrecuenteInspection: true,
          status: 'requires-frecuente',
        },
      ]);
      const servicio = await construir(modelo, { [PREUSO]: REGLA });

      await servicio.registrarControlDeUsos({
        codigo: '210HS01',
        templateCode: FRECUENTE,
        inspectionId: 'f1',
      });

      expect(docs[0]).toMatchObject({
        preUsoCount: 0,
        needsFrecuenteInspection: false,
        status: 'ok',
      });
    });

    it('sin código de equipo no anota nada', async () => {
      const { modelo, docs } = modeloEnMemoria();
      const servicio = await construir(modelo, { [PREUSO]: REGLA });

      await servicio.registrarControlDeUsos({
        codigo: '  ',
        templateCode: PREUSO,
        inspectionId: 'i1',
      });

      expect(docs).toHaveLength(0);
    });
  });

  describe('próxima inspección de una plantilla periódica', () => {
    const anotar = async (proximaInspeccion: Date | null) => {
      const { modelo, docs } = modeloEnMemoria();
      const servicio = await construir(modelo, {});
      await servicio.registerInspectionWithAutoTracking({
        inspectionId: 'i1',
        templateCode: '1.02.P06.F39',
        verificationData: {
          'IDENTIFICACIÓN INTERNA DEL EQUIPO': 'ZE-AM-CH-0001',
        },
        proximaInspeccion,
      });
      return (docs[0] as unknown as { nextDueDate: Date }).nextDueDate;
    };

    it('la fecha de la plantilla manda sobre los 30 días fijos', async () => {
      const primero = new Date('2027-01-01T04:00:00.000Z');
      expect(await anotar(primero)).toEqual(primero);
    });

    it('sin frecuencia en la plantilla, siguen los días fijos', async () => {
      const dias = ((await anotar(null)).getTime() - Date.now()) / 86_400_000;
      expect(Math.round(dias)).toBe(30);
    });
  });
});
