/**
 * Material de una charla: un archivo subido al sistema o un enlace a donde ya
 * está el PDF. TypeScript puro.
 */
export type ModoMaterial = 'archivo' | 'enlace';

export interface Material {
  modo: ModoMaterial;
  url: string;
  nombre?: string;
  peso?: number;
}

const ARCHIVO_SUBIDO = /^\/uploads\/charlas\/([\w.-]+\.pdf)$/i;

/**
 * El nombre del archivo si la dirección es de un PDF subido por este sistema.
 * Solo se admite esa forma exacta: el valor llega del cliente y termina en una
 * ruta del disco, así que un `../` no puede pasar.
 */
export function archivoSubido(url: string): string | null {
  const nombre = ARCHIVO_SUBIDO.exec(url)?.[1] ?? null;
  return nombre && !nombre.includes('..') ? nombre : null;
}

/** Por qué no sirve el material, o `null` si está bien. */
export function problemaDelMaterial(m: Material): string | null {
  if (m.modo === 'archivo')
    return archivoSubido(m.url) ? null : 'Suba el material en PDF.';
  try {
    const url = new URL(m.url);
    return url.protocol === 'https:' && url.hostname.includes('.')
      ? null
      : 'El enlace debe empezar con https://';
  } catch {
    return 'El enlace no es una dirección válida.';
  }
}
