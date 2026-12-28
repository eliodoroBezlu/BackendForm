/**
 * Avance de las charlas de un mes y de una gestión, a partir de las metas y de
 * las listas **cerradas**. TypeScript puro.
 *
 * Se calcula siempre desde las listas y no con contadores que se van sumando:
 * así anular una lista o cerrarla dos veces no descuadra nada.
 */
import { compararMeses, mesDeDia, type Mes } from './fecha-bolivia';
import { DIFUSIONES_POR_CHARLA } from './tipos';
import { sinTildes } from '../../../common/utils/sin-tildes.util';

export interface MetaDelMes extends Mes {
  /** Ids de las charlas del PGR elegidas. */
  pgr: string[];
  /** Cuántas en total: las programadas más las que elige el facilitador. */
  hsdms: number;
  ambiente: number;
  /** Las que se fijaron para el mes, por su clave (`claveDeCharla`). */
  programadas?: { hsdms: string[]; ambiente: string[] };
}

export interface ListaCerrada extends Mes {
  tipo: 'pgr' | 'hsdms' | 'ambiente' | 'libre';
  charlaId?: string;
  tema?: string;
  /** Día en que se dio, `AAAA-MM-DD`. Puede ser posterior a su mes. */
  dia: string;
}

/**
 * Con qué se reconoce que una lista es de una charla programada: su hoja o, en
 * medio ambiente, el tema escrito (sin que importen tildes ni mayúsculas).
 */
export const claveDeCharla = (c: {
  charlaId?: string;
  tema?: string;
}): string => c.charlaId ?? sinTildes(c.tema ?? '');

/**
 * - `dada`: se dio dentro de su mes.
 * - `atrasada`: se dio, pero después de su mes.
 * - `falta`: el mes ya terminó y no se dio.
 * - `pendiente`: es de este mes y todavía hay tiempo.
 * - `por-venir`: es de un mes futuro.
 */
export type EstadoCharla =
  | 'dada'
  | 'atrasada'
  | 'falta'
  | 'pendiente'
  | 'por-venir';

export type SituacionMes =
  | 'completo'
  | 'incompleto'
  | 'en-curso'
  | 'por-venir'
  | 'sin-meta';

export interface AvanceMes extends Mes {
  pgr: EstadoCharla[];
  hsdms: EstadoCharla[];
  ambiente: EstadoCharla[];
  libres: number;
  /** Las que no se dieron, solo si el mes ya terminó. */
  faltan: number;
  situacion: SituacionMes;
}

const hecha = (e: EstadoCharla) => e === 'dada' || e === 'atrasada';

const sinDar = (mes: Mes, hoy: Mes): EstadoCharla => {
  const c = compararMeses(mes, hoy);
  if (c < 0) return 'falta';
  return c === 0 ? 'pendiente' : 'por-venir';
};

const segunElDia = (dia: string, mes: Mes): EstadoCharla =>
  compararMeses(mesDeDia(dia), mes) > 0 ? 'atrasada' : 'dada';

/** Una charla del PGR está completa cuando se dio las veces que toca. */
export function estadoCharlaPgr(
  dias: readonly string[],
  mes: Mes,
  hoy: Mes,
): EstadoCharla {
  if (dias.length < DIFUSIONES_POR_CHARLA) return sinDar(mes, hoy);
  const ultima = [...dias].sort()[DIFUSIONES_POR_CHARLA - 1];
  return segunElDia(ultima, mes);
}

/**
 * Charlas por número. Cada programada se cumple con la suya; las demás, y las
 * veces que se repite una, van a las que elige el facilitador. Las que pasan de
 * la meta también se muestran: se dieron de verdad y no se esconden.
 */
function porNumero(
  meta: number,
  programadas: readonly string[],
  listas: readonly ListaCerrada[],
  mes: Mes,
  hoy: Mes,
): EstadoCharla[] {
  const quedan = [...listas].sort((a, b) => a.dia.localeCompare(b.dia));
  const fijas = programadas.map((clave) => {
    const i = quedan.findIndex((l) => claveDeCharla(l) === clave);
    return i < 0
      ? sinDar(mes, hoy)
      : segunElDia(quedan.splice(i, 1)[0].dia, mes);
  });
  const dadas = quedan.map((l) => segunElDia(l.dia, mes));
  const faltantes = Math.max(0, meta - fijas.length - dadas.length);
  return [
    ...fijas,
    ...dadas,
    ...Array.from({ length: faltantes }, () => sinDar(mes, hoy)),
  ];
}

export function avanceDelMes(
  mes: Mes,
  meta: MetaDelMes | null,
  listas: readonly ListaCerrada[],
  hoy: Mes,
): AvanceMes {
  const delMes = listas.filter((l) => compararMeses(l, mes) === 0);
  const de = (tipo: ListaCerrada['tipo']) =>
    delMes.filter((l) => l.tipo === tipo);

  const pgr = (meta?.pgr ?? []).map((id) =>
    estadoCharlaPgr(
      de('pgr')
        .filter((l) => l.charlaId === id)
        .map((l) => l.dia),
      mes,
      hoy,
    ),
  );
  const [hsdms, ambiente] = (['hsdms', 'ambiente'] as const).map((tipo) =>
    porNumero(
      meta?.[tipo] ?? 0,
      meta?.programadas?.[tipo] ?? [],
      de(tipo),
      mes,
      hoy,
    ),
  );

  const todas = [...pgr, ...hsdms, ...ambiente];
  const faltan = todas.filter((e) => e === 'falta').length;

  return {
    anio: mes.anio,
    mes: mes.mes,
    pgr,
    hsdms,
    ambiente,
    libres: de('libre').length,
    faltan,
    situacion: situacion(todas, meta, mes, hoy),
  };
}

function situacion(
  todas: readonly EstadoCharla[],
  meta: MetaDelMes | null,
  mes: Mes,
  hoy: Mes,
): SituacionMes {
  const conMeta = !!meta && meta.pgr.length + meta.hsdms + meta.ambiente > 0;
  if (!conMeta) return 'sin-meta';
  if (todas.every(hecha)) return 'completo';
  const c = compararMeses(mes, hoy);
  if (c > 0) return 'por-venir';
  return c === 0 ? 'en-curso' : 'incompleto';
}

/** Cuántas se dieron de las que ya debían estar dadas. */
export function resumenHastaHoy(
  meses: readonly AvanceMes[],
  hoy: Mes,
): { dadas: number; debian: number } {
  const pasados = meses.filter((m) => compararMeses(m, hoy) < 0);
  const charlas = pasados.flatMap((m) => [...m.pgr, ...m.hsdms, ...m.ambiente]);
  return { dadas: charlas.filter(hecha).length, debian: charlas.length };
}
