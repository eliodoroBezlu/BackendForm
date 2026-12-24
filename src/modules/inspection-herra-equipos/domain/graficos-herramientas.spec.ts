import {
  detalleDelArea,
  graficosHerramientas,
  historialDe,
  mesesHasta,
  type HerramientaDeGrafico,
  type InspeccionDeGrafico,
} from './graficos-herramientas';

const herramienta = (
  id: string,
  area: string,
  extra: Partial<HerramientaDeGrafico> = {},
): HerramientaDeGrafico => ({
  id,
  codigo: id.toUpperCase(),
  tipo: 'Amoladora',
  area,
  superintendencia: 'Mantenimiento',
  ...extra,
});

const inspeccion = (
  id: string,
  dia: string,
  equipos: string[],
  extra: Partial<InspeccionDeGrafico> = {},
): InspeccionDeGrafico => ({
  id,
  equipos,
  inoperativos: [],
  fecha: new Date(`${dia}T15:00:00Z`),
  mes: dia.slice(0, 7),
  inspector: 'Tarqui',
  fallas: [],
  ...extra,
});

const guarda = (equipo: string, observacion = '') => ({
  inoperativos: [equipo],
  fallas: [
    { pregunta: 'Guarda', respuesta: 'No', observacion, equipos: [equipo] },
  ],
});

const datos = {
  herramientas: [
    herramienta('a', 'Taller'),
    herramienta('b', 'Taller', { estado: 'Inoperativo' }),
    herramienta('c', 'Taller', { frecuencia: 'parada-de-planta' }),
    herramienta('d', 'Molienda'),
    herramienta('t', 'Molienda', { tipo: 'Tecle', vencimiento: '2026-12-10' }),
  ],
  inspecciones: [
    inspeccion('1', '2026-10-05', ['b'], guarda('b', 'floja')),
    inspeccion('2', '2026-11-03', ['b'], guarda('b')),
    inspeccion('3', '2026-11-04', ['d']),
    inspeccion('4', '2026-11-05', []),
  ],
  tiposMensuales: new Set(['Amoladora']),
  paradas: new Set(['2026-10']),
  mes: '2026-11',
};

describe('gráficos de herramientas', () => {
  const g = graficosHerramientas({
    ...datos,
    hoy: new Date('2026-11-20T12:00:00Z'),
  });

  it('resume el mes: la que quedó inoperativa cuenta como inspeccionada', () => {
    expect(g.resumen).toEqual({
      inspecciones: 3,
      esperadas: 3, // a, b y d; c es de parada y el tecle no es mensual
      alDia: 2,
      atrasadas: 1,
      inoperativas: 1,
      sinEquipoReconocido: 1,
    });
    expect(g.porArea).toEqual([
      { area: 'Taller', inspeccionadas: 1, atrasadas: 1 },
      { area: 'Molienda', inspeccionadas: 1, atrasadas: 0 },
    ]);
  });

  it('la tendencia no inventa meses sin datos y exige las de parada', () => {
    expect(g.tendencia).toHaveLength(12);
    expect(g.tendencia[9].porcentaje).toBeNull();
    // Octubre fue de parada: tocaban a, b (inspeccionada), c y d.
    expect(g.tendencia[10]).toEqual({
      mes: '2026-10',
      porcentaje: 25,
      esMesDeParada: true,
    });
    expect(g.tendencia[11].porcentaje).toBe(67);
  });

  it('cuenta reincidentes, preguntas y certificados', () => {
    expect(g.reincidentes).toEqual([{ id: 'b', codigo: 'B', veces: 2 }]);
    expect(g.preguntas).toEqual([{ pregunta: 'Guarda', veces: 1 }]);
    expect(g.certificaciones).toEqual({
      vencidas: 0,
      en30: 1,
      en60: 1,
      en90: 1,
    });
  });

  it('el detalle del área marca las atrasadas', () => {
    const filas = detalleDelArea(datos, 'Taller');
    expect(filas.map((f) => [f.codigo, f.inspecciones, f.atrasada])).toEqual([
      ['B', 1, false],
      ['A', 0, true],
      ['C', 0, false],
    ]);
    expect(filas[0].ultimaInspeccionId).toBe('2');
  });

  it('el historial dice desde cuándo está inoperativa', () => {
    const h = historialDe('b', 'Inoperativo', datos.inspecciones);
    expect(h).toMatchObject({
      inspecciones: 2,
      vecesInoperativa: 2,
      fallaMasRepetida: 'Guarda',
      inoperativaDesde: new Date('2026-10-05T15:00:00Z'),
    });
    expect(h.filas.map((f) => f.observacion)).toEqual(['Guarda', 'floja']);
    expect(
      historialDe('b', 'Operativo', datos.inspecciones).inoperativaDesde,
    ).toBeNull();
  });

  it('los meses cruzan el año', () => {
    expect(mesesHasta('2026-02', 3)).toEqual(['2025-12', '2026-01', '2026-02']);
  });
});
