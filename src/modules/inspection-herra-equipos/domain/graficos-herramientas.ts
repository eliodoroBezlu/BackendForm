/**
 * Los números de los gráficos de herramientas y equipos (9 bloques) y el
 * historial de una herramienta.
 *
 * - **Al día**: de las herramientas que tocaba inspeccionar en el mes, las que
 *   se inspeccionaron. Tocaba si su tipo tiene inspección mensual y se
 *   inspecciona ese mes (`equipos/domain/estado-equipo.ts`), o si se inspeccionó.
 * - El inventario no guarda los estados pasados: los meses anteriores se
 *   calculan con el estado de hoy.
 * - **Quedó inoperativa** es no cumplir una pregunta crítica. Las inspecciones
 *   anteriores al control inteligente se evalúan con la misma regla.
 *
 * TypeScript puro.
 */
import {
  claseDeEstado,
  seInspecciona,
  type ClaseDeEstado,
} from '../../equipos/domain/estado-equipo';

export interface HerramientaDeGrafico {
  id: string;
  codigo: string;
  descripcion?: string;
  tipo: string;
  area: string;
  superintendencia: string;
  estado?: string;
  frecuencia?: string;
  /** AAAA-MM-DD; solo los tecles tienen certificado. */
  vencimiento?: string;
}

export interface InspeccionDeGrafico {
  id: string;
  /** Las herramientas reconocidas y, de ellas, las que no cumplieron. */
  equipos: string[];
  inoperativos: string[];
  /** El formato concluyó «Mantenimiento» en vez de «Rechazado». */
  enMantenimiento?: boolean;
  fecha: Date;
  /** AAAA-MM en Bolivia. */
  mes: string;
  inspector: string;
  fallas: {
    pregunta: string;
    respuesta: string;
    observacion: string;
    equipos: string[];
  }[];
}

export interface PuntoDeTendencia {
  mes: string;
  /** `null` antes de la primera inspección digital, o si no tocaba ninguna. */
  porcentaje: number | null;
  esMesDeParada: boolean;
}

export interface FilaDeDetalle {
  id: string;
  codigo: string;
  descripcion?: string;
  inspecciones: number;
  ultima: Date | null;
  ultimaInspeccionId: string | null;
  inspector: string | null;
  estado: ClaseDeEstado;
  atrasada: boolean;
}

export interface GraficosHerramientas {
  resumen: {
    inspecciones: number;
    esperadas: number;
    alDia: number;
    atrasadas: number;
    inoperativas: number;
    sinEquipoReconocido: number;
  };
  porArea: { area: string; inspeccionadas: number; atrasadas: number }[];
  tendencia: PuntoDeTendencia[];
  primerMes: string | null;
  estados: { clase: ClaseDeEstado; cantidad: number }[];
  preguntas: { pregunta: string; veces: number }[];
  reincidentes: { id: string; codigo: string; veces: number }[];
  certificaciones: {
    vencidas: number;
    en30: number;
    en60: number;
    en90: number;
  };
  inspectores: { inspector: string; inspecciones: number }[];
}

const CLASES: readonly ClaseDeEstado[] = [
  'operativo',
  'inoperativo',
  'mantenimiento',
  'de-baja',
  'parada-de-planta',
];
const MESES_DE_TENDENCIA = 12;
const MESES_DE_REINCIDENCIA = 6;
const MAXIMO_POR_LISTA = 10;

export const claveMes = (anio: number, mes: number): string =>
  `${anio}-${String(mes).padStart(2, '0')}`;

/** Los `cantidad` meses que terminan en `hasta`, del más viejo al más nuevo. */
export function mesesHasta(hasta: string, cantidad: number): string[] {
  const [anio, mes] = hasta.split('-').map(Number);
  return Array.from({ length: cantidad }, (_, i) => {
    const d = new Date(Date.UTC(anio, mes - 1 - (cantidad - 1 - i), 1));
    return claveMes(d.getUTCFullYear(), d.getUTCMonth() + 1);
  });
}

function sumar(cuenta: Map<string, number>, clave: string, n = 1) {
  cuenta.set(clave, (cuenta.get(clave) ?? 0) + n);
}

const deMayorAMenor = (cuenta: Map<string, number>): [string, number][] =>
  [...cuenta].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

/** Los días que faltan para una fecha AAAA-MM-DD (negativo: ya venció). */
function diasHasta(fecha: string | undefined, hoy: Date): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(fecha ?? '');
  if (!m) return null;
  const dia = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const desde = Date.UTC(
    hoy.getUTCFullYear(),
    hoy.getUTCMonth(),
    hoy.getUTCDate(),
  );
  return Math.round((dia - desde) / 86_400_000);
}

