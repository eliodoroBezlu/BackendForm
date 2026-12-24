/**
 * Estados de un equipo del inventario y si se inspecciona en un mes.
 *
 * - **Operativo** (o sin estado, como lo trata todo el inventario): se inspecciona.
 * - **Inoperativo**, **Mantenimiento** y **De Baja**: no se puede usar, no se
 *   inspecciona y no cuenta como pendiente.
 * - **Parada de planta**: se usa en las paradas. Solo se inspecciona —y ahí sin
 *   excepción— en un mes marcado como parada de planta; los demás meses queda
 *   reservado y tampoco cuenta como pendiente.
 *
 * Aparte del estado, a cada herramienta se le pregunta una vez su frecuencia:
 * la de **parada de planta** se comporta como el estado del mismo nombre aunque
 * esté Operativa; la de **uso cotidiano** se inspecciona cada mes.
 *
 * TypeScript puro: lo comparten el guardado de la inspección y la cobertura.
 */

export type ClaseDeEstado =
  | 'operativo'
  | 'inoperativo'
  | 'mantenimiento'
  | 'de-baja'
  | 'parada-de-planta';

export const FRECUENCIAS_DE_INSPECCION = [
  'cotidiano',
  'parada-de-planta',
] as const;
export type FrecuenciaDeEquipo = (typeof FRECUENCIAS_DE_INSPECCION)[number];

const sinTildes = (t: string): string =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/**
 * La clase del estado tal como esté escrito. Un estado desconocido cuenta como
 * inoperativo: ante la duda, no se ofrece para inspeccionar.
 */
export function claseDeEstado(
  estado: string | null | undefined,
): ClaseDeEstado {
  const e = sinTildes(estado ?? '');
  if (!e || e === 'operativo') return 'operativo';
  if (e === 'mantenimiento' || e === 'en mantenimiento') return 'mantenimiento';
  if (e === 'de baja' || e === 'dado de baja' || e === 'baja') return 'de-baja';
  if (e === 'parada de planta' || e === 'parada') return 'parada-de-planta';
  return 'inoperativo';
}

/** Si el equipo se inspecciona en un mes (y si ese mes es de parada de planta). */
export function seInspecciona(
  estado: string | null | undefined,
  esMesDeParada: boolean,
  frecuencia?: string | null,
): boolean {
  const clase = claseDeEstado(estado);
  if (clase === 'parada-de-planta') return esMesDeParada;
  if (clase !== 'operativo') return false;
  return frecuencia !== 'parada-de-planta' || esMesDeParada;
}

/** Si ya se sabe cada cuánto se inspecciona (no hay que preguntarlo). */
export const tieneFrecuenciaDefinida = (
  estado: string | null | undefined,
  frecuencia: string | null | undefined,
): boolean =>
  FRECUENCIAS_DE_INSPECCION.includes(frecuencia as FrecuenciaDeEquipo) ||
  claseDeEstado(estado) === 'parada-de-planta';
