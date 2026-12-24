import {
  estadoDeExtintor,
  estadosDelMes,
  normalizarCodigoExtintor,
  resumenDelMes,
} from './estado-extintores-del-mes';

const todoBien = {
  inspeccionMensual: '✓',
  manguera: '✓',
  cilindro: '✓',
  indicadorPresion: '✓',
  gatilloChavetaPrecinto: '✓',
  senalizacionSoporte: '✓',
};

describe('estado de los extintores en un mes', () => {
  it('un extintor revisado con todo en ✓ está inspeccionado, con su fecha', () => {
    const estados = estadosDelMes([
      { codigo: 'PMS-341', fechaInspeccion: '2026-10-05', ...todoBien },
    ]);
    expect(estadoDeExtintor(estados, 'PMS-341')).toEqual({
      estado: 'inspeccionado',
      fechaInspeccion: '2026-10-05',
      fallas: [],
      observaciones: undefined,
    });
  });

  it('una X en cualquier verificación lo deja con observaciones y dice cuál', () => {
    const estados = estadosDelMes([
      {
        codigo: 'PMS-341',
        fechaInspeccion: '2026-10-05',
        ...todoBien,
        manguera: 'X',
        indicadorPresion: 'X',
        observaciones: ' manguera rajada ',
      },
    ]);
    expect(estadoDeExtintor(estados, 'PMS-341')).toMatchObject({
      estado: 'con_observaciones',
      fallas: ['Manguera', 'Indicador de presión'],
      observaciones: 'manguera rajada',
    });
  });

  it('N/A no es una falla', () => {
    const estados = estadosDelMes([
      { codigo: 'A', ...todoBien, manguera: 'N/A' },
    ]);
    expect(estadoDeExtintor(estados, 'A').estado).toBe('inspeccionado');
  });

  it('el que no aparece en el mes no se inspeccionó', () => {
    const estados = estadosDelMes([{ codigo: 'A', ...todoBien }]);
    expect(estadoDeExtintor(estados, 'B')).toEqual({
      estado: 'no_inspeccionado',
      fallas: [],
    });
  });

  it('el código se compara sin espacios, guiones ni mayúsculas', () => {
    expect(normalizarCodigoExtintor(' pms 341 ')).toBe('PMS341');
    expect(normalizarCodigoExtintor('CAL-426')).toBe(
      normalizarCodigoExtintor('cal 426'),
    );
    const estados = estadosDelMes([{ codigo: 'pms 341', ...todoBien }]);
    expect(estadoDeExtintor(estados, 'PMS341').estado).toBe('inspeccionado');
  });

  it('si aparece dos veces en el mes, manda la revisión más reciente', () => {
    const estados = estadosDelMes([
      { codigo: 'A', fechaInspeccion: '2026-10-20', ...todoBien },
      {
        codigo: 'A',
        fechaInspeccion: '2026-10-05',
        ...todoBien,
        cilindro: 'X',
      },
    ]);
    expect(estadoDeExtintor(estados, 'A')).toMatchObject({
      estado: 'inspeccionado',
      fechaInspeccion: '2026-10-20',
    });
  });

  it('las filas sin código no cuentan', () => {
    expect(estadosDelMes([{ codigo: '', ...todoBien }]).size).toBe(0);
  });

  it('el resumen cuenta cada estado', () => {
    const estados = estadosDelMes([
      { codigo: 'A', ...todoBien },
      { codigo: 'B', ...todoBien, cilindro: 'X' },
    ]);
    const lista = ['A', 'B', 'C'].map((c) => estadoDeExtintor(estados, c));
    expect(resumenDelMes(lista)).toEqual({
      total: 3,
      inspeccionados: 1,
      conObservaciones: 1,
      noInspeccionados: 1,
    });
  });
});
