import { join } from 'path';
import { ConflictException, Injectable } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { ExcelToPdfService } from '../inspection-herra-equipos/pdf/excel-to-pdf.service';
import { CharlasDifusionesService } from './charlas-difusiones.service';
import { CharlasVistasService } from './charlas-vistas.service';
import type { Difusion } from './schemas/difusion.schema';
import type { Asistencia } from './schemas/asistencia.schema';
import type { EstadoCharla } from './domain/avance';
import { diaLegible, horaEnBolivia, type Mes } from './domain/fecha-bolivia';
import { EMPRESA_TITULAR } from './domain/personas';
import type { TipoReunion } from './domain/tipos';

const PLANTILLA = join(
  process.cwd(),
  'src',
  'templates',
  '1.01.P02.F03_Lista_Asistencia_Reuniones_Rev.5.xlsx',
);
/** Filas de participantes de una hoja del formato (de la 10 a la 39). */
const FILAS_POR_HOJA = 30;
const PRIMERA_FILA = 10;
/** Letras que entran en una línea de las columnas angostas. */
const LARGO_DE_LINEA: Record<string, number> = { D: 18, F: 34, G: 38 };
/** Hasta dónde llega el formato: la columna I y el final de observaciones. */
const ULTIMA_FILA = 45;
const ULTIMA_COLUMNA = 9;

const NOMBRE_MES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];
const NOMBRE_TIPO = {
  pgr: 'PGR',
  hsdms: 'HSDMS',
  ambiente: 'Medio ambiente',
  libre: 'Libre',
} as const;

const COLOR = { petroleo: 'FF18364A', verde: 'FFD3EDDB', ambar: 'FFF9D9A8' };

export interface Documento {
  nombre: string;
  tipo: string;
  contenido: Buffer;
}

interface Lista {
  difusion: Difusion;
  asistencias: Asistencia[];
}

const XLSX =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Los documentos que salen de las charlas: la lista F03 y los resúmenes. */
@Injectable()
export class CharlasDocumentosService {
  constructor(
    private readonly difusiones: CharlasDifusionesService,
    private readonly vistas: CharlasVistasService,
    private readonly convertidor: ExcelToPdfService,
  ) {}

  async listaExcel(id: string): Promise<Documento> {
    const lista = await this.lista(id);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.readFile(PLANTILLA);
    const primera = libro.worksheets[0];
    const paginas = enPaginas(lista.asistencias);

    // Las copias se hacen antes de escribir: después llevarían los nombres.
    const logo = primera.getImages()[0];
    const hojas = paginas.map((_, i) => {
      if (i === 0) return primera;
      const copia = libro.addWorksheet(`Hoja ${i + 1}`);
      const { id: idHoja, name } = copia;
      copia.model = {
        ...primera.model,
        id: idHoja,
        name,
        // La lectura las llama `merges` y la escritura `mergeCells`.
        ...({ mergeCells: primera.model.merges } as object),
      };
      copia.name = `Hoja ${i + 1}`;
      copiarEstilos(primera, copia);
      if (logo) copia.addImage(Number(logo.imageId), logo.range);
      return copia;
    });
    paginas.forEach((filas, i) =>
      this.llenarHoja(libro, hojas[i], lista, filas, i, paginas.length),
    );
    return {
      nombre: `${nombreDeArchivo(lista.difusion)}.xlsx`,
      tipo: XLSX,
      contenido: Buffer.from(await libro.xlsx.writeBuffer()),
    };
  }

  /** El PDF sale del mismo Excel, así los dos documentos no pueden diferir. */
  async listaPdf(id: string): Promise<Documento> {
    const { nombre, contenido } = await this.listaExcel(id);
    const partes: Buffer[] = [];
    const pdf = await this.convertidor.convertExcelToPdf(contenido, {
      quality: 'high',
    });
    for await (const parte of pdf) partes.push(Buffer.from(parte));
    return {
      nombre: nombre.replace(/xlsx$/, 'pdf'),
      tipo: 'application/pdf',
      contenido: Buffer.concat(partes),
    };
  }

