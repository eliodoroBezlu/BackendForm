/**
 * Matriz de inspecciones: qué inspecciona cada área. Solo configura; lo que no
 * está marcado queda libre y se puede inspeccionar igual.
 *
 * - Una **columna** es una inspección (Amoladora, Tecles…) y los formatos con
 *   los que se hace. Puede no tener ninguno: se verifica sin formulario.
 * - Una **fila** es un área. Las que trabajan juntas (`area/domain/areas-juntas`)
 *   salen como una sola, pero se guarda el id de cada área del maestro: si un día
 *   se separan o cambian de nombre, lo marcado no se pierde.
 *
 * TypeScript puro.
 */
import { areaJunta } from '../../area/domain/areas-juntas';
import { sinTildes } from '../../../common/utils/sin-tildes.util';

export interface ColumnaDeMatriz {
  /** Fija: no cambia aunque se corrija el nombre. */
  clave: string;
  nombre: string;
  /** Códigos de los formatos (o `SISTEMAS_DE_EMERGENCIA`). */
  formatos: string[];
  /** Quitada de la vista; conserva lo marcado por si se vuelve a poner. */
  oculta: boolean;
}

export interface FilaGuardada {
  /** Ids del maestro. */
  areas: string[];
  /** Claves de las columnas que le tocan. */
  columnas: string[];
}

export interface AreaDelMaestro {
  id: string;
  nombre: string;
}

export interface GrupoDeAreas {
  nombre: string;
  areas: string[];
}

/** Los sistemas de emergencia se inspeccionan en su módulo, sin plantilla. */
export const SISTEMAS_DE_EMERGENCIA = 'sistemas-de-emergencia';

/** Las áreas del maestro, con las que van juntas como una sola. */
export function agruparAreas(
  maestro: readonly AreaDelMaestro[],
): GrupoDeAreas[] {
  const grupos = new Map<string, GrupoDeAreas>();
  for (const { id, nombre } of maestro) {
    const suNombre = areaJunta(nombre.trim());
    const clave = sinTildes(suNombre);
    const grupo = grupos.get(clave);
    if (grupo) grupo.areas.push(id);
    else grupos.set(clave, { nombre: suNombre, areas: [id] });
  }
  return [...grupos.values()].sort((a, b) =>
    a.nombre.localeCompare(b.nombre, 'es'),
  );
}

/**
 * Lo que dice el control en Excel de 2026, con los nombres del maestro. Es lo
 * que se ofrece la primera vez; no se guarda hasta que alguien lo confirma.
 */
const COLUMNAS_DEL_EXCEL: readonly [string, string, string[]][] = [
  ['herramientas', 'Herramientas', []],
  ['amoladora', 'Amoladora', ['1.02.P06.F39']],
  ['arnes', 'Arnés y SPCC', ['1.02.P06.F19']],
  ['escaleras', 'Escaleras', ['1.02.P06.F33']],
  ['esmeril', 'Esmeril', ['1.02.P06.F40']],
  ['taladros', 'Taladros', ['2.03.P10.F05']],
  ['cilindros', 'Cilindros', ['1.02.P06.F20']],
  ['emergencia', 'Sistemas de emergencia', [SISTEMAS_DE_EMERGENCIA]],
  ['tecles', 'Tecles', ['3.04.P37.F25']],
  ['soldar', 'Equipos de soldar', ['1.02.P06.F42']],
  ['manlift', 'Manlift', ['1.02.P06.F37']],
  ['puente-grua', 'Puente grúa', ['3.04.P04.F23', '3.04.P04.F35']],
];

/** Un 1 por columna que le toca, en el orden de `COLUMNAS_DEL_EXCEL`. */
const FILAS_DEL_EXCEL: readonly [string, string][] = [
  ['Chancado', '111110111100'],
  ['Molienda', '111110111101'],
  ['Flotacion', '111111111101'],
  ['Filtros', '111111111101'],
  ['Taller Soldadura', '111111111111'],
  ['Lubricacion', '111111111101'],
  ['Electrico', '111100010011'],
  ['Instrumentacion', '101100010000'],
  ['Confiabilidad', '101100010000'],
  ['Generacion', '111100111100'],
  ['Recursos Hidricos', '111111111101'],
];

export function matrizInicial(grupos: readonly GrupoDeAreas[]): {
  columnas: ColumnaDeMatriz[];
  filas: FilaGuardada[];
} {
  return {
    columnas: COLUMNAS_DEL_EXCEL.map(([clave, nombre, formatos]) => ({
      clave,
      nombre,
      formatos: [...formatos],
      oculta: false,
    })),
    filas: FILAS_DEL_EXCEL.flatMap(([area, marcas]) => {
      const nombre = sinTildes(areaJunta(area));
      const grupo = grupos.find((g) => sinTildes(g.nombre) === nombre);
      if (!grupo) return [];
      return [
        {
          areas: grupo.areas,
          columnas: COLUMNAS_DEL_EXCEL.flatMap(([clave], i) =>
            marcas[i] === '1' ? [clave] : [],
          ),
        },
      ];
    }),
  };
}

/** Qué está mal en lo que se quiere guardar, o `null`. */
export function problemaDeLaMatriz(
  columnas: readonly ColumnaDeMatriz[],
  filas: readonly FilaGuardada[],
): string | null {
  const claves = new Set(columnas.map((c) => c.clave));
  if (claves.size !== columnas.length) return 'Hay columnas repetidas.';
  const nombres = columnas
    .filter((c) => !c.oculta)
    .map((c) => sinTildes(c.nombre));
  if (new Set(nombres).size !== nombres.length)
    return 'Hay dos columnas con el mismo nombre.';
  const areas = filas.flatMap((f) => f.areas);
  if (new Set(areas).size !== areas.length)
    return 'Un área está en dos filas de la matriz.';
  if (filas.some((f) => f.columnas.some((c) => !claves.has(c))))
    return 'Hay marcas de una columna que no existe.';
  return null;
}
