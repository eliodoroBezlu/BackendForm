import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { InspectionsHerraEquiposService } from './inspection-herra-equipos.service';
import { InspectionHerraEquipos } from './schemas/inspection-herra-equipos.schema';
import { EquipmentTrackingService } from '../equipment-tracking/equipment-tracking.service';
import { TemplateConfigService } from '../equipment-tracking/template-config.service';
import { TemplateHerraEquiposService } from '../template-herra-equipos/template-herra-equipos.service';
import { Equipo } from '../equipos/schemas/equipo.schema';
import { ControlInteligenteService } from './control-inteligente.service';
import { ParadasPlantaService } from '../paradas-planta/paradas-planta.service';

/**
 * Solo se inspecciona un equipo operativo: un tecle sin certificación vigente
 * está «Inoperativo» y no debe usarse. El selector ya no lo ofrece; esto
 * cubre a quien llame a la API con el equipo igual.
 */
describe('InspectionsHerraEquiposService · solo equipos operativos', () => {
  const equipoId = new Types.ObjectId().toString();

  const construir = async (estado?: string, esMesDeParada = false) => {
    const guardar = jest.fn().mockImplementation(function (this: object) {
      return Promise.resolve({ ...this, _id: 'nueva' });
    });
    const modelo = jest.fn().mockImplementation((datos: object) => ({
      ...datos,
      save: guardar,
    }));
    const modulo = await Test.createTestingModule({
      providers: [
        InspectionsHerraEquiposService,
        {
          provide: ControlInteligenteService,
          useValue: { evaluar: jest.fn((i: unknown) => Promise.resolve(i)) },
        },
        {
          provide: ParadasPlantaService,
          useValue: {
            esMesDeParada: jest.fn().mockResolvedValue(esMesDeParada),
          },
        },
        {
          provide: getModelToken(Equipo.name),
          useValue: {
            findById: jest.fn(() => ({
              select: () => ({
                lean: () => ({
                  exec: () =>
                    Promise.resolve({ codigo: '210HS01', rfid: '', estado }),
                }),
              }),
            })),
          },
        },
        {
          provide: getModelToken(InspectionHerraEquipos.name),
          useValue: modelo,
        },
        {
          provide: EquipmentTrackingService,
          useValue: {
            registerInspectionWithAutoTracking: jest.fn(),
            registrarControlDeUsos: jest.fn(),
          },
        },
        TemplateConfigService,
        {
          provide: TemplateHerraEquiposService,
          useValue: { findByCode: jest.fn().mockResolvedValue(null) },
        },
      ],
    }).compile();
    return {
      servicio: modulo.get(InspectionsHerraEquiposService),
      modelo,
    };
  };

  const dto = {
    templateCode: '1.02.P06.F37', // pre-uso simple: sin seguimiento
    verification: { TAG: '210HS01' },
    submittedAt: new Date().toISOString(),
    equipo_id: equipoId,
  } as never;

  it.each(['Inoperativo', 'Mantenimiento', 'De Baja'])(
    'rechaza crear la inspección de un equipo «%s»',
    async (estado) => {
      const { servicio, modelo } = await construir(estado);
      await expect(servicio.create(dto)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(modelo).not.toHaveBeenCalled();
    },
  );

  it('rechaza uno de «Parada de planta» fuera de un mes de parada', async () => {
    const { servicio, modelo } = await construir('Parada de planta', false);
    await expect(servicio.create(dto)).rejects.toThrow(/mes de parada/);
    expect(modelo).not.toHaveBeenCalled();
  });

  it('deja crear la de uno de «Parada de planta» en un mes de parada', async () => {
    const { servicio, modelo } = await construir('Parada de planta', true);
    await servicio.create(dto);
    expect(modelo).toHaveBeenCalled();
  });

  it.each(['Operativo', undefined])(
    'deja crear la de un equipo «%s» (sin estado cuenta como operativo)',
    async (estado) => {
      const { servicio, modelo } = await construir(estado);
      await servicio.create(dto);
      expect(modelo).toHaveBeenCalled();
    },
  );
});
