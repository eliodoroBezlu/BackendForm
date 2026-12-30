import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import * as ExcelJS from 'exceljs';
import * as path from 'path';
import { Equipo, EquipoDocument } from './schemas/equipo.schema';
import { UbicacionService } from '../ubicacion/ubicacion.service';
import { ClasificacionService } from '../clasificacion/clasificacion.service';
import {
  DestinoEquipo,
  DestinoNoResuelto,
  ResolucionOrganizacionalService,
} from './importacion/resolucion-organizacional.service';
import { normalizarNombre } from '../../common/utils/nombres-organizacion.util';
import {
  separarResponsables,
  unirResponsables,
  type Responsable,
} from './domain/responsables';
import { revisarEspecificaciones } from './domain/especificaciones';
import { ConfigFormularioService } from '../config-formulario/config-formulario.service';
import {
  type Caracteristica,
  caracteristicaDeCabecera,
} from '../config-formulario/domain/caracteristicas';
import { RespaldoInventarioService } from './importacion/respaldo-inventario.service';
import { CambioEstadoService } from './cambio-estado.service';

/** Lo que pasaría (o pasó) con una fila: para la vista previa. */
export interface CambioDeFila {
  hoja: string;
  fila: number;
  codigo: string;
  accion: 'crear' | 'actualizar';
  /** Campos que cambian («marca», «responsables», «especificaciones.Voltaje»…). */
  campos: string[];
}

export interface MigracionResultado {
  exito: boolean;
  /** `true` si fue una simulación: no se escribió nada. */
  simulado: boolean;
  creados: number;
  actualizados: number;
  /** Equipos que ya estaban y el Excel no cambia. */
  sinCambios: number;
  omitidos: number;
  /** Tipos que no estaban en el catálogo (se crearon, o se crearían). */
  tiposNuevos: string[];
  /** «Tipo: columna» que el tipo no pedía (se agregaron, o se agregarían). */
  caracteristicasNuevas: string[];
  /** Nombres de «Responsable» que no son de nadie del padrón: quedan como texto. */
  responsablesSinPadron: string[];
  /** Fila por fila, solo las que crean o cambian algo. */
  cambios: CambioDeFila[];
  /** Carpeta del respaldo hecho antes de aplicar. */
  respaldo?: string;
  detalles: string[];
}

export interface OpcionesMigracion {
  /** Solo calcula qué haría: no crea ni cambia nada. */
  simular?: boolean;
  /** Quién importa: queda en `creadoPor`/`actualizadoPor`. */
  usuario?: string;
}

/** Lo que dura una corrida del importador. */
interface Corrida {
  simular: boolean;
  firma: string;
  /** Tipo de la hoja/Item → su clave y características (resuelto una vez). */
  tipos: Map<string, { clave: string; caracteristicas: Caracteristica[] }>;
  sinPadron: Set<string>;
  avisosPorHoja: Map<string, string[]>;
  /**
   * Lo que se consulta por fila, leído una sola vez. Con la base en otra
   * máquina, tres consultas por cada una de las 1.900 filas tardaban más que
   * lo que el proxy espera, y la página se quedaba en «Leyendo el Excel…».
   */
  equipos: Map<string, EquipoDocument>;
  ubicaciones: Map<string, UbicacionLeida>;
  clasificaciones: Map<string, ClasificacionLeida>;
  /** Equipos ya escritos en esta corrida: si se repiten, se vuelven a leer. */
  escritos: Set<string>;
  /** Escrituras en curso; van en tandas y no de a una. */
  pendientes: Promise<void>[];
}

type UbicacionLeida = Awaited<ReturnType<UbicacionService['buscarPorRuta']>>;
type ClasificacionLeida = Awaited<
  ReturnType<ClasificacionService['buscarPorNombre']>
>;

const ESCRITURAS_A_LA_VEZ = 25;

/**
 * De qué columnas sale cada campo. Una hoja **sin** la columna no opina sobre
 * ese campo: el equipo conserva el que tiene.
 */
const COLUMNAS_DE = {
  descripcion: ['descripción del equipo', 'descripcion del equipo'],
  marca: ['marca'],
  modelo: ['modelo'],
  cantidad: ['cantidad'],
  codigo_antiguo: ['cod. antiguo', 'codigo antiguo'],
  num_serie: ['número de serie', 'numero de serie', 'nº de serie'],
  codigo_parte: ['codigo de parte', 'código de parte'],
  placa: ['placa'],
  frecuencia_uso: ['frecuencia de uso'],
  estado: ['estado'],
  observaciones: ['observaciones'],
  ubicacion_id: ['ubicación', 'ubicacion'],
  clasificacion_id: ['clasificacion', 'clasificación'],
};

/** La identidad de un equipo: su código y su RFID (o ninguno). */
const claveDeEquipo = (codigo: string, rfid?: string | null): string =>
  JSON.stringify([codigo, rfid ?? null]);

