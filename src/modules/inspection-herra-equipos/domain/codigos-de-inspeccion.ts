/**
 * Qué equipo se inspeccionó, para reconocerlo en el inventario.
 *
 * Solo una de cada veinte inspecciones guarda el equipo elegido (`equipo_id`):
 * el resto tiene el código escrito a mano en la cabecera, y cada plantilla lo
 * nombra a su manera. El código escrito además no coincide letra por letra con
 * el del inventario: «ZEAMTG018» es «ZE-AM-TG-0018».
 *
 * El frontend tiene la misma lista de campos en
 * `lib/utils/herra-equipos-fields.ts` (`CAMPOS_CODIGO`).
 *
 * TypeScript puro.
 */

/** El campo de la cabecera con el código del equipo, por plantilla. */
export const CAMPOS_CODIGO: Record<string, readonly string[]> = {
  '3.04.P48.F03': ['NÚMERO INTERNO', 'PLACA'],
  '1.02.P06.F37': ['PLACA/N° INTERNO'],
  '1.02.P06.F33': ['CÓDIGO DE LA ESCALERA'],
  '3.04.P37.F24': ['TAG'],
  '3.04.P37.F25': ['TAG'],
  '3.04.P04.F35': ['Tag del puente grúa'],
  '3.04.P04.F23': ['TAG del Puente Grúa'],
  '2.03.P10.F05': ['CÓDIGO TALADRO'],
  '1.02.P06.F39': ['IDENTIFICACIÓN INTERNA DEL EQUIPO'],
  '1.02.P06.F40': ['IDENTIFICACIÓN INTERNA DEL EQUIPO'],
  '1.02.P06.F42': ['IDENTIFICACIÓN INTERNA DEL EQUIPO'],
};

/** SPCC (`1.02.P06.F19`): un código por elemento, en «Fuera de servicio». */
const CODIGOS_SPCC = [
  'codArnes',
  'codAutoRetractil',
  'codConectorAnclaje',
  'codConector',
] as const;

const ES_NO_APLICA = /^(NA|N\/A|N\.A\.?|NO APLICA|NINGUNO|-+|0)$/i;

const texto = (valor: unknown): string =>
  typeof valor === 'string' || typeof valor === 'number'
    ? String(valor).trim()
    : '';

/** Lo que hace falta de una inspección para saber qué equipo es. */
export interface InspeccionConCodigos {
  templateCode: string;
  codigoEquipo?: string | null;
  verification?: Record<string, unknown> | null;
  outOfService?: Record<string, unknown> | null;
}

const sinEspacios = (t: string) => t.replace(/\s+/g, '').toLowerCase();

/** El valor de un campo de la cabecera, sin importar espacios ni mayúsculas. */
function valorDeCampo(
  verification: Record<string, unknown>,
  campo: string,
): string {
  const buscado = sinEspacios(campo);
  const clave = Object.keys(verification).find(
    (k) => sinEspacios(k) === buscado,
  );
  return clave ? texto(verification[clave]) : '';
}

/**
 * Los códigos que la inspección da para su equipo (o equipos, en el SPCC).
 * `campoCodigo` es el campo que la plantilla marca con `datoEquipo: 'codigo'`.
 */
export function codigosDeInspeccion(
  inspeccion: InspeccionConCodigos,
  campoCodigo?: string,
): string[] {
  const codigos: string[] = [];
  const agregar = (valor: string) => {
    if (valor && !ES_NO_APLICA.test(valor) && !codigos.includes(valor))
      codigos.push(valor);
  };

  agregar(texto(inspeccion.codigoEquipo));
  if (inspeccion.templateCode === '1.02.P06.F19') {
    const bloque = inspeccion.outOfService ?? {};
    for (const clave of CODIGOS_SPCC) agregar(texto(bloque[clave]));
  }
  const verification = inspeccion.verification ?? {};
  const campos = [
    ...(campoCodigo ? [campoCodigo] : []),
    ...(CAMPOS_CODIGO[inspeccion.templateCode] ?? []),
  ];
  for (const campo of campos) {
    const valor = valorDeCampo(verification, campo);
    if (valor) {
      agregar(valor);
      break;
    }
  }
  return codigos;
}

/**
 * La forma de comparar códigos: sin separadores ni mayúsculas, y sin ceros a
 * la izquierda en cada número. «ZE-AM-TG-0018», «ZEAMTG018» y «ze am tg 18»
 * dan lo mismo.
 */
export const claveDeCodigo = (codigo: string | null | undefined): string =>
  texto(codigo)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, ' ')
    .replace(/\d+/g, (n) => n.replace(/^0+(?=\d)/, ''))
    .replace(/\s+/g, '');
