/**
 * Tipos de charla y vocabulario del módulo. TypeScript puro.
 *
 * - `pgr`: charlas del programa. Se eligen cuáles por mes y cada una se da dos
 *   veces, para alcanzar a quienes estaban de descanso por su roster.
 * - `hsdms`: hojas de seguridad cargadas. Cuenta la charla, no las personas.
 * - `ambiente`: tema libre, pero con una cantidad por mes.
 * - `libre`: tema libre y sin meta.
 */
export const TIPOS_CHARLA = ['pgr', 'hsdms', 'ambiente', 'libre'] as const;
export type TipoCharla = (typeof TIPOS_CHARLA)[number];

/** Los tipos cuyo tema sale del catálogo y no lo escribe el facilitador. */
export const TIPOS_CON_CATALOGO = ['pgr', 'hsdms'] as const;
export type TipoConCatalogo = (typeof TIPOS_CON_CATALOGO)[number];

export const TIPOS_REUNION = [
  'informativa',
  'coordinacion',
  'analisis-critico',
  'otro',
] as const;
export type TipoReunion = (typeof TIPOS_REUNION)[number];

export type EstadoDifusion = 'abierta' | 'cerrada' | 'anulada';

/** Cada charla del PGR se da estas veces en el mes. */
export const DIFUSIONES_POR_CHARLA = 2;

/**
 * Días entre la 1ª y la 2ª difusión. En 14×7 y en 7×7 el descanso dura 7 días:
 * quien descansaba en la 1ª ya está en sitio una semana después.
 */
export const DIAS_ENTRE_DIFUSIONES = 7;
