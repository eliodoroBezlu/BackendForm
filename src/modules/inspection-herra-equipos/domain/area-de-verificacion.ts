/**
 * El área de una inspección a partir de su cabecera (`verification`), para
 * las que no la guardaron en su campo. Ver el comentario de
 * `InspectionsHerraEquiposService.extractAreaFromVerification`.
 *
 * El frontend usa el mismo criterio en `lib/utils/herra-equipos-fields.ts`.
 *
 * TypeScript puro.
 */
export function areaDeVerificacion(
  verification: Record<string, unknown> | null | undefined,
): string | undefined {
  const normalize = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();

  const esDePersona = (clave: string) =>
    /supervisor|responsable|inspector|persona|trabajador|jefe|firma/.test(
      clave,
    );

  const claves = Object.keys(verification ?? {}).filter(
    (k) => !esDePersona(normalize(k)),
  );

  /** Primera clave que cumple y **tiene valor**; vacío no cuenta. */
  const primeraConValor = (
    cumple: (claveNormalizada: string) => boolean,
  ): string | undefined => {
    for (const clave of claves) {
      if (!cumple(normalize(clave))) continue;
      const valor = (verification ?? {})[clave];
      const texto =
        typeof valor === 'string' || typeof valor === 'number'
          ? String(valor).trim()
          : '';
      if (texto) return texto;
    }
    return undefined;
  };

  // El orden importa: `2.03.P10.F05` tiene AREA y UBICACIÓN a la vez. Un
  // área es dónde trabaja la cuadrilla; una ubicación puede ser «Caja
  // soldadura 320», un sitio dentro del área. Gana la primera.
  return (
    primeraConValor((k) => k === 'area' || k === 'area/seccion') ??
    primeraConValor((k) => k.includes('area') || k.includes('seccion')) ??
    primeraConValor((k) => k.includes('ubicac'))
  );
}

/** Para comparar áreas escritas a mano: sin tildes, minúsculas, espacios simples. */
export const normalizarArea = (area: string | null | undefined): string =>
  (area ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
