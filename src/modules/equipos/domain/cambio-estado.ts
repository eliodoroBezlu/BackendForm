/**
 * Cambiar a mano el estado de un equipo, siempre con su porqué. TypeScript puro.
 */
import { claseDeEstado } from './estado-equipo';

/** Lo que se puede elegir. «Parada de planta» es una frecuencia, no un estado. */
export const ESTADOS_ELEGIBLES = [
  'Operativo',
  'Mantenimiento',
  'Inoperativo',
  'De Baja',
] as const;

export const MOTIVOS_DE_CAMBIO = [
  'Reparado',
  'Certificación renovada',
  'Entró a mantenimiento',
  'Dañado',
  'Otro',
] as const;

/** La característica que dice hasta cuándo vale el certificado (tecles). */
export const CERTIFICADO = 'vencimiento_del_certificado';

export interface PedidoDeCambio {
  estadoActual?: string | null;
  estadoNuevo: string;
  motivo: string;
  detalle?: string;
  /** Si el tipo del equipo lleva certificado. */
  llevaCertificado: boolean;
  /** `AAAA-MM-DD`, o lo que esté cargado. */
  vencimiento?: unknown;
  /** Hoy en Bolivia, `AAAA-MM-DD`. */
  hoy: string;
}

/** Por qué no se puede hacer el cambio; `null` si se puede. */
export function problemaDelCambio(p: PedidoDeCambio): string | null {
  const nuevo = claseDeEstado(p.estadoNuevo);
  if (nuevo === claseDeEstado(p.estadoActual))
    return `El equipo ya está ${p.estadoNuevo}.`;
  if (p.motivo === 'Otro' && !p.detalle?.trim())
    return 'Escriba el motivo del cambio.';
  if (nuevo === 'operativo' && p.llevaCertificado) {
    const vence =
      typeof p.vencimiento === 'string' ? p.vencimiento.slice(0, 10) : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(vence))
      return 'No tiene cargado el vencimiento de su certificado. Cárguelo en el inventario antes de ponerlo Operativo.';
    if (vence < p.hoy)
      return `Su certificado venció el ${vence.split('-').reverse().join('/')}. Cargue la fecha nueva en el inventario antes de ponerlo Operativo.`;
  }
  return null;
}