/** Máximo de avisos de valores por hoja en el informe. */
const MAX_AVISOS_POR_HOJA = 15;

function mensajeDeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Cabeceras de una hoja, ya localizadas por columna. */
interface Cabeceras {
  /** nombre en minúsculas → número de columna */
  mapa: Record<string, number>;
  /** nombre tal cual aparece en la hoja → número de columna */
  original: Record<string, number>;
}

@Injectable()
export class MigracionService {
  private readonly logger = new Logger(MigracionService.name);
  private readonly localExcelPath = path.join(
    process.cwd(),
    'src',
    'templates',
    'Inventario.xlsx',
  );

  /** Hojas de configuración del libro; no son inventario. */
  private readonly hojasIgnorar = [
    'Hoja1',
    'Hoja2',
    'Hoja3',
    'ParaCopiar (2)',
    'ParaCopiar',
  ];

  /**
   * Hojas que **no** son un solo tipo de equipo: el tipo sale de la columna
   * «Item», no del nombre de la hoja.
   *
   * `ArnesAuConAncl` es una sola hoja porque los cuatro grupos comparten el
   * formato del inventario, pero dentro conviven cinco equipos distintos
   * (`Arnes`, `ConectorTT`, `ConectorAN`, `Autoretractil`, `Retractil`) que se
   * inspeccionan por separado. Guardarlos todos como «ArnesAuConAncl» obligaba
   * a elegir entre 1.425 equipos en el selector.
   *
   * Va declarado a mano, y no deducido de «la hoja tiene varios Items», para
   * que una errata de captura no invente un tipo de equipo en silencio. Cuando
   * una hoja se subdivide sin declararse, el importador lo avisa en el informe.
   */
  private readonly hojasSubdivididasPorItem = new Set(['ArnesAuConAncl']);

  /**
   * Columnas que ya tienen un campo propio en el modelo. Todo lo demás de la
   * hoja se guarda como especificación dinámica, que es lo que permite que
   * «Normativa» o «Tipo de vehículo» lleguen sin tocar el esquema.
   */
  private readonly camposComunesExcel = [
    'item',
    'area',
    'cantidad',
    'clasificacion',
    'clasificación',
    'descripción del equipo',
    'descripcion del equipo',
    'marca',
    'modelo',
    'cod. antiguo',
    'codigo antiguo',
    'número de serie',
    'numero de serie',
    'nº de serie',
    'cód. nuevo asig',
    'cod. nuevo asig',
    'codigo de parte',
    'código de parte',
    'ubicación',
    'ubicacion',
    'frecuencia de uso',
    'estado',
    'observaciones',
    'responsable',
    'placa',
    'id', // ID de las tablas de validación del libro
  ];

  /** Nombres de columna que traen el identificador físico RFID. */
  private readonly clavesRfid = ['id unico rfid (epc)', 'id único rfid (epc)'];

  /** Valor que el inventario usa para «no clasificado». */
  private readonly clasificacionVacia = 'SIN CLASIFICACION';

  constructor(
    @InjectModel(Equipo.name)
    private readonly equipoModel: Model<EquipoDocument>,
    private readonly ubicacionService: UbicacionService,
    private readonly clasificacionService: ClasificacionService,
    private readonly resolucion: ResolucionOrganizacionalService,
    private readonly tiposEquipo: ConfigFormularioService,
    private readonly respaldo: RespaldoInventarioService,
    private readonly cambiosDeEstado: CambioEstadoService,
  ) {}