  /** Todas las charlas del mes: el resumen del PGR y las demás listas. */
  async mesExcel(area: string, mes: Mes): Promise<Documento> {
    const vista = await this.vistas.mes(area, mes);
    const libro = new ExcelJS.Workbook();

    const pgr = libro.addWorksheet('PGR');
    tabla(
      pgr,
      `Charlas del PGR · ${area} · ${NOMBRE_MES[mes.mes - 1]} ${mes.anio}`,
      [
        ['Charla', 48],
        ['Grupo', 30],
        ['Debe llegar a', 14],
        ['Llegó a', 12],
        ['Otras empresas', 16],
        ['1ª difusión', 14],
        ['2ª difusión', 14],
      ],
      vista.pgr.map((c) => [
        c.titulo,
        c.grupo,
        c.total,
        c.alcanzados,
        c.otrasEmpresas,
        c.difusiones[0] ? diaLegible(c.difusiones[0].dia) : 'Falta',
        c.difusiones[1] ? diaLegible(c.difusiones[1].dia) : 'Falta',
      ]),
    );
    tabla(
      libro.addWorksheet('Las demás'),
      `HSDMS, medio ambiente y libres · ${area} · ${NOMBRE_MES[mes.mes - 1]} ${mes.anio}`,
      [
        ['Fecha', 14],
        ['Tipo', 18],
        ['Tema', 60],
        ['Organizador', 30],
        ['Firmas', 10],
      ],
      vista.otras.map((o) => [
        diaLegible(o.dia),
        NOMBRE_TIPO[o.tipo],
        o.tema,
        o.organizador,
        o.firmas,
      ]),
    );
    return {
      nombre: `Charlas ${limpio(area)} ${mes.anio}-${String(mes.mes).padStart(2, '0')}.xlsx`,
      tipo: XLSX,
      contenido: Buffer.from(await libro.xlsx.writeBuffer()),
    };
  }

  /** Los 12 meses de la gestión, con las dadas sobre la meta. */
  async gestionExcel(area: string, anio: number): Promise<Documento> {
    const { meses, resumen } = await this.vistas.gestion(area, anio);
    const libro = new ExcelJS.Workbook();
    const hoja = libro.addWorksheet(`Gestión ${anio}`);
    const hechas = (e: EstadoCharla[]) =>
      e.filter((x) => x === 'dada' || x === 'atrasada').length;
    const celda = (e: EstadoCharla[]) =>
      e.length ? `${hechas(e)} de ${e.length}` : '';
    tabla(
      hoja,
      `Charlas · ${area} · Gestión ${anio} · ${resumen.dadas} de ${resumen.debian} dadas en los meses terminados`,
      [
        ['Mes', 16],
        ['PGR', 14],
        ['HSDMS', 14],
        ['Medio ambiente', 18],
        ['Libres', 10],
        ['Con atraso', 12],
        ['Faltaron', 12],
      ],
      meses.map((m) => [
        NOMBRE_MES[m.mes - 1],
        celda(m.pgr),
        celda(m.hsdms),
        celda(m.ambiente),
        m.libres,
        [...m.pgr, ...m.hsdms, ...m.ambiente].filter((e) => e === 'atrasada')
          .length,
        m.faltan,
      ]),
    );
    meses.forEach((m, i) => {
      const color =
        m.situacion === 'completo'
          ? COLOR.verde
          : m.situacion === 'incompleto'
            ? COLOR.ambar
            : null;
      if (color) hoja.getCell(i + 4, 1).fill = relleno(color);
    });
    return {
      nombre: `Charlas ${limpio(area)} gestión ${anio}.xlsx`,
      tipo: XLSX,
      contenido: Buffer.from(await libro.xlsx.writeBuffer()),
    };
  }

  // ── Interno ───────────────────────────────────────────────────────────────

  private async lista(id: string): Promise<Lista> {
    const { difusion, asistencias } = await this.difusiones.detalle(id);
    if (difusion.estado !== 'cerrada')
      throw new ConflictException('Primero cierre la lista.');
    return { difusion, asistencias };
  }

