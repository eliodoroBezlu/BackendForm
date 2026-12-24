import { normalizarTexto } from './caracteristicas';

/**
 * El catálogo de tipos de equipo («Escalera», «Amoladora»…).
 *
 * Cada tipo tiene una **clave** (`tipo_equipo`, la que guardan los equipos y
 * usan monitoreo, préstamos y las plantillas), un **nombre** visible y sus
 * **alias**: los nombres que tuvo antes. Un Excel viejo con la hoja «Taldro de
 * banco» sigue cayendo en «Taladro de banco» después de corregirlo.
 */
export interface TipoEquipoRef {
  tipo_equipo: string;
  nombre?: string;
  alias?: string[];
}

/** El tipo del catálogo que nombra un texto (clave, nombre o alias). */
export function resolverTipo<T extends TipoEquipoRef>(
  tipos: readonly T[],
  texto: string | undefined,
): T | undefined {
  const buscado = normalizarTexto(texto ?? '');
  if (!buscado) return undefined;
  return (
    tipos.find((t) => normalizarTexto(t.tipo_equipo) === buscado) ??
    tipos.find((t) => t.nombre && normalizarTexto(t.nombre) === buscado) ??
    tipos.find((t) =>
      (t.alias ?? []).some((a) => normalizarTexto(a) === buscado),
    )
  );
}

/** Lo que se muestra: el nombre, o la clave si todavía no tiene. */
export const nombreDeTipo = (tipo: TipoEquipoRef): string =>
  tipo.nombre?.trim() || tipo.tipo_equipo;
