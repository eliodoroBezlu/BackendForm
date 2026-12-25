import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  ControlInteligente,
  InspectionHerraEquipos,
  InspectionHerraEquiposDocument,
} from './schemas/inspection-herra-equipos.schema';
import { InspectionStatus } from './types/IProps';
import { Equipo } from '../equipos/schemas/equipo.schema';
import { claseDeEstado } from '../equipos/domain/estado-equipo';
import { TemplateHerraEquiposService } from '../template-herra-equipos/template-herra-equipos.service';
import { TemplateHerraEquipos } from '../template-herra-equipos/schemas/template-herra-equipo.schema';
import { ParadasPlantaService } from '../paradas-planta/paradas-planta.service';
import { mesEnBolivia } from '../paradas-planta/domain/mes-de-parada';
import {
  claveDeCodigo,
  codigosDeInspeccion,
} from './domain/codigos-de-inspeccion';
import { reconocedorDeEquipos } from './domain/cobertura-del-mes';
import {
  areaDeVerificacion,
  normalizarArea,
} from './domain/area-de-verificacion';
import {
  esPorElemento,
  estadoDelControl,
  fallasCriticas,
  fallasDelEquipo,
} from './domain/control-inteligente';
import {
  claveMes,
  detalleDelArea,
  graficosHerramientas,
  historialDe,
  type HerramientaDeGrafico,
  type InspeccionDeGrafico,
} from './domain/graficos-herramientas';
import type { ConsultaGraficosDto } from './dto/consulta-graficos.dto';

const HORAS_BOLIVIA = 4;
const SIN_AREA = 'Sin área';

interface EquipoPoblado {
  _id: Types.ObjectId;
  codigo: string;
  codigo_antiguo?: string;
  num_serie?: string;
  descripcion?: string;
  marca?: string;
  modelo?: string;
  tipo_equipo: string;
  estado?: string;
  frecuencia_inspeccion?: string;
  especificaciones?: Record<string, unknown>;
  area_id?: {
    nombre?: string;
    superintendencia?: { nombre?: string } | null;
  } | null;
  superintendencia_id?: { nombre?: string } | null;
}

interface InspeccionLeida {
  _id: Types.ObjectId;
  templateId: Types.ObjectId;
  templateCode: string;
  codigoEquipo?: string;
  equipo_id?: Types.ObjectId;
  equipos_ids?: Types.ObjectId[];
  verification?: Record<string, unknown>;
  outOfService?: Record<string, unknown>;
  responses?: unknown;
  submittedAt: Date;
  submittedBy?: string;
  area?: string;
  inspectorSignature?: { inspectorName?: string };
  controlInteligente?: ControlInteligente;
}

type InspeccionConArea = InspeccionDeGrafico & {
  area: string;
  tipos: string[];
};

/**
 * Junta los datos de los gráficos de herramientas; las cuentas están en
 * `domain/graficos-herramientas.ts`.
 */
@Injectable()
export class GraficosHerramientasService {
  constructor(
    @InjectModel(InspectionHerraEquipos.name)
    private readonly inspecciones: Model<InspectionHerraEquiposDocument>,
    @InjectModel(Equipo.name)
    private readonly equipos: Model<Equipo>,
    private readonly plantillas: TemplateHerraEquiposService,
    private readonly paradasPlanta: ParadasPlantaService,
  ) {}

  async graficos(consulta: ConsultaGraficosDto) {
    const datos = await this.reunir(consulta);
    return {
      ...graficosHerramientas({ ...datos, hoy: new Date() }),
      opciones: datos.opciones,
    };
  }

  async detalle(consulta: ConsultaGraficosDto, area: string) {
    return detalleDelArea(await this.reunir(consulta), area);
  }

  /** Lo que necesita el Excel: las inspecciones del año hasta el mes elegido. */
  async inspeccionesDelAño(consulta: ConsultaGraficosDto) {
    const datos = await this.reunir(consulta);
    return {
      herramientas: new Map(datos.herramientas.map((h) => [h.id, h])),
      inspecciones: datos.inspecciones
        .filter((i) => i.mes.startsWith(`${consulta.anio}-`))
        .sort((a, b) => b.fecha.getTime() - a.fecha.getTime()),
    };
  }