interface Datos {
  herramientas: readonly HerramientaDeGrafico[];
  /** Todas las que tienen que ver con los filtros, hasta el mes elegido. */
  inspecciones: readonly InspeccionDeGrafico[];
  tiposMensuales: ReadonlySet<string>;
  paradas: ReadonlySet<string>;
  mes: string;
}

/** Qué herramientas tocaba inspeccionar en un mes y cuáles se inspeccionaron. */
function cumplimiento(
  datos: Datos,
  mes: string,
): { alDia: HerramientaDeGrafico[]; atrasadas: HerramientaDeGrafico[] } {
  const hechas = new Set(
    datos.inspecciones.filter((i) => i.mes === mes).flatMap((i) => i.equipos),
  );
  const alDia: HerramientaDeGrafico[] = [];
  const atrasadas: HerramientaDeGrafico[] = [];
  for (const h of datos.herramientas) {
    if (!datos.tiposMensuales.has(h.tipo)) continue;
    if (hechas.has(h.id)) alDia.push(h);
    else if (seInspecciona(h.estado, datos.paradas.has(mes), h.frecuencia))
      atrasadas.push(h);
  }
  return { alDia, atrasadas };
}

export function graficosHerramientas(
  datos: Datos & { hoy: Date },
): GraficosHerramientas {
  const { herramientas, inspecciones, mes, paradas, hoy } = datos;
  const propias = new Set(herramientas.map((h) => h.id));
  const delMes = inspecciones.filter((i) => i.mes === mes);
  const { alDia, atrasadas } = cumplimiento(datos, mes);

  const areas = new Map<
    string,
    { area: string; inspeccionadas: number; atrasadas: number }
  >();
  const fila = (area: string) => {
    let f = areas.get(area);
    if (!f) {
      f = { area, inspeccionadas: 0, atrasadas: 0 };
      areas.set(area, f);
    }
    return f;
  };
  for (const h of alDia) fila(h.area).inspeccionadas++;
  for (const h of atrasadas) fila(h.area).atrasadas++;

  const primerMes = inspecciones.reduce<string | null>(
    (min, i) => (min === null || i.mes < min ? i.mes : min),
    null,
  );
  const tendencia = mesesHasta(mes, MESES_DE_TENDENCIA).map((m) => {
    const c =
      primerMes !== null && m >= primerMes ? cumplimiento(datos, m) : null;
    const tocaban = c ? c.alDia.length + c.atrasadas.length : 0;
    return {
      mes: m,
      porcentaje:
        c && tocaban > 0 ? Math.round((c.alDia.length / tocaban) * 100) : null,
      esMesDeParada: paradas.has(m),
    };
  });

  const estados = new Map<string, number>();
  for (const h of herramientas) sumar(estados, claseDeEstado(h.estado));

  const preguntas = new Map<string, number>();
  const inspectores = new Map<string, number>();
  for (const i of delMes) {
    if (i.inspector) sumar(inspectores, i.inspector);
    for (const f of i.fallas) sumar(preguntas, f.pregunta);
  }

  const ventana = new Set(mesesHasta(mes, MESES_DE_REINCIDENCIA));
  const veces = new Map<string, number>();
  for (const i of inspecciones)
    if (ventana.has(i.mes))
      for (const id of new Set(i.inoperativos))
        if (propias.has(id)) sumar(veces, id);
  const codigoDe = new Map(herramientas.map((h) => [h.id, h.codigo]));

  const certificaciones = { vencidas: 0, en30: 0, en60: 0, en90: 0 };
  for (const h of herramientas) {
    if (claseDeEstado(h.estado) === 'de-baja') continue;
    const dias = diasHasta(h.vencimiento, hoy);
    if (dias === null) continue;
    if (dias < 0) certificaciones.vencidas++;
    else {
      if (dias <= 30) certificaciones.en30++;
      if (dias <= 60) certificaciones.en60++;
      if (dias <= 90) certificaciones.en90++;
    }
  }

  return {
    resumen: {
      inspecciones: delMes.length,
      esperadas: alDia.length + atrasadas.length,
      alDia: alDia.length,
      atrasadas: atrasadas.length,
      inoperativas: new Set(
        delMes.flatMap((i) => i.inoperativos).filter((id) => propias.has(id)),
      ).size,
      sinEquipoReconocido: delMes.filter((i) => i.equipos.length === 0).length,
    },
    porArea: [...areas.values()].sort(
      (a, b) =>
        b.atrasadas - a.atrasadas ||
        b.inspeccionadas - a.inspeccionadas ||
        a.area.localeCompare(b.area),
    ),
    tendencia,
    primerMes,
    estados: CLASES.map((clase) => ({
      clase,
      cantidad: estados.get(clase) ?? 0,
    })),
    preguntas: deMayorAMenor(preguntas)
      .slice(0, MAXIMO_POR_LISTA)
      .map(([pregunta, n]) => ({ pregunta, veces: n })),
    reincidentes: deMayorAMenor(veces)
      .filter(([, n]) => n >= 2)
      .slice(0, MAXIMO_POR_LISTA)
      .map(([id, n]) => ({ id, codigo: codigoDe.get(id) ?? '', veces: n })),
    certificaciones,
    inspectores: deMayorAMenor(inspectores)
      .slice(0, MAXIMO_POR_LISTA)
      .map(([inspector, n]) => ({ inspector, inspecciones: n })),
  };
}

