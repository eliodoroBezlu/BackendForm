import {
  avanceDelMes,
  estadoCharlaPgr,
  resumenHastaHoy,
  type ListaCerrada,
  type MetaDelMes,
} from './avance';

const enero = { anio: 2027, mes: 1 };
const abril = { anio: 2027, mes: 4 };
const julio = { anio: 2027, mes: 7 };
const meta = (m: Partial<MetaDelMes> = {}): MetaDelMes => ({
  ...enero,
  pgr: ['loto', 'altura'],
  hsdms: 2,
  ambiente: 1,
  ...m,
});
const lista = (
  tipo: ListaCerrada['tipo'],
  dia: string,
  charlaId?: string,
  mes = enero,
): ListaCerrada => ({ ...mes, tipo, dia, charlaId });

describe('estadoCharlaPgr', () => {
  it('con una sola difusión todavía no está completa', () => {
    expect(estadoCharlaPgr(['2027-01-06'], enero, enero)).toBe('pendiente');
    expect(estadoCharlaPgr(['2027-01-06'], enero, julio)).toBe('falta');
  });

  it('con las dos dentro del mes está dada', () => {
    expect(estadoCharlaPgr(['2027-01-13', '2027-01-06'], enero, julio)).toBe(
      'dada',
    );
  });

  it('si la 2ª cayó en el mes siguiente, cuenta para su mes como atrasada', () => {
    expect(estadoCharlaPgr(['2027-04-29', '2027-05-06'], abril, julio)).toBe(
      'atrasada',
    );
  });

  it('una 3ª difusión posterior no convierte en atrasada la que se cumplió', () => {
    expect(
      estadoCharlaPgr(['2027-01-06', '2027-01-13', '2027-02-03'], enero, julio),
    ).toBe('dada');
  });
});

describe('avanceDelMes', () => {
  it('separa cada charla y cuenta las que faltaron', () => {
    const r = avanceDelMes(
      enero,
      meta(),
      [
        lista('pgr', '2027-01-06', 'loto'),
        lista('pgr', '2027-01-13', 'loto'),
        lista('pgr', '2027-01-14', 'altura'),
        lista('hsdms', '2027-01-05'),
        lista('ambiente', '2027-02-02'),
        lista('libre', '2027-01-04'),
        lista('libre', '2027-01-09'),
      ],
      julio,
    );
    expect(r.pgr).toEqual(['dada', 'falta']);
    expect(r.hsdms).toEqual(['dada', 'falta']);
    expect(r.ambiente).toEqual(['atrasada']);
    expect(r.libres).toBe(2);
    expect(r.faltan).toBe(2);
    expect(r.situacion).toBe('incompleto');
  });

  it('lo que falta del mes en curso es pendiente, no faltante', () => {
    const r = avanceDelMes(enero, meta(), [], enero);
    expect(r.faltan).toBe(0);
    expect(r.situacion).toBe('en-curso');
    expect(new Set([...r.pgr, ...r.hsdms, ...r.ambiente])).toEqual(
      new Set(['pendiente']),
    );
  });

  it('un mes futuro queda por venir', () => {
    expect(avanceDelMes(julio, meta(julio), [], enero).situacion).toBe(
      'por-venir',
    );
  });

  it('las charlas de más también se muestran', () => {
    const r = avanceDelMes(
      enero,
      meta({ pgr: [], hsdms: 1, ambiente: 0 }),
      [lista('hsdms', '2027-01-05'), lista('hsdms', '2027-01-08')],
      julio,
    );
    expect(r.hsdms).toEqual(['dada', 'dada']);
    expect(r.situacion).toBe('completo');
  });

  it('sin meta configurada no hay nada incompleto', () => {
    const r = avanceDelMes(enero, null, [lista('libre', '2027-01-04')], julio);
    expect(r).toMatchObject({ situacion: 'sin-meta', faltan: 0, libres: 1 });
  });

  it('ignora las listas de otros meses', () => {
    const r = avanceDelMes(
      enero,
      meta({ pgr: [], hsdms: 0 }),
      [lista('ambiente', '2027-04-02', undefined, abril)],
      julio,
    );
    expect(r.ambiente).toEqual(['falta']);
  });
});

describe('resumenHastaHoy', () => {
  it('compara solo los meses que ya terminaron', () => {
    const meses = [
      avanceDelMes(
        enero,
        meta({ pgr: [] }),
        [lista('hsdms', '2027-01-05'), lista('ambiente', '2027-01-06')],
        julio,
      ),
      avanceDelMes(julio, meta({ ...julio }), [], julio),
    ];
    expect(resumenHastaHoy(meses, julio)).toEqual({ dadas: 2, debian: 3 });
  });
});