  async historial(equipoId: string) {
    const equipo = Types.ObjectId.isValid(equipoId)
      ? await this.equipos
          .findById(equipoId)
          .populate({
            path: 'area_id',
            select: 'nombre superintendencia',
          })
          .lean<EquipoPoblado>()
          .exec()
      : null;
    if (!equipo) throw new NotFoundException('Herramienta no encontrada');
    const plantillas = (await this.plantillas.findAll()).filter((p) =>
      p.tiposEquipo?.includes(equipo.tipo_equipo),
    );
    const [inventario, leidas] = await Promise.all([
      this.leerEquipos({ tipo_equipo: { $in: tiposDe(plantillas) } }),
      this.leerInspecciones({
        templateCode: { $in: plantillas.map((p) => p.code) },
      }),
    ]);
    const frecuencia = plantillas.find((p) => p.frecuencia?.activa)?.frecuencia
      ?.unidad;
    return {
      herramienta: {
        id: String(equipo._id),
        codigo: equipo.codigo,
        descripcion: equipo.descripcion,
        marca: equipo.marca,
        modelo: equipo.modelo,
        serie: equipo.num_serie,
        area: equipo.area_id?.nombre ?? SIN_AREA,
        estado: claseDeEstado(equipo.estado),
        frecuencia:
          equipo.frecuencia_inspeccion === 'parada-de-planta' ||
          claseDeEstado(equipo.estado) === 'parada-de-planta'
            ? 'solo en parada de planta'
            : (frecuencia ?? null),
      },
      ...historialDe(
        String(equipo._id),
        equipo.estado,
        await this.reconocer(leidas, inventario, plantillas),
      ),
    };
  }

  /** Las herramientas y las inspecciones que dejan pasar los filtros. */
  private async reunir(consulta: ConsultaGraficosDto) {
    const vigentes = (await this.plantillas.findAll()).filter(
      (p) => p.tiposEquipo?.length,
    );
    const [inventario, leidas, paradas] = await Promise.all([
      this.leerEquipos({ tipo_equipo: { $in: tiposDe(vigentes) } }),
      this.leerInspecciones({
        templateCode: { $in: vigentes.map((p) => p.code) },
        submittedAt: {
          $lt: new Date(
            Date.UTC(consulta.anio, consulta.mes, 1, HORAS_BOLIVIA),
          ),
        },
      }),
      this.paradasPlanta.listar(),
    ]);
    const todas = inventario.map(aHerramienta);
    const reconocidas = await this.reconocer(leidas, inventario, vigentes);

    const codigo = claveDeCodigo(consulta.codigo);
    const superintendencia = normalizarArea(consulta.superintendencia);
    const area = normalizarArea(consulta.area);
    const areasDeLaSuper = new Set(
      todas
        .filter((h) => normalizarArea(h.superintendencia) === superintendencia)
        .map((h) => normalizarArea(h.area)),
    );
    const herramientas = todas.filter(
      (h) =>
        (!superintendencia ||
          normalizarArea(h.superintendencia) === superintendencia) &&
        (!area || normalizarArea(h.area) === area) &&
        (!consulta.tipo || h.tipo === consulta.tipo) &&
        (!codigo || claveDeCodigo(h.codigo).includes(codigo)),
    );
    const ids = new Set(herramientas.map((h) => h.id));
    const inspecciones = reconocidas.filter((i) => {
      if (i.equipos.length > 0) return i.equipos.some((id) => ids.has(id));
      // Sin equipo reconocido: vale el área que anotó el inspector.
      const suya = normalizarArea(i.area);
      return (
        !codigo &&
        (!consulta.tipo || i.tipos.includes(consulta.tipo)) &&
        (!area || suya === area) &&
        (!superintendencia || areasDeLaSuper.has(suya))
      );
    });
    return {
      herramientas,
      inspecciones,
      tiposMensuales: new Set(
        vigentes
          .filter(
            (p) => p.frecuencia?.activa && p.frecuencia.unidad === 'mensual',
          )
          .flatMap((p) => p.tiposEquipo ?? []),
      ),
      paradas: new Set(paradas.map((p) => claveMes(p.anio, p.mes))),
      mes: claveMes(consulta.anio, consulta.mes),
      opciones: {
        tipos: unicos(todas.map((h) => h.tipo)),
        areas: unicos(todas.map((h) => h.area)),
        superintendencias: unicos(todas.map((h) => h.superintendencia)),
      },
    };
  }

  private leerEquipos(filtro: object): Promise<EquipoPoblado[]> {
    return this.equipos
      .find(filtro)
      .select(
        'codigo codigo_antiguo num_serie descripcion tipo_equipo estado frecuencia_inspeccion area_id superintendencia_id especificaciones.vencimiento_del_certificado',
      )
      .populate({
        path: 'area_id',
        select: 'nombre superintendencia',
        populate: { path: 'superintendencia', select: 'nombre' },
      })
      .populate('superintendencia_id', 'nombre')
      .lean<EquipoPoblado[]>()
      .exec();
  }

  private leerInspecciones(filtro: object): Promise<InspeccionLeida[]> {
    return this.inspecciones
      .find({
        ...filtro,
        status: {
          $in: [
            InspectionStatus.COMPLETED,
            InspectionStatus.PENDING_APPROVAL,
            InspectionStatus.APPROVED,
          ],
        },
      })
      .select(
        'templateId templateCode codigoEquipo equipo_id equipos_ids verification outOfService responses submittedAt submittedBy area inspectorSignature.inspectorName controlInteligente',
      )
      .lean<InspeccionLeida[]>()
      .exec();
  }