  private llenarHoja(
    libro: ExcelJS.Workbook,
    hoja: ExcelJS.Worksheet,
    { difusion: d }: Lista,
    filas: Asistencia[],
    pagina: number,
    paginas: number,
  ) {
    const marca = (t: TipoReunion) => (d.tipoReunion === t ? '_X_' : '____');
    hoja.getCell('B3').value =
      `TIPO DE REUNIÓN (marcar con X):     Informativa: ${marca('informativa')}           Coordinación: ${marca('coordinacion')}           Análisis Crítico: ${marca('analisis-critico')}           Otro: ${marca('otro')}\n\nTEMA DE LA REUNIÓN: ${d.tema}`;
    hoja.getCell('B5').value = diaLegible(d.dia);
    hoja.getCell('D5').value = d.lugar;
    hoja.getCell('H5').value =
      `de: ${horaEnBolivia(d.inicio)}      a: ${d.fin ? horaEnBolivia(d.fin) : ''}`;
    hoja.getCell('B7').value = `NOMBRE:  ${d.organizador}`;
    hoja.getCell('G7').value = `EMPRESA:  ${EMPRESA_TITULAR}`;

    const imagen = (base64: string, celda: ExcelJS.ImagePosition) =>
      hoja.addImage(
        libro.addImage({ base64, extension: extensionDe(base64) }),
        celda,
      );
    if (d.firmaOrganizador)
      imagen(d.firmaOrganizador.imagen, {
        tl: { col: 5.02, row: 6.08 },
        ext: { width: 120, height: 36 },
      });

    filas.forEach((a, i) => {
      const n = PRIMERA_FILA + i;
      const orden = pagina * FILAS_POR_HOJA + i + 1;
      const valores: [string, string][] = [
        ['B', `${orden}. ${a.nombre}`],
        ['D', a.empresa],
        ['E', a.ci],
        ['F', a.gerencia],
        ['G', a.cargo],
      ];
      for (const [columna, valor] of valores) {
        const celda = hoja.getCell(`${columna}${n}`);
        celda.value = valor;
        // Lo que no entra en una línea va en dos, con letra más chica: achicarlo
        // hasta que quepa en una lo dejaba ilegible.
        const dosLineas = valor.length > (LARGO_DE_LINEA[columna] ?? Infinity);
        estiloDeFila(celda, dosLineas);
      }
      imagen(a.firma.imagen, {
        tl: { col: 8.12, row: n - 1 + 0.08 },
        ext: { width: 92, height: 25 },
      });
    });
    // Las filas que sobran traían su número suelto.
    for (let i = filas.length; i < FILAS_POR_HOJA; i++) {
      const celda = hoja.getCell(`B${PRIMERA_FILA + i}`);
      celda.value = pagina * FILAS_POR_HOJA + i + 1;
      estiloDeFila(celda, false);
    }
    // Con la numeración automática, cada hoja del libro empezaba otra vez en 1.
    hoja.headerFooter = {
      ...hoja.headerFooter,
      oddFooter: `&C&"Calibri,Regular"&8Página ${pagina + 1} de ${paginas}`,
    };

    hoja.getCell('B41').value = observaciones(d);
    // El formato trae pares de celdas unidas aquí, y una unión no admite otra.
    hoja.unMergeCells('B41:I44');
    hoja.mergeCellsWithoutStyle('B41:I44');
    hoja.getCell('B41').alignment = { wrapText: true, vertical: 'top' };
  }
}

// ── Funciones sueltas ───────────────────────────────────────────────────────

/**
 * Al copiar una hoja, las celdas combinadas pierden el borde de las que quedan
 * tapadas: se copian una por una.
 */
function copiarEstilos(de: ExcelJS.Worksheet, a: ExcelJS.Worksheet) {
  for (let fila = 1; fila <= ULTIMA_FILA; fila++)
    for (let col = 1; col <= ULTIMA_COLUMNA; col++)
      a.getCell(fila, col).style = { ...de.getCell(fila, col).style };
}

/**
 * El estilo se reemplaza entero: las celdas del formato comparten el mismo
 * objeto, y cambiar una parte alcanzaba a las vecinas.
 */
function estiloDeFila(celda: ExcelJS.Cell, dosLineas: boolean) {
  celda.style = {
    ...celda.style,
    font: {
      ...celda.font,
      bold: false,
      size: dosLineas ? 8 : celda.font?.size,
    },
    alignment: {
      horizontal: 'left',
      vertical: 'middle',
      wrapText: dosLineas,
      shrinkToFit: !dosLineas,
    },
  };
}

function enPaginas(asistencias: Asistencia[]): Asistencia[][] {
  const paginas: Asistencia[][] = [];
  for (let i = 0; i < asistencias.length; i += FILAS_POR_HOJA)
    paginas.push(asistencias.slice(i, i + FILAS_POR_HOJA));
  return paginas.length ? paginas : [[]];
}

/** Solo lo que escribió la persona: el sistema no agrega nada por su cuenta. */
function observaciones(d: Difusion): string {
  return [d.observaciones ?? '', d.notas ?? '']
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => (/[.!?]$/.test(t) ? t : `${t}.`))
    .join(' ');
}

const extensionDe = (dataUrl: string): 'png' | 'jpeg' =>
  dataUrl.startsWith('data:image/png') ? 'png' : 'jpeg';

/** Sin los caracteres que Windows no admite en un nombre de archivo. */
const limpio = (texto: string): string =>
  texto
    .replace(/[\\/:*?"<>|\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const nombreDeArchivo = (d: Difusion): string =>
  limpio(`1.01.P02.F03 ${d.dia} ${d.tema}`).slice(0, 120);

const relleno = (argb: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb },
});

function tabla(
  hoja: ExcelJS.Worksheet,
  titulo: string,
  columnas: [string, number][],
  filas: (string | number)[][],
) {
  hoja.getCell('A1').value = titulo;
  hoja.getCell('A1').font = { bold: true, size: 14 };
  columnas.forEach(([nombre, ancho], i) => {
    hoja.getColumn(i + 1).width = ancho;
    const celda = hoja.getCell(3, i + 1);
    celda.value = nombre;
    celda.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    celda.fill = relleno(COLOR.petroleo);
  });
  filas.forEach((fila, f) =>
    fila.forEach((valor, c) => {
      const celda = hoja.getCell(f + 4, c + 1);
      celda.value = valor;
      celda.alignment = { vertical: 'top', wrapText: true };
    }),
  );
  hoja.views = [{ state: 'frozen', ySplit: 3 }];
}
