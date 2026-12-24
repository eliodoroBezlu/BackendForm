import { join } from 'path';
import { ConflictException, Injectable } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import * as PDFDocument from 'pdfkit';
import * as QRCode from 'qrcode';
import {
  CharlasCatalogoService,
  direccionDelMaterial,
} from './charlas-catalogo.service';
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
  qr: Buffer | null;
}

const XLSX =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Los documentos que salen de las charlas: la lista F03 y los resúmenes. */
@Injectable()
export class CharlasDocumentosService {
  constructor(
    private readonly difusiones: CharlasDifusionesService,
    private readonly catalogo: CharlasCatalogoService,
    private readonly vistas: CharlasVistasService,
  ) {}

  async listaExcel(id: string, origen?: string): Promise<Documento> {
    const lista = await this.lista(id, origen);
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

  async listaPdf(id: string, origen?: string): Promise<Documento> {
    const lista = await this.lista(id, origen);
    return {
      nombre: `${nombreDeArchivo(lista.difusion)}.pdf`,
      tipo: 'application/pdf',
      contenido: await dibujarPdf(lista, await logoDeLaPlantilla()),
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
        ['Sin contar', 12],
        ['1ª difusión', 14],
        ['2ª difusión', 14],
      ],
      vista.pgr.map((c) => [
        c.titulo,
        c.grupo,
        c.total,
        c.alcanzados,
        c.sinContar,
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

  private async lista(id: string, origen?: string): Promise<Lista> {
    const { difusion, asistencias } = await this.difusiones.detalle(id);
    if (difusion.estado !== 'cerrada')
      throw new ConflictException('Primero cierre la lista.');
    return { difusion, asistencias, qr: await this.qr(difusion, origen) };
  }

  /** El QR que abre el material; sin material no hay nada que abrir. */
  private async qr(difusion: Difusion, origen?: string) {
    if (!difusion.charlaId || !origen) return null;
    const charla = await this.catalogo
      .obtener(difusion.charlaId)
      .catch(() => null);
    if (!charla?.material) return null;
    return QRCode.toBuffer(direccionDelMaterial(origen, charla.codigo), {
      width: 240,
      margin: 0,
    });
  }

  private llenarHoja(
    libro: ExcelJS.Workbook,
    hoja: ExcelJS.Worksheet,
    { difusion: d, qr }: Lista,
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

    const imagen = (datos: string | Buffer, celda: ExcelJS.ImagePosition) =>
      hoja.addImage(
        libro.addImage(
          typeof datos === 'string'
            ? { base64: datos, extension: extensionDe(datos) }
            : {
                buffer: datos as unknown as ExcelJS.Buffer,
                extension: 'png',
              },
        ),
        celda,
      );
    if (d.firmaOrganizador)
      imagen(d.firmaOrganizador.imagen, {
        tl: { col: 5.02, row: 6.08 },
        ext: { width: 120, height: 36 },
      });
    if (qr)
      imagen(qr, {
        tl: { col: 8.35, row: 2.06 },
        ext: { width: 56, height: 56 },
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
        // Los nombres y cargos largos se achican para no salirse de la celda.
        celda.alignment = {
          ...celda.alignment,
          horizontal: 'left',
          vertical: 'middle',
          wrapText: false,
          shrinkToFit: true,
        };
      }
      imagen(a.firma.imagen, {
        tl: { col: 8.12, row: n - 1 + 0.08 },
        ext: { width: 92, height: 25 },
      });
    });
    // Las filas que sobran traían su número suelto.
    for (let i = filas.length; i < FILAS_POR_HOJA; i++)
      hoja.getCell(`B${PRIMERA_FILA + i}`).value =
        pagina * FILAS_POR_HOJA + i + 1;

    hoja.getCell('B41').value = [
      observaciones(d),
      paginas > 1 ? `Hoja ${pagina + 1} de ${paginas}.` : '',
    ]
      .filter(Boolean)
      .join(' ');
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

function enPaginas(asistencias: Asistencia[]): Asistencia[][] {
  const paginas: Asistencia[][] = [];
  for (let i = 0; i < asistencias.length; i += FILAS_POR_HOJA)
    paginas.push(asistencias.slice(i, i + FILAS_POR_HOJA));
  return paginas.length ? paginas : [[]];
}

function observaciones(d: Difusion): string {
  return [
    d.vez ? `${d.vez}ª difusión de la charla.` : '',
    d.observaciones ?? '',
    d.notas ?? '',
  ]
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

/** El logo de la empresa, tomado del formato oficial para no tener dos copias. */
async function logoDeLaPlantilla(): Promise<Buffer | null> {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.readFile(PLANTILLA);
  const imagen = libro.worksheets[0].getImages()[0];
  const datos = imagen && libro.getImage(Number(imagen.imageId)).buffer;
  return datos ? Buffer.from(datos as unknown as Uint8Array) : null;
}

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

/** La misma lista en PDF, con la disposición del formato oficial. */
function dibujarPdf(
  { difusion: d, asistencias, qr }: Lista,
  logo: Buffer | null,
): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'LETTER',
    margin: 32,
    bufferPages: true,
  });
  const partes: Buffer[] = [];
  const listo = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (p: Buffer) => partes.push(p));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
  });

