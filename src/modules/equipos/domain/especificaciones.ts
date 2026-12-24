/**
 * Los valores de las características de un equipo (`especificaciones`),
 * revisados contra lo que pide su tipo.
 *
 * Convierte lo que llega escrito a mano o desde el Excel a su forma guardada:
 *   - número: «3,5» → 3.5, dentro de mín./máx.;
 *   - sí/no: «Sí», «no», «1» → true/false;
 *   - fecha: «31/12/2026» o «2026-12-31» → «2026-12-31»;
 *   - lista: la opción tal como está escrita en el tipo;
 *   - vacío: no se guarda.
 *
 * Dos modos:
 *   - **estricto** (la pantalla): un error impide guardar;
 *   - **tolerante** (el importador): lo que no cumple se guarda tal cual y
 *     se avisa, para no perder una fila del Excel por un detalle.
 *
 * Con `anteriores` (una edición) no se vuelve a revisar lo que no cambió: un
 * dato viejo que hoy no cumple no bloquea editar otra cosa del equipo.
 *
 * TypeScript puro.
 */

export interface CaracteristicaTipo {
  name: string;
  label: string;
  type: string;
  required?: boolean;
  options?: string[];
  obsoleto?: boolean;
  min?: number;
  max?: number;
}

export interface ResultadoEspecificaciones {
  valores: Record<string, unknown>;
  errores: string[];
  avisos: string[];
}

const vacio = (v: unknown): boolean =>
  v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

const sinTildes = (t: string) =>
  t.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

const mismoValor = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** «3,5» → 3.5; «1.234,5» → 1234.5. `undefined` si no es un número. */
export function aNumero(valor: unknown): number | undefined {
  if (typeof valor === 'number')
    return Number.isFinite(valor) ? valor : undefined;
  let t = String(valor ?? '')
    .trim()
    .replace(/\s/g, '');
  if (!t) return undefined;
  if (t.includes(',') && t.includes('.')) {
    t =
      t.lastIndexOf(',') > t.lastIndexOf('.')
        ? t.replace(/\./g, '').replace(',', '.')
        : t.replace(/,/g, '');
  } else {
    t = t.replace(',', '.');
  }
  if (!/^-?\d+(\.\d+)?$/.test(t)) return undefined;
  return Number(t);
}

export function aBooleano(valor: unknown): boolean | undefined {
  if (typeof valor === 'boolean') return valor;
  const t = sinTildes(String(valor ?? ''));
  if (['si', 's', 'true', '1', 'x', 'yes'].includes(t)) return true;
  if (['no', 'n', 'false', '0'].includes(t)) return false;
  return undefined;
}

/** A «AAAA-MM-DD». Acepta ISO, «DD/MM/AAAA» y fechas de JavaScript. */
export function aFecha(valor: unknown): string | undefined {
  if (valor instanceof Date && !Number.isNaN(valor.getTime())) {
    return valor.toISOString().slice(0, 10);
  }
  const t = String(valor ?? '').trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  let anio: number, mes: number, dia: number;
  if (m) {
    [anio, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  } else {
    m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (!m) return undefined;
    [dia, mes, anio] = [Number(m[1]), Number(m[2]), Number(m[3])];
  }
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  if (
    fecha.getUTCFullYear() !== anio ||
    fecha.getUTCMonth() !== mes - 1 ||
    fecha.getUTCDate() !== dia
  ) {
    return undefined;
  }
  return fecha.toISOString().slice(0, 10);
}

/** Un valor según el tipo de la característica: su forma guardada, o un error. */
function convertir(
  c: CaracteristicaTipo,
  valor: unknown,
): { valor?: unknown; error?: string } {
  switch (c.type) {
    case 'number': {
      const n = aNumero(valor);
      if (n === undefined)
        return { error: `«${c.label}» tiene que ser un número.` };
      if (c.min !== undefined && c.min !== null && n < c.min) {
        return { error: `«${c.label}» no puede ser menor que ${c.min}.` };
      }
      if (c.max !== undefined && c.max !== null && n > c.max) {
        return { error: `«${c.label}» no puede ser mayor que ${c.max}.` };
      }
      return { valor: n };
    }
    case 'boolean': {
      const b = aBooleano(valor);
      return b === undefined
        ? { error: `«${c.label}» tiene que ser Sí o No.` }
        : { valor: b };
    }
    case 'date': {
      const f = aFecha(valor);
      return f === undefined
        ? { error: `«${c.label}» no es una fecha válida (DD/MM/AAAA).` }
        : { valor: f };
    }
    case 'select': {
      const texto = String(valor).trim();
      const opciones = c.options ?? [];
      if (opciones.length === 0) return { valor: texto };
      const opcion = opciones.find((o) => sinTildes(o) === sinTildes(texto));
      return opcion
        ? { valor: opcion }
        : {
            error: `«${texto}» no es una opción de «${c.label}» (${opciones.join(', ')}).`,
          };
    }
    default:
      return { valor: String(valor).trim() };
  }
}

export function revisarEspecificaciones(
  caracteristicas: readonly CaracteristicaTipo[],
  nuevos: Record<string, unknown> = {},
  opciones: { estricto: boolean; anteriores?: Record<string, unknown> },
): ResultadoEspecificaciones {
  const { estricto, anteriores } = opciones;
  const porClave = new Map(caracteristicas.map((c) => [c.name, c]));
  const valores: Record<string, unknown> = {};
  const errores: string[] = [];
  const avisos: string[] = [];
  const problema = (m: string) => (estricto ? errores : avisos).push(m);

  for (const [clave, crudo] of Object.entries(nuevos)) {
    if (vacio(crudo)) continue;
    const sinCambio =
      anteriores !== undefined && mismoValor(anteriores[clave], crudo);
    const c = porClave.get(clave);
    if (!c) {
      // Un dato viejo de una característica que el tipo ya no tiene se
      // conserva; uno nuevo no se acepta desde la pantalla.
      if (!sinCambio)
        problema(`«${clave}» no es una característica de este tipo de equipo.`);
      valores[clave] = crudo;
      continue;
    }
    if (sinCambio) {
      valores[clave] = crudo;
      continue;
    }
    const r = convertir(c, crudo);
    if (r.error) {
      problema(r.error);
      valores[clave] = crudo;
    } else {
      valores[clave] = r.valor;
    }
  }

  for (const c of caracteristicas) {
    if (!c.required || c.obsoleto || !vacio(valores[c.name])) continue;
    // En una edición solo falta si la persona lo borró: un equipo viejo al que
    // nunca se le cargó no queda trabado.
    if (anteriores !== undefined && vacio(anteriores[c.name])) continue;
    problema(
      `Falta «${c.label}», que es obligatorio para este tipo de equipo.`,
    );
  }

  return { valores, errores, avisos };
}
