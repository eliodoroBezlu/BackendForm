/**
 * Calendario de paradas de planta: los meses en que hay parada. Es de toda la
 * planta (no por área) y se anota por mes, que es como trabaja la cobertura.
 *
 * TypeScript puro.
 */

export interface MesDelAño {
  anio: number;
  /** 1–12 */
  mes: number;
}

/** El mes en Bolivia: la planta trabaja en hora de La Paz, no en la del servidor. */
export function mesEnBolivia(fecha: Date = new Date()): MesDelAño {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/La_Paz',
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(fecha);
  const valor = (tipo: string) =>
    Number(partes.find((p) => p.type === tipo)?.value);
  return { anio: valor('year'), mes: valor('month') };
}

export const esMesDeParada = (
  paradas: readonly MesDelAño[],
  { anio, mes }: MesDelAño,
): boolean => paradas.some((p) => p.anio === anio && p.mes === mes);
