/**
 * El estado de inspección de cada extintor **en un mes**, calculado desde los
 * formularios de Sistemas de Emergencia (donde cada mes guarda la lista de
 * extintores revisados).
 *
 * Reemplaza, para el reporte, a la marca `extintor.inspeccionado`: esa marca
 * solo vale para el mes en curso (una tarea la pone en «no» a fin de mes), así
 * que al filtrar octubre mostraba lo de diciembre.
 *
 * Función pura: se prueba sin base de datos.
 */

export type EstadoExtintorDelMes =
  | 'inspeccionado'
  | 'con_observaciones'
  | 'no_inspeccionado';

/** Las verificaciones de la fila del extintor, con su nombre para mostrar. */
export const VERIFICACIONES_EXTINTOR = {
  inspeccionMensual: 'Inspección mensual',
  manguera: 'Manguera',
  cilindro: 'Cilindro',
  indicadorPresion: 'Indicador de presión',
  gatilloChavetaPrecinto: 'Gatillo, chaveta y precinto',
  senalizacionSoporte: 'Señalización y soporte',
} as const;

type Verificacion = keyof typeof VERIFICACIONES_EXTINTOR;

/** Una fila de extintor de un mes del formulario. */
export type RevisionExtintor = {
  codigo?: string | null;
  fechaInspeccion?: string | null;
  observaciones?: string | null;
} & Partial<Record<Verificacion, string | null>>;

export interface EstadoDelMes {
  estado: EstadoExtintorDelMes;
  fechaInspeccion?: string;
  /** Las verificaciones que salieron con X. */
  fallas: string[];
  observaciones?: string;
}

/**
 * «CAL 426», «CAL-426» y «cal426» son el mismo extintor: en los datos el
 * código aparece escrito de las tres formas. Se compara sin espacios, guiones
 * ni puntos, y en mayúsculas.
 */
export const normalizarCodigoExtintor = (codigo: unknown): string =>
  String(codigo ?? '')
    .replace(/[\s\-_.]+/g, '')
    .toUpperCase();

const NO_INSPECCIONADO: EstadoDelMes = {
  estado: 'no_inspeccionado',
  fallas: [],
};

function estadoDeRevision(r: RevisionExtintor): EstadoDelMes {
  const fallas = (Object.keys(VERIFICACIONES_EXTINTOR) as Verificacion[])
    .filter((v) => r[v] === 'X')
    .map((v) => VERIFICACIONES_EXTINTOR[v]);
  const observaciones = r.observaciones?.trim() || undefined;
  return {
    estado: fallas.length ? 'con_observaciones' : 'inspeccionado',
    fechaInspeccion: r.fechaInspeccion || undefined,
    fallas,
    observaciones,
  };
}

/**
 * El estado del mes por código de extintor (normalizado). Si un extintor
 * aparece más de una vez en el mes (dos formularios del mismo tag, o se
 * revisó dos veces), manda la revisión más reciente.
 */
export function estadosDelMes(
  revisiones: readonly RevisionExtintor[],
): Map<string, EstadoDelMes> {
  const ultima = new Map<string, RevisionExtintor>();
  for (const r of revisiones) {
    const codigo = normalizarCodigoExtintor(r.codigo);
    if (!codigo) continue;
    const previa = ultima.get(codigo);
    if (
      !previa ||
      (r.fechaInspeccion ?? '') >= (previa.fechaInspeccion ?? '')
    ) {
      ultima.set(codigo, r);
    }
  }
  return new Map(
    [...ultima].map(([codigo, r]) => [codigo, estadoDeRevision(r)]),
  );
}

/** El estado de un extintor en el mes: si no está en ninguna revisión, no se inspeccionó. */
export const estadoDeExtintor = (
  estados: Map<string, EstadoDelMes>,
  codigo: unknown,
): EstadoDelMes =>
  estados.get(normalizarCodigoExtintor(codigo)) ?? NO_INSPECCIONADO;

export interface ResumenDelMes {
  total: number;
  inspeccionados: number;
  conObservaciones: number;
  noInspeccionados: number;
}

export function resumenDelMes(estados: readonly EstadoDelMes[]): ResumenDelMes {
  const contar = (e: EstadoExtintorDelMes) =>
    estados.filter((x) => x.estado === e).length;
  return {
    total: estados.length,
    inspeccionados: contar('inspeccionado'),
    conObservaciones: contar('con_observaciones'),
    noInspeccionados: contar('no_inspeccionado'),
  };
}