  const X = 32;
  const ANCHO = doc.page.width - X * 2;
  const COLUMNAS: [string, number][] = [
    ['N°', 24],
    ['NOMBRE', 132],
    ['EMPRESA', 64],
    ['C.I.', 56],
    ['GERENCIA / DEPTO.', 110],
    ['CARGO', 82],
    ['FIRMA', ANCHO - 468],
  ];
  const caja = (x: number, y: number, w: number, h: number) =>
    doc.rect(x, y, w, h).lineWidth(0.7).stroke('#0F1E29');
  const texto = (
    t: string,
    x: number,
    y: number,
    w: number,
    h: number,
    { negrita = false, tam = 8, centro = false } = {},
  ) => {
    doc
      .font(negrita ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(tam)
      .fillColor('#0F1E29');
    const alto = Math.min(h - 4, doc.heightOfString(t, { width: w - 8 }));
    doc.text(t, x + 4, y + Math.max(2, (h - alto) / 2), {
      width: w - 8,
      height: h - 3,
      ellipsis: true,
      align: centro ? 'center' : 'left',
    });
  };

  const encabezado = (): number => {
    let y = 32;
    caja(X, y, 110, 44);
    if (logo) doc.image(logo, X + 8, y + 6, { fit: [94, 32] });
    else
      texto(EMPRESA_TITULAR, X, y, 110, 44, {
        negrita: true,
        tam: 14,
        centro: true,
      });
    caja(X + 110, y, ANCHO - 240, 44);
    texto('LISTA DE ASISTENCIA PARA REUNIONES', X + 110, y, ANCHO - 240, 44, {
      negrita: true,
      tam: 12,
      centro: true,
    });
    caja(X + ANCHO - 130, y, 130, 24);
    texto('1.01.P02.F03  Revisión: 5', X + ANCHO - 130, y, 130, 24, {
      negrita: true,
      centro: true,
    });
    caja(X + ANCHO - 130, y + 24, 130, 20);
    texto('INTERNA', X + ANCHO - 130, y + 24, 130, 20, {
      negrita: true,
      centro: true,
    });
    y += 44;

    caja(X, y, ANCHO, 50);
    const m = (t: TipoReunion) => (d.tipoReunion === t ? 'X' : '__');
    texto(
      `TIPO DE REUNIÓN:   Informativa: ${m('informativa')}     Coordinación: ${m('coordinacion')}     Análisis crítico: ${m('analisis-critico')}     Otro: ${m('otro')}`,
      X,
      y,
      ANCHO - 60,
      20,
    );
    texto(`TEMA DE LA REUNIÓN: ${d.tema}`, X, y + 20, ANCHO - 60, 28, {
      negrita: true,
      tam: 9,
    });
    if (qr) doc.image(qr, X + ANCHO - 48, y + 3, { width: 44 });
    y += 50;

    const tercio = ANCHO / 3;
    [
      `FECHA: ${diaLegible(d.dia)}`,
      `LUGAR: ${d.lugar}`,
      `HORARIO de: ${horaEnBolivia(d.inicio)}  a: ${d.fin ? horaEnBolivia(d.fin) : ''}`,
    ].forEach((t, i) => {
      caja(X + tercio * i, y, tercio, 20);
      texto(t, X + tercio * i, y, tercio, 20);
    });
    y += 20;

    [
      `ORGANIZADOR: ${d.organizador}`,
      'FIRMA:',
      `EMPRESA: ${EMPRESA_TITULAR}`,
    ].forEach((t, i) => {
      caja(X + tercio * i, y, tercio, 30);
      texto(t, X + tercio * i, y, tercio, 30);
    });
    if (d.firmaOrganizador)
      doc.image(imagenDe(d.firmaOrganizador.imagen), X + tercio + 40, y + 2, {
        fit: [tercio - 48, 26],
      });
    y += 30;

    let x = X;
    for (const [nombre, w] of COLUMNAS) {
      doc.rect(x, y, w, 18).fill('#E6EDF2');
      caja(x, y, w, 18);
      texto(nombre, x, y, w, 18, { negrita: true, tam: 7, centro: true });
      x += w;
    }
    return y + 18;
  };

  const ALTO_FILA = 22;
  let y = encabezado();
  asistencias.forEach((a, i) => {
    if (y + ALTO_FILA > doc.page.height - 90) {
      doc.addPage();
      y = encabezado();
    }
    const valores = [
      String(i + 1),
      a.nombre,
      a.empresa,
      a.ci,
      a.gerencia,
      a.cargo,
      '',
    ];
    let x = X;
    COLUMNAS.forEach(([, w], c) => {
      caja(x, y, w, ALTO_FILA);
      if (valores[c])
        texto(valores[c], x, y, w, ALTO_FILA, { tam: 7.5, centro: c === 0 });
      else if (c === COLUMNAS.length - 1)
        doc.image(imagenDe(a.firma.imagen), x + 4, y + 2, {
          fit: [w - 8, ALTO_FILA - 4],
          align: 'center',
        });
      x += w;
    });
    y += ALTO_FILA;
  });
  caja(X, y, ANCHO, 44);
  texto(`OBSERVACIONES / COMENTARIOS: ${observaciones(d)}`, X, y, ANCHO, 44);

  const { count } = doc.bufferedPageRange();
  for (let p = 0; p < count; p++) {
    doc.switchToPage(p);
    // El pie cae debajo del margen: sin esto PDFKit abre una hoja nueva.
    doc.page.margins.bottom = 0;
    doc
      .font('Helvetica')
      .fontSize(7)
      .fillColor('#3E6175')
      .text(`Hoja ${p + 1} de ${count}`, X, doc.page.height - 24, {
        width: ANCHO,
        align: 'right',
        lineBreak: false,
      });
  }
  doc.end();
  return listo;
}

const imagenDe = (dataUrl: string): Buffer =>
  Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
