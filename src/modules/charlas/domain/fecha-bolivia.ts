/**
 * Fechas en hora de Bolivia. La planta trabaja en hora de La Paz y el servidor
 * puede estar en UTC: una charla de las 21:00 del día 31 es de ese mes, no del
 * siguiente. TypeScript puro.
 */
export interface Mes {
  anio: number;
  /** 1–12 */
  mes: number;
}

/** Día en Bolivia como `AAAA-MM-DD`. */
export function diaEnBolivia(fecha: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/La_Paz',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(fecha);
}

/** Hora en Bolivia como `HH:mm`. */
export function horaEnBolivia(fecha: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/La_Paz',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(fecha);
}

export function mesDeDia(dia: string): Mes {
  return { anio: Number(dia.slice(0, 4)), mes: Number(dia.slice(5, 7)) };
}

export function sumarDias(dia: string, dias: number): string {
  const f = new Date(`${dia}T00:00:00Z`);
  f.setUTCDate(f.getUTCDate() + dias);
  return f.toISOString().slice(0, 10);
}

export function ultimoDiaDelMes({ anio, mes }: Mes): string {
  return new Date(Date.UTC(anio, mes, 0)).toISOString().slice(0, 10);
}

/** Negativo si `a` es anterior a `b`, 0 si es el mismo mes. */
export const compararMeses = (a: Mes, b: Mes): number =>
  a.anio * 12 + a.mes - (b.anio * 12 + b.mes);

/** `13/01/2027` a partir de `2027-01-13`. */
export const diaLegible = (dia: string): string =>
  dia.split('-').reverse().join('/');
