import {
  coberturaDelMes,
  type EquipoDeCobertura,
  type InspeccionDeCobertura,
} from './cobertura-del-mes';
import { claveDeCodigo, codigosDeInspeccion } from './codigos-de-inspeccion';

describe('códigos de una inspección', () => {
  it('compara sin separadores ni ceros a la izquierda', () => {
    expect(claveDeCodigo('ZE-AM-TG-0018')).toBe(claveDeCodigo('ZEAMTG018'));
    expect(claveDeCodigo(' ze am tg 18 ')).toBe('ZEAMTG18');
    expect(claveDeCodigo('W04')).not.toBe(claveDeCodigo('W40'));
  });

  it('lee el código del campo de la plantilla, o el conocido', () => {
    expect(
      codigosDeInspeccion({
        templateCode: '1.02.P06.F39',
        verification: { 'IDENTIFICACIÓN INTERNA DEL EQUIPO': ' CWS-01 ' },
      }),
    ).toEqual(['CWS-01']);
    expect(
      codigosDeInspeccion(
        { templateCode: 'X', verification: { 'CÓDIGO  PROPIO': 'A1' } },
        'CÓDIGO PROPIO',
      ),
    ).toEqual(['A1']);
  });

  it('en el SPCC da un código por elemento, sin los «no aplica»', () => {
    expect(
      codigosDeInspeccion({
        templateCode: '1.02.P06.F19',
        outOfService: {
          codArnes: 'AR-1',
          codConector: 'N/A',
          codAutoRetractil: 'AU-2',
        },
      }),
    ).toEqual(['AR-1', 'AU-2']);
  });
});

describe('cobertura del mes', () => {
  const equipo = (
    id: string,
    codigo: string,
    extra: Partial<EquipoDeCobertura> = {},
  ): EquipoDeCobertura => ({
    id,
    codigo,
    ...extra,
  });
  const insp = (
    id: string,
    codigos: string[],
    fecha: string,
    extra: Partial<InspeccionDeCobertura> = {},
  ): InspeccionDeCobertura => ({
    id,
    codigos,
    fecha: new Date(fecha),
    ...extra,
  });

  const delArea = [
    equipo('a', 'ZE-AM-TG-0018'),
    equipo('b', 'ZE-AM-TG-0031'),
    equipo('c', 'ZE-AM-TG-0040', { numSerie: '3601G9H0E0' }),
    equipo('d', 'ZE-AM-TG-0050', { estado: 'Inoperativo' }),
    equipo('e', 'ZE-AM-TG-0060', { estado: 'Mantenimiento' }),
    equipo('f', 'ZE-AM-TG-0070', { estado: 'De Baja' }),
    equipo('g', 'ZE-AM-TG-0080', { estado: 'Parada de planta' }),
  ];
  const otraArea = equipo('z', 'ZE-AM-FL-0001');
  const inventario = [...delArea, otraArea];

  const calcular = (
    delMes: InspeccionDeCobertura[],
    esMesDeParada = false,
    anteriores: InspeccionDeCobertura[] = [],
  ) =>
    coberturaDelMes({
      equiposDelArea: delArea,
      inventario,
      delMes,
      idsDelArea: new Set(delMes.map((i) => i.id)),
      anteriores,
      esMesDeParada,
    });

  it('cuenta como inspeccionado el equipo reconocido por código, serie o elección', () => {
    const c = calcular([
      insp('1', ['ZEAMTG018'], '2026-11-03'),
      insp('2', ['3601G9H0E0'], '2026-11-04'),
      insp('3', [], '2026-11-05', { equipoId: 'b' }),
    ]);
    expect(c.esperados).toBe(3);
    expect(c.inspeccionados).toBe(3);
    expect(c.pendientes).toEqual([]);
  });

  it('separa los que no se esperan, y exige los de parada en el mes de parada', () => {
    const normal = calcular([]);
    expect(normal.esperados).toBe(3);
    expect(normal.noSeEsperan).toEqual({
      inoperativos: 1,
      mantenimiento: 1,
      deBaja: 1,
      paradaDePlanta: 1,
    });

    const deParada = calcular([], true);
    expect(deParada.esperados).toBe(4);
    expect(deParada.noSeEsperan.paradaDePlanta).toBe(0);
    expect(deParada.pendientes.map((p) => p.codigo)).toContain('ZE-AM-TG-0080');
  });

  it('ordena los pendientes: primero los nunca inspeccionados, luego los más atrasados', () => {
    const c = calcular([], false, [
      insp('v1', ['ZE-AM-TG-0018'], '2026-09-20'),
      insp('v2', ['ZE-AM-TG-0040'], '2026-10-01'),
      insp('v3', ['ZE-AM-TG-0018'], '2026-10-15'),
    ]);
    expect(
      c.pendientes.map((p) => [
        p.codigo,
        p.ultimaInspeccion?.toISOString().slice(0, 10) ?? null,
      ]),
    ).toEqual([
      ['ZE-AM-TG-0031', null],
      ['ZE-AM-TG-0040', '2026-10-01'],
      ['ZE-AM-TG-0018', '2026-10-15'],
    ]);
  });

  it('lista aparte las inspecciones del área sin equipo reconocido', () => {
    const c = coberturaDelMes({
      equiposDelArea: delArea,
      inventario,
      delMes: [
        insp('1', ['W04'], '2026-11-03', { inspector: 'Ana' }),
        insp('2', ['ZE-AM-FL-0001'], '2026-11-04'), // de otra área, pero reconocido
        insp('3', ['XX-99'], '2026-11-05'), // no es de esta área
      ],
      idsDelArea: new Set(['1', '2']),
      anteriores: [],
      esMesDeParada: false,
    });
    expect(c.sinEquipoReconocido).toEqual([
      {
        id: '1',
        codigos: ['W04'],
        fecha: new Date('2026-11-03'),
        inspector: 'Ana',
      },
    ]);
  });
});
