import { Injectable } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import * as PDFDocument from 'pdfkit';
import { GraficosHerramientasService } from './graficos-herramientas.service';
import type { ConsultaGraficosDto } from './dto/consulta-graficos.dto';
import type { ClaseDeEstado } from '../equipos/domain/estado-equipo';

export interface Documento {
  nombre: string;
  tipo: string;
  contenido: Buffer;
}

const XLSX =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PETROLEO = '#18364A';
const AMBAR = '#D97706';
const GRIS = '#5B6770';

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

const NOMBRE_ESTADO: Record<ClaseDeEstado, string> = {
  operativo: 'Operativo',
  inoperativo: 'Inoperativo',
  mantenimiento: 'Mantenimiento',
  'de-baja': 'De Baja',
  'parada-de-planta': 'Parada de planta',
};

const diaEnBolivia = (fecha: Date): string =>
  new Intl.DateTimeFormat('es-BO', {
    timeZone: 'America/La_Paz',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(fecha);

const paraArchivo = (t: string): string =>
  t.replace(/[^\p{L}\p{N}-]+/gu, '_').replace(/^_+|_+$/g, '');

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
    celda.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF18364A' },
    };
  });
  for (const fila of filas) {
    hoja.addRow(fila).alignment = { vertical: 'top', wrapText: true };
  }
  hoja.views = [{ state: 'frozen', ySplit: 3 }];
  hoja.autoFilter = {
    from: { row: 3, column: 1 },
    to: { row: 3, column: columnas.length },
  };
}

const excel = async (
  nombre: string,
  libro: ExcelJS.Workbook,
): Promise<Documento> => ({
  nombre: `${paraArchivo(nombre)}.xlsx`,
  tipo: XLSX,
  contenido: Buffer.from(await libro.xlsx.writeBuffer()),
});

/** El Excel y el PDF de los gráficos, y el Excel de una herramienta. */
@Injectable()
export class GraficosDocumentosService {
  constructor(private readonly servicio: GraficosHerramientasService) {}

  /** Las inspecciones del año: una fila por herramienta revisada. */
  async historialDelAñoExcel(
    consulta: ConsultaGraficosDto,
  ): Promise<Documento> {
    const { herramientas, inspecciones } =
      await this.servicio.inspeccionesDelAño(consulta);
    const libro = new ExcelJS.Workbook();
    const filas = inspecciones.flatMap((i) => {
      const suyas = i.equipos.filter((id) => herramientas.has(id));
      const fecha = diaEnBolivia(i.fecha);
      if (suyas.length === 0)
        return [
          [
            fecha,
            'Sin reconocer',
            i.tipos.join(', '),
            i.area,
            i.fallas.length ? 'No cumplió' : 'Cumplió',
            i.fallas.map((f) => f.pregunta).join('; '),
            i.fallas
              .map((f) => f.observacion)
              .filter(Boolean)
              .join('; '),
            i.inspector,
          ],
        ];
      return suyas.map((id) => {
        const h = herramientas.get(id);
        const fallas = i.fallas.filter((f) => f.equipos.includes(id));
        return [
          fecha,
          h?.codigo ?? '',
          h?.tipo ?? '',
          h?.area ?? '',
          !i.inoperativos.includes(id)
            ? 'Operativo'
            : i.enMantenimiento
              ? 'Mantenimiento'
              : 'Inoperativo',
          fallas.map((f) => f.pregunta).join('; '),
          fallas
            .map((f) => f.observacion)
            .filter(Boolean)
            .join('; '),
          i.inspector,
        ];
      });
    });
    tabla(
      libro.addWorksheet('Inspecciones'),
      `Inspecciones de herramientas y equipos · ${consulta.anio}, hasta ${NOMBRE_MES[consulta.mes - 1].toLowerCase()}`,
      [
        ['Fecha', 12],
        ['Herramienta', 20],
        ['Tipo', 18],
        ['Área', 26],
        ['Resultado', 14],
        ['No cumplió', 50],
        ['Observación', 40],
        ['Inspector', 28],
      ],
      filas,
    );
    return excel(
      `Herramientas_${consulta.anio}_${NOMBRE_MES[consulta.mes - 1]}`,
      libro,
    );
  }

  async herramientaExcel(equipoId: string): Promise<Documento> {
    const h = await this.servicio.historial(equipoId);
    const libro = new ExcelJS.Workbook();
    tabla(
      libro.addWorksheet('Historial'),
      `Historial de ${h.herramienta.codigo} · ${h.herramienta.area}`,
      [
        ['Fecha', 12],
        ['Resultado', 14],
        ['Observación', 60],
        ['Inspector', 30],
      ],
      h.filas.map((f) => [
        diaEnBolivia(f.fecha),
        NOMBRE_ESTADO[f.resultado],
        f.observacion,
        f.inspector,
      ]),
    );
    return excel(`Historial_${h.herramienta.codigo}`, libro);
  }

