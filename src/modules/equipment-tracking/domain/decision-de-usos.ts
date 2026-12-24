/**
 * Qué plantilla le toca a un equipo según el control de usos (ver
 * `template-herra-equipos/domain/control-de-usos.ts`).
 *
 * TypeScript puro: sin Nest, sin Mongoose.
 */
import type { ControlDeUsos } from '../../template-herra-equipos/domain/control-de-usos';

/** Una plantilla que cuenta usos y su regla. */
export interface ReglaDeUsos {
  plantilla: string;
  control: ControlDeUsos;
}

export interface DecisionDeUsos {
  /** `false`: la plantilla no participa de ningún control; se sigue sin más. */
  aplica: boolean;
  /** La plantilla que corresponde abrir. */
  abrir: string;
  /** `true` si no es la que se pidió. */
  redirigir: boolean;
  mensaje: string;
  /** La cuenta de la plantilla que cuenta usos, cuando aplica. */
  usos?: number;
  limite?: number;
  faltan?: number;
}

/**
 * - La plantilla pedida **cuenta usos** (el pre-uso): si el equipo ya los
 *   completó, se lo manda a la siguiente; si no, sigue.
 * - La pedida es **la siguiente** de otra (la frecuente): solo se hace cuando
 *   el equipo completó los usos de la otra; antes se lo manda a esa.
 * - Ninguna de las dos: no aplica.
 */
export function decidirPlantilla(p: {
  codigo: string;
  pedida: string;
  /** La regla de la plantilla pedida, si cuenta usos. */
  propia?: ControlDeUsos;
  usosPropios: number;
  /** La regla de la plantilla cuya siguiente es la pedida. */
  previa?: ReglaDeUsos;
  usosPrevia: number;
}): DecisionDeUsos {
  if (p.propia?.activo) {
    const limite = p.propia.usos;
    const usos = p.usosPropios;
    if (usos >= limite) {
      return {
        aplica: true,
        abrir: p.propia.plantillaSiguiente,
        redirigir: true,
        mensaje: `${p.codigo} ya lleva ${usos} de ${limite} usos: le toca la inspección ${p.propia.plantillaSiguiente}.`,
        usos,
        limite,
        faltan: 0,
      };
    }
    const faltan = limite - usos;
    return {
      aplica: true,
      abrir: p.pedida,
      redirigir: false,
      mensaje: `${p.codigo}: ${usos} de ${limite} usos. Faltan ${faltan} para la inspección ${p.propia.plantillaSiguiente}.`,
      usos,
      limite,
      faltan,
    };
  }

  if (p.previa?.control.activo) {
    const limite = p.previa.control.usos;
    const usos = p.usosPrevia;
    if (usos >= limite) {
      return {
        aplica: true,
        abrir: p.pedida,
        redirigir: false,
        mensaje: `${p.codigo} completó ${usos} de ${limite} usos: corresponde esta inspección.`,
        usos,
        limite,
        faltan: 0,
      };
    }
    const faltan = limite - usos;
    return {
      aplica: true,
      abrir: p.previa.plantilla,
      redirigir: true,
      mensaje: `${p.codigo} lleva ${usos} de ${limite} usos: todavía le toca la inspección ${p.previa.plantilla} (faltan ${faltan}).`,
      usos,
      limite,
      faltan,
    };
  }

  return { aplica: false, abrir: p.pedida, redirigir: false, mensaje: '' };
}

/** La cuenta tras una inspección más de la plantilla que cuenta usos. */
export function sumarUso(
  usos: number,
  control: ControlDeUsos,
): { usos: number; exigeSiguiente: boolean } {
  const nuevos = usos + 1;
  return { usos: nuevos, exigeSiguiente: nuevos >= control.usos };
}