  async ejecutarMigracionDesdePath(
    opciones: OpcionesMigracion = {},
  ): Promise<MigracionResultado> {
    this.logger.log(
      `Iniciando migración desde archivo local: ${this.localExcelPath}`,
    );
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.readFile(this.localExcelPath);
      return await this.procesarLibroExcel(workbook, opciones);
    } catch (error) {
      const detalle = mensajeDeError(error);
      this.logger.error(`Error al leer archivo de Excel: ${detalle}`);
      throw new Error(`Error en migración: ${detalle}`);
    }
  }

  async ejecutarMigracionDesdeBuffer(
    buffer: Buffer,
    opciones: OpcionesMigracion = {},
  ): Promise<MigracionResultado> {
    this.logger.log(
      `Iniciando ${opciones.simular ? 'simulación' : 'migración'} desde buffer subido por HTTP`,
    );
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(buffer);
      return await this.procesarLibroExcel(workbook, opciones);
    } catch (error) {
      const detalle = mensajeDeError(error);
      this.logger.error(`Error al cargar buffer de Excel: ${detalle}`);
      throw new Error(`Error en migración: ${detalle}`);
    }
  }

  private async procesarLibroExcel(
    workbook: ExcelJS.Workbook,
    opciones: OpcionesMigracion,
  ): Promise<MigracionResultado> {
    await this.resolucion.precargar();

    const simular = !!opciones.simular;
    const total: MigracionResultado = {
      exito: true,
      simulado: simular,
      creados: 0,
      actualizados: 0,
      sinCambios: 0,
      omitidos: 0,
      tiposNuevos: [],
      caracteristicasNuevas: [],
      responsablesSinPadron: [],
      cambios: [],
      detalles: [],
    };
    const corrida: Corrida = {
      simular,
      firma: `importación Excel${opciones.usuario ? ` (${opciones.usuario})` : ''}`,
      tipos: new Map(),
      sinPadron: new Set(),
      avisosPorHoja: new Map(),
      equipos: new Map(),
      ubicaciones: new Map(),
      clasificaciones: new Map(),
      escritos: new Set(),
      pendientes: [],
    };
    for (const e of await this.equipoModel.find().exec()) {
      const clave = claveDeEquipo(e.codigo, e.rfid);
      if (!corrida.equipos.has(clave)) corrida.equipos.set(clave, e);
    }

    // Antes de escribir, una copia de lo que se puede tocar: el inventario,
    // los tipos, las ubicaciones y las clasificaciones.
    if (!simular) total.respaldo = await this.respaldo.respaldar();

    for (const sheet of workbook.worksheets) {
      if (this.hojasIgnorar.includes(sheet.name) || sheet.rowCount === 0) {
        continue;
      }
      await this.procesarHoja(sheet, total, corrida);
    }

    for (const [hoja, avisos] of corrida.avisosPorHoja) {
      const extra = avisos.length - MAX_AVISOS_POR_HOJA;
      total.detalles.push(
        ...avisos.slice(0, MAX_AVISOS_POR_HOJA),
        ...(extra > 0
          ? [`'${hoja}': ${extra} valores más con el mismo tipo de aviso.`]
          : []),
      );
    }
    total.responsablesSinPadron = [...corrida.sinPadron].sort((a, b) =>
      a.localeCompare(b, 'es'),
    );

    this.logger.log(
      `${simular ? 'Simulación' : 'Migración'} terminada: ${total.creados} creados, ${total.actualizados} actualizados, ${total.sinCambios} sin cambios, ${total.omitidos} omitidos`,
    );
    return total;
  }

  /**
   * El tipo del catálogo para un texto de hoja o de «Item», con las columnas
   * de características que trae la hoja. Si no existe (o le faltan
   * características) lo completa; en una simulación solo lo anota.
   */
  private async tipoDeFila(
    texto: string,
    columnas: string[],
    corrida: Corrida,
    total: MigracionResultado,
  ): Promise<{ clave: string; caracteristicas: Caracteristica[] }> {
    const cache = corrida.tipos.get(texto);
    if (cache) return cache;

    let resultado: { clave: string; caracteristicas: Caracteristica[] };
    if (corrida.simular) {
      const tipo = await this.tiposEquipo.buscar(texto);
      const caracteristicas = (tipo?.campos ?? []) as Caracteristica[];
      if (!tipo) total.tiposNuevos.push(texto);
      const nuevas = columnas.filter(
        (c) => !caracteristicaDeCabecera(caracteristicas, c),
      );
      total.caracteristicasNuevas.push(
        ...nuevas.map((c) => `${tipo?.nombre ?? texto}: ${c}`),
      );
      resultado = { clave: tipo?.tipo_equipo ?? texto, caracteristicas };
    } else {
      const { tipo, creado, nuevas } = await this.tiposEquipo.asegurarTipo(
        texto,
        columnas,
      );
      if (creado) {
        total.tiposNuevos.push(texto);
        total.detalles.push(
          `Tipo de equipo nuevo en el catálogo: '${texto}'. Revise su nombre y sus características en «Tipos de equipo».`,
        );
      }
      total.caracteristicasNuevas.push(
        ...nuevas.map((c) => `${tipo.nombre ?? tipo.tipo_equipo}: ${c}`),
      );
      resultado = {
        clave: tipo.tipo_equipo,
        caracteristicas: (tipo.campos ?? []) as Caracteristica[],
      };
    }
    corrida.tipos.set(texto, resultado);
    return resultado;
  }

  private async procesarHoja(
    sheet: ExcelJS.Worksheet,
    total: MigracionResultado,
    corrida: Corrida,
  ): Promise<void> {
    const cabeceras = this.leerCabeceras(sheet);

    const colCodigo =
      cabeceras.mapa['cód. nuevo asig'] ??
      cabeceras.mapa['cod. nuevo asig'] ??
      cabeceras.mapa['codigo interno'];
    if (!colCodigo) {
      total.detalles.push(
        `Hoja '${sheet.name}' omitida: no se encontró la columna 'Cód. Nuevo Asig'`,
      );
      return;
    }

    const colRfid = this.clavesRfid
      .map((k) => cabeceras.mapa[k])
      .find((c) => c !== undefined);

    // Columnas que ya viajan en un campo propio y no deben duplicarse dentro
    // de `especificaciones`.
    const columnasPropias = new Set<number>([colCodigo]);
    if (colRfid) columnasPropias.add(colRfid);

    const clasificacionHoja = this.clasificacionPredominante(sheet, cabeceras);

    // Una hoja subdividida aporta varios tipos de equipo; el resto, uno solo.
    const tipoPorItem = this.hojasSubdivididasPorItem.has(sheet.name);
    const items = this.itemsDistintos(sheet, cabeceras);
    if (!tipoPorItem && items.length > 1) {
      total.detalles.push(
        `Hoja '${sheet.name}': la columna 'Item' trae ${items.length} valores ` +
          `distintos (${items.join(', ')}). Si son tipos de equipo distintos, ` +
          `declarar la hoja en 'hojasSubdivididasPorItem'; por ahora todos se ` +
          `guardan como '${sheet.name}'.`,
      );
    }

    this.logger.log(
      `Procesando hoja '${sheet.name}': código en columna ${colCodigo}` +
        (colRfid ? `, RFID en columna ${colRfid}` : ', sin columna RFID') +
        (clasificacionHoja ? `, clasificación '${clasificacionHoja}'` : '') +
        (tipoPorItem
          ? `, tipo por 'Item' (${items.length}: ${items.join(', ')})`
          : ''),
    );

    // Un mismo par (código, RFID) repetido dentro de la hoja no es un equipo
    // que cambió: es un error de captura. Sin esto la segunda fila pisaba
    // silenciosamente a la primera.
    const vistos = new Map<string, number>();

    for (let r = 2; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const codigo = this.getCellStringValue(row.getCell(colCodigo));

      if (this.esCodigoInvalido(codigo)) continue;

      const item = this.valor(row, cabeceras, ['item']);
      const areaTexto = this.valor(row, cabeceras, ['area']);
      if (!item && !areaTexto) continue;

      const rfid = colRfid
        ? this.getCellStringValue(row.getCell(colRfid)) || undefined
        : undefined;

      const clave = `${codigo}|${rfid ?? ''}`;
      const filaPrevia = vistos.get(clave);
      if (filaPrevia !== undefined) {
        total.omitidos++;
        total.detalles.push(
          `'${sheet.name}' fila ${r}: '${codigo}'${rfid ? ` / ${rfid}` : ''} ya aparece en la fila ${filaPrevia}; se conserva la primera.`,
        );
        continue;
      }
      vistos.set(clave, r);

      try {
        await this.guardarFila({
          sheet,
          row,
          cabeceras,
          codigo,
          rfid,
          item,
          areaTexto,
          columnasPropias,
          clasificacionHoja,
          tipoPorItem,
          total,
          corrida,
        });
      } catch (err) {
        if (err instanceof DestinoNoResuelto) {
          total.omitidos++;
          total.detalles.push(
            `'${sheet.name}' fila ${r} ('${codigo}'): ${err.message}`,
          );
          continue;
        }
        this.anotarFallo(err, sheet.name, r, total);
      }
      if (corrida.pendientes.length >= ESCRITURAS_A_LA_VEZ) {
        await this.terminarEscrituras(corrida);
      }
    }
    await this.terminarEscrituras(corrida);
  }

  /** Una fila que no se pudo guardar no detiene a las demás. */
  private anotarFallo(
    err: unknown,
    hoja: string,
    fila: number,
    total: MigracionResultado,
  ): void {
    const detalle = mensajeDeError(err);
    this.logger.error(`Error procesando fila ${fila} en '${hoja}': ${detalle}`);
    total.omitidos++;
    total.detalles.push(`Error en fila ${fila} de '${hoja}': ${detalle}`);
  }

  private async terminarEscrituras(corrida: Corrida): Promise<void> {
    await Promise.all(corrida.pendientes);
    corrida.pendientes = [];
  }

  /** `leer` una sola vez por texto; lo demás sale de lo ya leído. */
  private async unaVez<T>(
    leidos: Map<string, T>,
    texto: string,
    leer: () => Promise<T>,
  ): Promise<T> {
    if (!leidos.has(texto)) leidos.set(texto, await leer());
    return leidos.get(texto) as T;
  }

  private async guardarFila(ctx: {
    sheet: ExcelJS.Worksheet;
    row: ExcelJS.Row;
    cabeceras: Cabeceras;
    codigo: string;
    rfid?: string;
    item?: string;
    areaTexto?: string;
    columnasPropias: Set<number>;
    clasificacionHoja?: string;
    tipoPorItem: boolean;
    total: MigracionResultado;
    corrida: Corrida;
  }): Promise<void> {
    const { sheet, row, cabeceras, codigo, rfid, item, total, corrida } = ctx;

    // Una o varias personas separadas por «/», cada una buscada en el padrón
    // (con vínculo si está; si no, texto libre). La camioneta de un
    // superintendente o del gerente se ubica por la primera.
    //
    // Una hoja **sin** columna «Responsable» no opina: los responsables que se
    // cargaron desde la pantalla se conservan. Con la columna, el Excel manda
    // (una celda vacía los quita), como en el resto de sus columnas.
    const traeResponsables = cabeceras.mapa['responsable'] !== undefined;
    const nombres = separarResponsables(
      this.valor(row, cabeceras, ['responsable']),
    );
    const responsables = nombres.map((nombre) => {
      const delPadron = this.resolucion.responsableDelPadron(nombre);
      if (!delPadron) corrida.sinPadron.add(nombre);
      return delPadron ?? { nombre };
    });
    const destino: DestinoEquipo = this.resolucion.resolver(
      ctx.areaTexto ?? '',
      nombres[0],
    );

    // Admite rutas: «Taller de flotación > Bodega 1 > Estante A». Ver
    // `UbicacionService.findOrCreateByRuta` y la norma de carga en
    // FormNext/mds/implementation_planUbicacionesJerarquicas.md.
    const ubicacionTexto =
      this.valor(row, cabeceras, ['ubicación', 'ubicacion']) ?? 'Sin Ubicación';
    const ubicacion = await this.unaVez(
      corrida.ubicaciones,
      ubicacionTexto,
      (): Promise<UbicacionLeida> =>
        corrida.simular
          ? this.ubicacionService.buscarPorRuta(ubicacionTexto)
          : this.ubicacionService.findOrCreateByRuta(ubicacionTexto),
    );

    const clasificacionTexto =
      this.clasificacionDeFila(row, cabeceras) ??
      ctx.clasificacionHoja ??
      item ??
      'Sin Clasificación';
    const clasificacion = await this.unaVez(
      corrida.clasificaciones,
      clasificacionTexto,
      (): Promise<ClasificacionLeida> =>
        corrida.simular
          ? this.clasificacionService.buscarPorNombre(clasificacionTexto)
          : this.clasificacionService.findByNameOrCreate(clasificacionTexto),
    );

    const cantidad = Number(this.valor(row, cabeceras, ['cantidad']) ?? 1);

    // En una hoja subdividida el tipo lo pone la fila. Si esa celda quedó
    // vacía se cae al nombre de la hoja —el equipo se guarda igual— pero se
    // avisa, porque significa que no aparecerá en el formulario de su tipo.
    let tipoTexto = sheet.name;
    if (ctx.tipoPorItem) {
      if (item) {
        tipoTexto = item;
      } else {
        total.detalles.push(
          `'${sheet.name}' fila ${row.number} ('${codigo}'): sin 'Item'; ` +
            `se guarda como '${sheet.name}'.`,
        );
      }
    }
    // El tipo sale del catálogo (por clave, nombre o un nombre anterior), y
    // cada columna de características va a la clave que le corresponde.
    const columnasEspec = this.columnasDeEspecificaciones(
      cabeceras,
      ctx.columnasPropias,
    );
    const tipo = await this.tipoDeFila(
      tipoTexto,
      columnasEspec,
      corrida,
      total,
    );

    const datos: Record<string, unknown> = {
      codigo,
      rfid,
      // La hoja de vehículos casi no trae descripción; el `Item` («Vehiculo»)
      // es lo que hace legible al equipo en el selector de inspección.
      descripcion:
        this.valor(row, cabeceras, COLUMNAS_DE.descripcion) ??
        `${item ?? sheet.name} ${codigo}`,
      marca: this.valor(row, cabeceras, COLUMNAS_DE.marca),
      modelo: this.valor(row, cabeceras, COLUMNAS_DE.modelo),
      cantidad: Number.isNaN(cantidad) ? 1 : cantidad,
      codigo_antiguo: this.valor(row, cabeceras, COLUMNAS_DE.codigo_antiguo),
      num_serie: this.valor(row, cabeceras, COLUMNAS_DE.num_serie),
      codigo_parte: this.valor(row, cabeceras, COLUMNAS_DE.codigo_parte),
      placa: this.valor(row, cabeceras, COLUMNAS_DE.placa),
      frecuencia_uso: this.valor(row, cabeceras, COLUMNAS_DE.frecuencia_uso),
      estado: this.valor(row, cabeceras, COLUMNAS_DE.estado),
      observaciones: this.valor(row, cabeceras, COLUMNAS_DE.observaciones),
      ...(traeResponsables && {
        responsables: responsables.length ? responsables : undefined,
      }),
      tipo_equipo: tipo.clave,
      ambito: destino.ambito,
      area_id: destino.area_id,
      superintendencia_id: destino.superintendencia_id,
      gerencia_id: destino.gerencia_id,
      subarea: destino.subarea,
      ubicacion_id: ubicacion?._id as Types.ObjectId | undefined,
      clasificacion_id: clasificacion?._id as Types.ObjectId | undefined,
      actualizadoPor: corrida.firma,
    };

    // La identidad es el par (código, RFID). `rfid: null` alcanza también a los
    // documentos que no tienen el campo, que es el caso de todo lo que no lleva
    // tag físico.
    const clave = claveDeEquipo(codigo, rfid);
    let existente = corrida.equipos.get(clave) ?? null;
    if (corrida.escritos.has(clave)) {
      await this.terminarEscrituras(corrida);
      existente = await this.equipoModel
        .findOne({ codigo, rfid: rfid ?? null })
        .exec();
    }

    if (existente) {
      for (const [campo, columnas] of Object.entries(COLUMNAS_DE)) {
        if (!columnas.some((c) => cabeceras.mapa[c] !== undefined))
          delete datos[campo];
      }
      // El estado lo cambian también las inspecciones y la pantalla: una celda
      // vacía no puede devolver a «Operativo» un equipo inoperativo.
      if (!datos.estado) delete datos.estado;
    }

    // Las especificaciones se **fusionan**, no se reemplazan: el panel de
    // equipos escribe en el mismo objeto, y una columna que el Excel no tiene
    // (porque se llenó a mano) desaparecía en la siguiente importación. El
    // Excel manda sobre sus propias columnas; lo demás se conserva.
    //
    // Los valores se convierten como en la pantalla (números, sí/no, fechas,
    // listas), pero sin trabar la fila: lo que no cumple se guarda tal cual
    // y queda en los avisos.
    const delExcel = this.especificaciones(
      row,
      cabeceras,
      ctx.columnasPropias,
      tipo.caracteristicas,
    );
    const revisadas = revisarEspecificaciones(tipo.caracteristicas, delExcel, {
      estricto: false,
    });
    if (revisadas.avisos.length) {
      const avisos = corrida.avisosPorHoja.get(sheet.name) ?? [];
      avisos.push(
        ...revisadas.avisos.map(
          (a) => `'${sheet.name}' fila ${row.number} ('${codigo}'): ${a}`,
        ),
      );
      corrida.avisosPorHoja.set(sheet.name, avisos);
    }
    datos.especificaciones = existente
      ? { ...(existente.especificaciones ?? {}), ...revisadas.valores }
      : revisadas.valores;

    const cambio = (accion: CambioDeFila['accion'], campos: string[]) =>
      total.cambios.push({
        hoja: sheet.name,
        fila: row.number,
        codigo,
        accion,
        campos,
      });

    if (corrida.simular) {
      if (!ubicacion) {
        total.detalles.push(
          `'${sheet.name}' fila ${row.number} ('${codigo}'): ubicación nueva '${ubicacionTexto}'.`,
        );
      }
      if (existente) {
        const campos = this.camposQueCambian(existente, datos, {
          ubicacionNueva: !ubicacion,
          clasificacionNueva: !clasificacion,
        });
        if (campos.length) {
          cambio('actualizar', campos);
          total.actualizados++;
        } else {
          total.sinCambios++;
        }
      } else {
        cambio('crear', []);
        total.creados++;
      }
      return;
    }

    const escribir = (tarea: () => Promise<void>) => {
      corrida.escritos.add(clave);
      corrida.pendientes.push(
        tarea().catch((err: unknown) =>
          this.anotarFallo(err, sheet.name, row.number, total),
        ),
      );
    };

    if (existente) {
      const campos = this.camposQueCambian(existente, datos, {
        ubicacionNueva: false,
        clasificacionNueva: false,
      });
      if (campos.length === 0) {
        total.sinCambios++;
        return;
      }
      // Un equipo que sube de ámbito deja de pertenecer al anterior. Sin el
      // `$unset` quedaría con dos referencias y el selector lo mostraría dos
      // veces.
      const set: Record<string, unknown> = {};
      const unset: Record<string, ''> = {};
      for (const [k, v] of Object.entries(datos)) {
        if (v === undefined) unset[k] = '';
        else set[k] = v;
      }
      const { _id: id, estado: antes } = existente;
      escribir(async () => {
        await this.equipoModel
          .findByIdAndUpdate(id, { $set: set, $unset: unset })
          .exec();
        if (campos.includes('estado'))
          await this.cambiosDeEstado.anotar({
            equipo_id: id as Types.ObjectId,
            codigo,
            antes: antes || 'Operativo',
            despues: (datos.estado as string | undefined) || 'Operativo',
            motivo: 'Carga del Excel del inventario',
            origen: 'excel',
            usuario: corrida.firma,
          });
        cambio('actualizar', campos);
        total.actualizados++;
      });
    } else {
      escribir(async () => {
        await new this.equipoModel({
          ...datos,
          creadoPor: corrida.firma,
        }).save();
        cambio('crear', []);
        total.creados++;
      });
    }
  }

  /**
   * Qué campos de un equipo que ya existe cambiaría la fila del Excel. Sirve
   * para la vista previa y para no tocar (ni firmar) los que quedan igual.
   */
  private camposQueCambian(
    existente: EquipoDocument,
    datos: Record<string, unknown>,
    nuevos: { ubicacionNueva: boolean; clasificacionNueva: boolean },
  ): string[] {
    const texto = (v: unknown) =>
      v === undefined || v === null ? '' : String(v).trim();
    const campos: string[] = [];
    const doc = existente.toObject() as Record<string, unknown>;

    for (const [k, v] of Object.entries(datos)) {
      if (k === 'especificaciones' || k === 'actualizadoPor') continue;
      if (k === 'responsables') {
        const antes = unirResponsables(
          (doc.responsables as Responsable[] | undefined) ?? [],
        );
        if (
          antes !== unirResponsables((v as Responsable[] | undefined) ?? [])
        ) {
          campos.push('responsables');
        }
        continue;
      }
      if (k === 'ubicacion_id' && nuevos.ubicacionNueva) {
        campos.push('ubicación');
        continue;
      }
      if (k === 'clasificacion_id' && nuevos.clasificacionNueva) {
        campos.push('clasificación');
        continue;
      }
      if (texto(doc[k]) !== texto(v)) campos.push(k);
    }

    const antes = (doc.especificaciones ?? {}) as Record<string, unknown>;
    const despues = (datos.especificaciones ?? {}) as Record<string, unknown>;
    for (const k of new Set([...Object.keys(antes), ...Object.keys(despues)])) {
      if (texto(antes[k]) !== texto(despues[k])) {
        campos.push(`especificaciones.${k}`);
      }
    }
    return campos;
  }

  /** Las cabeceras de la hoja que van a `especificaciones`. */
  private columnasDeEspecificaciones(
    cabeceras: Cabeceras,
    columnasPropias: Set<number>,
  ): string[] {
    return Object.entries(cabeceras.original)
      .filter(
        ([nombre, col]) => !this.esColumnaPropia(nombre, col, columnasPropias),
      )
      .map(([nombre]) => nombre);
  }

  private esColumnaPropia(
    nombre: string,
    col: number,
    columnasPropias: Set<number>,
  ): boolean {
    return (
      columnasPropias.has(col) ||
      this.camposComunesExcel.includes(nombre.toLowerCase())
    );
  }

  // ── Lectura de la hoja ──────────────────────────────────────────────────

  /**
   * Cabeceras de la fila 1, desde la primera columna con texto hasta el primer
   * hueco.
   *
   * Las hojas del inventario tienen las tablas de validación («ID», «Area»,
   * «Estado»…) a la derecha, separadas por una columna vacía. Antes se cortaba
   * en la columna 20 por si acaso, y eso dejaba fuera «Observaciones» en la
   * hoja de amoladoras, que llega hasta la 21.
   */
  private leerCabeceras(sheet: ExcelJS.Worksheet): Cabeceras {
    const mapa: Record<string, number> = {};
    const original: Record<string, number> = {};
    let empezo = false;

    for (let c = 1; c <= sheet.columnCount; c++) {
      const texto = this.getCellStringValue(sheet.getCell(1, c));
      if (!texto) {
        if (empezo) break; // fin del bloque de datos
        continue; // columnas vacías a la izquierda
      }
      empezo = true;
      const clave = texto.toLowerCase();
      // La primera ocurrencia manda: si una cabecera se repite, la de la
      // izquierda es la del bloque de datos.
      if (mapa[clave] === undefined) mapa[clave] = c;
      if (original[texto] === undefined) original[texto] = c;
    }
    return { mapa, original };
  }

  /**
   * Clasificación más frecuente de la hoja, ignorando las celdas vacías y los
   * «Sin clasificación».
   *
   * En el inventario de SPCC solo 34 de 1.425 filas traen la clasificación
   * escrita; las demás están en blanco pero son lo mismo. Deducirla de la hoja
   * evita 1.391 equipos sin clasificar.
   */
  private clasificacionPredominante(
    sheet: ExcelJS.Worksheet,
    cabeceras: Cabeceras,
  ): string | undefined {
    const col =
      cabeceras.mapa['clasificacion'] ?? cabeceras.mapa['clasificación'];
    if (!col) return undefined;

    const cuenta = new Map<string, number>();
    for (let r = 2; r <= sheet.rowCount; r++) {
      const v = this.getCellStringValue(sheet.getRow(r).getCell(col));
      if (!v || normalizarNombre(v) === this.clasificacionVacia) continue;
      cuenta.set(v, (cuenta.get(v) ?? 0) + 1);
    }
    if (cuenta.size === 0) return undefined;

    return [...cuenta].sort((a, b) => b[1] - a[1])[0][0];
  }

  /**
   * Valores distintos de la columna «Item», de más a menos frecuentes.
   *
   * Sirve para dos cosas: saber en qué tipos se divide una hoja declarada como
   * subdividida, y detectar las que se subdividieron en el Excel sin avisar.
   */
  private itemsDistintos(
    sheet: ExcelJS.Worksheet,
    cabeceras: Cabeceras,
  ): string[] {
    const col = cabeceras.mapa['item'];
    if (!col) return [];

    const cuenta = new Map<string, number>();
    for (let r = 2; r <= sheet.rowCount; r++) {
      const v = this.getCellStringValue(sheet.getRow(r).getCell(col));
      if (!v || this.esCodigoInvalido(v)) continue;
      cuenta.set(v, (cuenta.get(v) ?? 0) + 1);
    }
    return [...cuenta].sort((a, b) => b[1] - a[1]).map(([nombre]) => nombre);
  }

  private clasificacionDeFila(
    row: ExcelJS.Row,
    cabeceras: Cabeceras,
  ): string | undefined {
    const v = this.valor(row, cabeceras, ['clasificacion', 'clasificación']);
    if (!v || normalizarNombre(v) === this.clasificacionVacia) return undefined;
    return v;
  }

  /** Todo lo que la hoja trae y el modelo no tiene como campo propio. */
  /**
   * Todo lo que la hoja trae y el modelo no tiene como campo propio, con la
   * clave de la característica del tipo que nombra la cabecera (por su clave
   * o por su etiqueta). Una cabecera que el tipo no tiene —solo en una
   * simulación, porque al aplicar el tipo ya la registró— va con su texto.
   */
  private especificaciones(
    row: ExcelJS.Row,
    cabeceras: Cabeceras,
    columnasPropias: Set<number>,
    caracteristicas: readonly Caracteristica[],
  ): Record<string, string> {
    const specs: Record<string, string> = {};
    for (const [nombre, col] of Object.entries(cabeceras.original)) {
      if (this.esColumnaPropia(nombre, col, columnasPropias)) continue;
      const valor = this.getCellStringValue(row.getCell(col));
      if (valor === '') continue;
      const clave =
        caracteristicaDeCabecera(caracteristicas, nombre)?.name ?? nombre;
      specs[clave] = valor;
    }
    return specs;
  }

  /**
   * Los códigos del inventario salen de una fórmula que concatena área e ítem;
   * cuando falta alguno la celda queda con un marcador o con un error de Excel.
   */
  private esCodigoInvalido(codigo: string): boolean {
    if (!codigo) return true;
    return (
      codigo.startsWith('SinItem') ||
      codigo.startsWith('SinArea') ||
      codigo.startsWith('-SinArea') ||
      codigo.includes('#VALUE!') ||
      codigo.includes('#NAME?')
    );
  }

  // ── Celdas ──────────────────────────────────────────────────────────────

  private getCellStringValue(cell: ExcelJS.Cell): string {
    if (!cell || cell.value === undefined || cell.value === null) {
      return '';
    }

    let val: unknown = cell.value;

    // 1. Fórmula
    if (typeof val === 'object' && val !== null && 'result' in val) {
      const res = (val as { result: unknown }).result;
      if (res === undefined || res === null) return '';
      val = res;
    }

    // 2. Hipervínculo
    if (val && typeof val === 'object' && 'text' in val) {
      const txt = (val as { text: unknown }).text;
      if (txt === undefined || txt === null) return '';
      val = txt;
    }

    // 3. Texto enriquecido
    if (val && typeof val === 'object' && 'richText' in val) {
      const richText = (val as { richText: unknown }).richText;
      if (Array.isArray(richText)) {
        return this.unirFragmentos(richText);
      }
    }

    if (Array.isArray(val)) {
      return this.unirFragmentos(val);
    }

    if (typeof val === 'object') return '';

    return String(val as string | number | boolean).trim();
  }

  /** Concatena los trozos de una celda partida en fragmentos de texto. */
  private unirFragmentos(fragmentos: unknown[]): string {
    return fragmentos
      .map((f) => {
        if (f === null || f === undefined) return '';
        if (typeof f === 'object') {
          const texto = (f as { text?: unknown }).text;
          return typeof texto === 'string' ? texto : '';
        }
        return String(f as string | number | boolean);
      })
      .join('')
      .trim();
  }

  /** Primer valor no vacío entre varios nombres posibles de columna. */
  private valor(
    row: ExcelJS.Row,
    cabeceras: Cabeceras,
    claves: string[],
  ): string | undefined {
    for (const clave of claves) {
      const col = cabeceras.mapa[clave];
      if (col === undefined) continue;
      const val = this.getCellStringValue(row.getCell(col));
      if (val !== '') return val;
    }
    return undefined;
  }
}