  async reportePdf(consulta: ConsultaGraficosDto): Promise<Documento> {
    const g = await this.servicio.graficos(consulta);
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const partes: Buffer[] = [];
    doc.on('data', (p: Buffer) => partes.push(p));
    const listo = new Promise<Buffer>((ok, mal) => {
      doc.on('end', () => ok(Buffer.concat(partes)));
      doc.on('error', mal);
    });

    const izquierda = 40;
    const ancho = doc.page.width - 80;
    const cabe = (alto: number) => {
      if (doc.y + alto > doc.page.height - 50) doc.addPage();
    };
    const titulo = (t: string) => {
      cabe(60);
      doc.moveDown(1);
      doc
        .font('Helvetica-Bold')
        .fontSize(12)
        .fillColor(PETROLEO)
        .text(t, izquierda, doc.y, { width: ancho });
      doc.moveDown(0.4);
    };
    /** Una fila «nombre — barra — valor»; la barra puede tener dos tramos. */
    const barra = (
      nombre: string,
      tramos: [number, string][],
      maximo: number,
      valor: string,
    ) => {
      doc.font('Helvetica').fontSize(9);
      const alto = Math.max(
        14,
        doc.heightOfString(nombre, { width: ancho * 0.42 }) + 3,
      );
      cabe(alto);
      const y = doc.y;
      doc.fillColor('#222').text(nombre, izquierda, y, { width: ancho * 0.42 });
      let x = izquierda + ancho * 0.45;
      for (const [n, color] of tramos) {
        const largo = maximo > 0 ? (n / maximo) * ancho * 0.4 : 0;
        if (largo > 0) doc.rect(x, y + 1, largo, 8).fill(color);
        x += largo;
      }
      doc
        .fillColor('#222')
        .text(valor, izquierda + ancho * 0.87, y, { width: ancho * 0.13 });
      doc.y = y + alto;
    };
    const vacio = (texto: string) =>
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor(GRIS)
        .text(texto, izquierda, doc.y, { width: ancho });

    doc
      .font('Helvetica-Bold')
      .fontSize(16)
      .fillColor(PETROLEO)
      .text('Herramientas y equipos', izquierda, 40);
    const filtros = [
      `${NOMBRE_MES[consulta.mes - 1]} ${consulta.anio}`,
      consulta.superintendencia,
      consulta.area,
      consulta.tipo,
      consulta.codigo && `Código: ${consulta.codigo}`,
    ].filter(Boolean);
    doc
      .font('Helvetica')
      .fontSize(10)
      .fillColor(GRIS)
      .text(filtros.join(' · '), izquierda, doc.y, { width: ancho });

    const r = g.resumen;
    titulo('Resumen del mes');
    const porcentaje = r.esperadas
      ? `${Math.round((r.alDia / r.esperadas) * 100)}% (${r.alDia} de ${r.esperadas})`
      : 'No tocaba ninguna';
    for (const [nombre, valor] of [
      ['Inspecciones', r.inspecciones],
      ['Herramientas al día', porcentaje],
      ['Atrasadas en inspección', r.atrasadas],
      ['Quedaron inoperativas', r.inoperativas],
      ['Inspecciones sin equipo reconocido', r.sinEquipoReconocido],
    ]) {
      const y = doc.y;
      doc.font('Helvetica').fontSize(10).fillColor('#222');
      doc.text(String(nombre), izquierda, y, { width: ancho * 0.5 });
      doc
        .font('Helvetica-Bold')
        .text(String(valor), izquierda + ancho * 0.5, y, {
          width: ancho * 0.5,
        });
    }

    titulo('Cumplimiento por área (inspeccionadas / atrasadas)');
    const mayor = Math.max(
      0,
      ...g.porArea.map((a) => a.inspeccionadas + a.atrasadas),
    );
    if (g.porArea.length === 0) vacio('No tocaba inspeccionar ninguna.');
    for (const a of g.porArea)
      barra(
        a.area,
        [
          [a.inspeccionadas, PETROLEO],
          [a.atrasadas, AMBAR],
        ],
        mayor,
        `${a.inspeccionadas} / ${a.atrasadas}`,
      );

    titulo('Últimos 12 meses: % de herramientas al día');
    for (const t of g.tendencia) {
      const [anio, mes] = t.mes.split('-').map(Number);
      barra(
        `${NOMBRE_MES[mes - 1]} ${anio}${t.esMesDeParada ? ' (parada de planta)' : ''}`,
        [[t.porcentaje ?? 0, PETROLEO]],
        100,
        t.porcentaje === null ? 'Sin datos' : `${t.porcentaje}%`,
      );
    }

    const lista = (
      nombre: string,
      filas: [string, number][],
      sinDatos: string,
    ) => {
      titulo(nombre);
      if (filas.length === 0) vacio(sinDatos);
      const maximo = Math.max(0, ...filas.map(([, n]) => n));
      for (const [n, v] of filas) barra(n, [[v, PETROLEO]], maximo, String(v));
    };
    lista(
      'Estado de las herramientas (hoy)',
      g.estados.map((e) => [NOMBRE_ESTADO[e.clase], e.cantidad]),
      '',
    );
    lista(
      'Preguntas que más fallan',
      g.preguntas.map((p) => [p.pregunta, p.veces]),
      'Ninguna pregunta crítica falló este mes.',
    );
    lista(
      'Reincidentes: inoperativas 2 veces o más en 6 meses',
      g.reincidentes.map((h) => [h.codigo, h.veces]),
      'Ninguna.',
    );
    lista(
      'Certificaciones de tecles por vencer (desde hoy)',
      [
        ['Ya vencidas', g.certificaciones.vencidas],
        ['En 30 días', g.certificaciones.en30],
        ['En 60 días', g.certificaciones.en60],
        ['En 90 días', g.certificaciones.en90],
      ],
      '',
    );
    lista(
      'Actividad por inspector',
      g.inspectores.map((i) => [i.inspector, i.inspecciones]),
      'Sin inspecciones este mes.',
    );

    doc.end();
    return {
      nombre: `${paraArchivo(`Reporte_herramientas_${consulta.anio}_${NOMBRE_MES[consulta.mes - 1]}`)}.pdf`,
      tipo: 'application/pdf',
      contenido: await listo,
    };
  }
}