/** Bloque 9: las herramientas de un área, primero las más inspeccionadas. */
export function detalleDelArea(datos: Datos, area: string): FilaDeDetalle[] {
  const { atrasadas } = cumplimiento(datos, datos.mes);
  const idsAtrasadas = new Set(atrasadas.map((h) => h.id));
  return datos.herramientas
    .filter((h) => h.area === area)
    .map((h) => {
      const suyas = datos.inspecciones.filter((i) => i.equipos.includes(h.id));
      const ultima = suyas.reduce<InspeccionDeGrafico | null>(
        (u, i) => (!u || i.fecha > u.fecha ? i : u),
        null,
      );
      return {
        id: h.id,
        codigo: h.codigo,
        descripcion: h.descripcion,
        inspecciones: suyas.filter((i) => i.mes === datos.mes).length,
        ultima: ultima?.fecha ?? null,
        ultimaInspeccionId: ultima?.id ?? null,
        inspector: ultima?.inspector || null,
        estado: claseDeEstado(h.estado),
        atrasada: idsAtrasadas.has(h.id),
      };
    })
    .sort(
      (a, b) =>
        b.inspecciones - a.inspecciones || a.codigo.localeCompare(b.codigo),
    );
}

export interface FilaDeHistorial {
  id: string;
  fecha: Date;
  resultado: 'operativo' | 'inoperativo' | 'mantenimiento';
  observacion: string;
  inspector: string;
}

export interface HistorialDeHerramienta {
  inspecciones: number;
  vecesInoperativa: number;
  fallaMasRepetida: string | null;
  /** Desde cuándo está inoperativa por inspección; `null` si no lo está. */
  inoperativaDesde: Date | null;
  filas: FilaDeHistorial[];
}

/** La línea de tiempo de una herramienta, de la más nueva a la más vieja. */
export function historialDe(
  equipoId: string,
  estado: string | undefined,
  inspecciones: readonly InspeccionDeGrafico[],
): HistorialDeHerramienta {
  const suyas = inspecciones
    .filter((i) => i.equipos.includes(equipoId))
    .sort((a, b) => b.fecha.getTime() - a.fecha.getTime());
  const preguntas = new Map<string, number>();
  const filas = suyas.map((i): FilaDeHistorial => {
    const fallas = i.fallas.filter((f) => f.equipos.includes(equipoId));
    for (const f of fallas) sumar(preguntas, f.pregunta);
    return {
      id: i.id,
      fecha: i.fecha,
      resultado: i.inoperativos.includes(equipoId)
        ? i.enMantenimiento
          ? 'mantenimiento'
          : 'inoperativo'
        : 'operativo',
      observacion: fallas.map((f) => f.observacion || f.pregunta).join('; '),
      inspector: i.inspector,
    };
  });
  // La racha de inspecciones inoperativas más reciente.
  let racha = 0;
  while (filas[racha] && filas[racha].resultado !== 'operativo') racha++;
  return {
    inspecciones: filas.length,
    vecesInoperativa: filas.filter((f) => f.resultado !== 'operativo').length,
    fallaMasRepetida: deMayorAMenor(preguntas)[0]?.[0] ?? null,
    inoperativaDesde:
      racha > 0 && claseDeEstado(estado) === 'inoperativo'
        ? filas[racha - 1].fecha
        : null,
    filas,
  };
}
