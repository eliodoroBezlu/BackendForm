import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { BadRequestException } from '@nestjs/common';
import { InspeccionesEmergenciaService } from './inspecciones-emergencia.service';
import { FormularioInspeccionEmergencia } from './schemas/inspeccion-emergencia.schema';
import { ExtintorService } from '../extintor/extintor.service';
import { Area } from '../area/schemas/area.schema';

/**
 * El reporte de extintores por mes: el estado sale de los formularios de ese
 * mes y año, no de la marca `inspeccionado` del extintor (que solo vale para
 * el mes en curso).
 */
describe('InspeccionesEmergenciaService · extintoresDelMes', () => {
  const bien = {
    inspeccionMensual: '✓',
    manguera: '✓',
    cilindro: '✓',
    indicadorPresion: '✓',
    gatilloChavetaPrecinto: '✓',
    senalizacionSoporte: '✓',
  };

  const construir = async (formularios: unknown[]) => {
    const find = jest.fn().mockReturnValue({
      select: () => ({
        lean: () => ({ exec: () => Promise.resolve(formularios) }),
      }),
    });
    const modulo = await Test.createTestingModule({
      providers: [
        InspeccionesEmergenciaService,
        {
          provide: getModelToken(FormularioInspeccionEmergencia.name),
          useValue: { find },
        },
        {
          provide: ExtintorService,
          useValue: {
            findByArea: jest.fn().mockResolvedValue({
              extintores: [
                // La marca vieja dice «no» en los tres: no debe importar.
                {
                  _id: '1',
                  CodigoExtintor: 'PMS-341',
                  area: 'Molienda',
                  inspeccionado: false,
                  activo: true,
                },
                {
                  _id: '2',
                  CodigoExtintor: 'TM-95',
                  area: 'Molienda',
                  inspeccionado: false,
                  activo: true,
                },
                {
                  _id: '3',
                  CodigoExtintor: 'MSP-331',
                  area: 'Molienda',
                  inspeccionado: false,
                  activo: true,
                },
              ],
            }),
            findByCodigosIncluyendoBaja: jest.fn((codigos: string[]) =>
              Promise.resolve(
                codigos.includes('VIEJO-1')
                  ? [
                      {
                        _id: '9',
                        CodigoExtintor: 'VIEJO-1',
                        area: 'Molienda',
                        activo: false,
                      },
                    ]
                  : [],
              ),
            ),
          },
        },
        { provide: getModelToken(Area.name), useValue: {} },
      ],
    }).compile();
    return { servicio: modulo.get(InspeccionesEmergenciaService), find };
  };

  it('calcula el estado de cada extintor con los formularios de ese mes', async () => {
    const { servicio, find } = await construir([
      {
        meses: {
          OCTUBRE: {
            inspeccionesExtintor: [
              { codigo: 'PMS-341', fechaInspeccion: '2026-10-05', ...bien },
              {
                codigo: 'TM-95',
                fechaInspeccion: '2026-10-05',
                ...bien,
                cilindro: 'X',
              },
            ],
          },
        },
      },
    ]);

    const r = await servicio.extintoresDelMes('Molienda', 'OCTUBRE', 2026);

    expect(r.extintores.map((e) => [e.CodigoExtintor, e.estadoMes])).toEqual([
      ['PMS-341', 'inspeccionado'],
      ['TM-95', 'con_observaciones'],
      ['MSP-331', 'no_inspeccionado'],
    ]);
    expect(r.extintores[1].fallas).toEqual(['Cilindro']);
    expect(r.resumen).toEqual({
      total: 3,
      inspeccionados: 1,
      conObservaciones: 1,
      noInspeccionados: 1,
    });
    // Busca en el semestre y el año pedidos, sin los formularios archivados.
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        año: 2026,
        periodo: 'JULIO-DICIEMBRE',
        estado: { $ne: 'archivado' },
      }),
    );
  });

  it('incluye al que se revisó ese mes en el área aunque hoy esté dado de baja', async () => {
    const { servicio } = await construir([
      {
        area: 'molienda',
        meses: {
          OCTUBRE: {
            inspeccionesExtintor: [
              { codigo: 'VIEJO-1', fechaInspeccion: '2026-10-05', ...bien },
            ],
          },
        },
      },
    ]);

    const r = await servicio.extintoresDelMes('Molienda', 'OCTUBRE', 2026);

    expect(
      r.extintores.find((e) => e.CodigoExtintor === 'VIEJO-1'),
    ).toMatchObject({ activo: false, estadoMes: 'inspeccionado' });
    expect(r.resumen.total).toBe(4);
  });

  it('un mes sin formularios deja a todos como no inspeccionados', async () => {
    const { servicio } = await construir([]);
    const r = await servicio.extintoresDelMes('Molienda', 'DICIEMBRE', 2026);
    expect(r.resumen.noInspeccionados).toBe(3);
  });

  it('rechaza un mes o un año que no valen', async () => {
    const { servicio } = await construir([]);
    await expect(
      servicio.extintoresDelMes('Molienda', 'OCTUBRES', 2026),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      servicio.extintoresDelMes('Molienda', 'OCTUBRE', Number.NaN),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