  /** A qué herramientas corresponde cada inspección y cuáles no cumplieron. */
  private async reconocer(
    leidas: InspeccionLeida[],
    inventario: EquipoPoblado[],
    vigentes: TemplateHerraEquipos[],
  ): Promise<InspeccionConArea[]> {
    const revisiones = await this.revisiones(leidas);
    const tipoDe = new Map(
      inventario.map((e) => [String(e._id), e.tipo_equipo]),
    );
    const porCodigo = new Map(
      vigentes.map((p) => {
        const tipos = p.tiposEquipo ?? [];
        return [
          p.code,
          {
            tipos,
            campoCodigo: p.verificationFields?.find(
              (f) => f.datoEquipo === 'codigo',
            )?.label,
            reconocer: reconocedorDeEquipos(
              inventario
                .filter((e) => tipos.includes(e.tipo_equipo))
                .map((e) => ({
                  id: String(e._id),
                  codigo: e.codigo,
                  codigoAntiguo: e.codigo_antiguo,
                  numSerie: e.num_serie,
                })),
            ),
          },
        ];
      }),
    );

    return leidas.flatMap((i) => {
      const plantilla = porCodigo.get(i.templateCode);
      if (!plantilla) return [];
      const elegidos = (i.equipos_ids ?? [])
        .map(String)
        .filter((id) => tipoDe.has(id));
      const equipos = elegidos.length
        ? elegidos
        : plantilla
            .reconocer({
              equipoId: i.equipo_id ? String(i.equipo_id) : undefined,
              codigos: codigosDeInspeccion(i, plantilla.campoCodigo),
            })
            .map((e) => e.id);

      const secciones = revisiones.get(String(i.templateId))?.sections ?? [];
      const criticas =
        i.controlInteligente?.fallas ?? fallasCriticas(secciones, i.responses);
      const porElemento = esPorElemento(secciones);
      const fallasDe = new Map(
        equipos.map((id) => [
          id,
          fallasDelEquipo(criticas, tipoDe.get(id) ?? '', porElemento),
        ]),
      );
      const conclusion = i.outOfService?.status;
      const fecha = new Date(i.submittedAt);
      const { anio, mes } = mesEnBolivia(fecha);
      return [
        {
          id: String(i._id),
          equipos,
          inoperativos: equipos.filter((id) =>
            estadoDelControl(!!fallasDe.get(id)?.length, conclusion),
          ),
          enMantenimiento:
            estadoDelControl(false, conclusion) === 'Mantenimiento',
          fecha,
          mes: claveMes(anio, mes),
          inspector:
            i.inspectorSignature?.inspectorName?.trim() ||
            i.submittedBy?.trim() ||
            '',
          fallas: criticas.map((f) => ({
            pregunta: f.pregunta,
            respuesta: f.respuesta,
            observacion: f.observacion,
            equipos: equipos.filter((id) => fallasDe.get(id)?.includes(f)),
          })),
          area:
            i.area?.trim() || areaDeVerificacion(i.verification ?? {}) || '',
          tipos: plantilla.tipos,
        },
      ];
    });
  }

  /** Las revisiones con las que se llenaron, para leer sus preguntas. */
  private async revisiones(leidas: InspeccionLeida[]) {
    const ids = [...new Set(leidas.map((i) => String(i.templateId)))];
    const encontradas = await Promise.all(
      ids.map((id) => this.plantillas.findOne(id).catch(() => null)),
    );
    return new Map(
      encontradas.flatMap((p, k) => (p ? [[ids[k], p] as const] : [])),
    );
  }
}

const unicos = (valores: string[]): string[] =>
  [...new Set(valores)].sort((a, b) => a.localeCompare(b));

const tiposDe = (plantillas: TemplateHerraEquipos[]): string[] =>
  unicos(plantillas.flatMap((p) => p.tiposEquipo ?? []));

function aHerramienta(e: EquipoPoblado): HerramientaDeGrafico {
  const vencimiento = e.especificaciones?.vencimiento_del_certificado;
  return {
    id: String(e._id),
    codigo: e.codigo,
    descripcion: e.descripcion,
    tipo: e.tipo_equipo,
    area: e.area_id?.nombre?.trim() || SIN_AREA,
    superintendencia:
      e.area_id?.superintendencia?.nombre?.trim() ||
      e.superintendencia_id?.nombre?.trim() ||
      'Sin superintendencia',
    estado: e.estado,
    frecuencia: e.frecuencia_inspeccion,
    vencimiento: typeof vencimiento === 'string' ? vencimiento : undefined,
  };
}
