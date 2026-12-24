import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  InspectionHerraEquipos,
  InspectionHerraEquiposDocument,
} from './schemas/inspection-herra-equipos.schema';
import { InspectionStatus } from './types/IProps';
import { Equipo } from '../equipos/schemas/equipo.schema';
import { TemplateHerraEquiposService } from '../template-herra-equipos/template-herra-equipos.service';
import { ParadasPlantaService } from '../paradas-planta/paradas-planta.service';
import {
  coberturaDelMes,
  type CoberturaDelMes,
  type EquipoDeCobertura,
  type InspeccionDeCobertura,
} from './domain/cobertura-del-mes';
import { codigosDeInspeccion } from './domain/codigos-de-inspeccion';
import {
  areaDeVerificacion,
  normalizarArea,
} from './domain/area-de-verificacion';

/** Las que cuentan como hechas: un borrador o una rechazada no. */
const ESTADOS_QUE_CUENTAN = [
  InspectionStatus.COMPLETED,
  InspectionStatus.PENDING_APPROVAL,
  InspectionStatus.APPROVED,
];

/** Bolivia es UTC−4 todo el año (sin horario de verano). */
const HORAS_BOLIVIA = 4;
const inicioDeMes = (anio: number, mes: number) =>
  new Date(Date.UTC(anio, mes - 1, 1, HORAS_BOLIVIA));

export type RespuestaCobertura =
  | { aplica: false; motivo: string }
  | ({
      aplica: true;
      templateCode: string;
      area: string;
      anio: number;
      mes: number;
    } & CoberturaDelMes);

interface EquipoPoblado {
  _id: Types.ObjectId;
  codigo: string;
  codigo_antiguo?: string;
  num_serie?: string;
  descripcion?: string;
  estado?: string;
  frecuencia_inspeccion?: string;
  area_id?: { nombre?: string } | null;
  ubicacion_id?: { nombre?: string } | null;
}

interface InspeccionLeida {
  _id: Types.ObjectId;
  templateCode: string;
  codigoEquipo?: string;
  equipo_id?: Types.ObjectId;
  verification?: Record<string, unknown>;
  outOfService?: Record<string, unknown>;
  submittedAt: Date;
  area?: string;
  inspectorSignature?: { inspectorName?: string };
}

/**
 * Cobertura mensual de una plantilla en un área: la tarjeta de pendientes de
 * la Carpeta virtual. Las reglas están en `domain/cobertura-del-mes.ts`; aquí
 * solo se juntan los datos.
 */
@Injectable()
export class CoberturaInspeccionService {
  constructor(
    @InjectModel(InspectionHerraEquipos.name)
    private readonly inspectionModel: Model<InspectionHerraEquiposDocument>,
    @InjectModel(Equipo.name)
    private readonly equipoModel: Model<Equipo>,
    private readonly templates: TemplateHerraEquiposService,
    private readonly paradasPlanta: ParadasPlantaService,
  ) {}

  async cobertura(consulta: {
    templateCode: string;
    area: string;
    anio: number;
    mes: number;
  }): Promise<RespuestaCobertura> {
    const { templateCode, area, anio, mes } = consulta;
    const plantilla = await this.templates.findByCode(templateCode);
    const tipos = plantilla.tiposEquipo ?? [];
    if (tipos.length === 0)
      return {
        aplica: false,
        motivo: 'La plantilla no está conectada a ningún tipo de equipo',
      };
    if (plantilla.controlDeUsos?.activo)
      return {
        aplica: false,
        motivo:
          'Es una inspección pre-uso: se hace antes de usar el equipo, no tiene pendientes',
      };
    const frecuencia = plantilla.frecuencia;
    if (!frecuencia?.activa || frecuencia.unidad !== 'mensual')
      return {
        aplica: false,
        motivo: 'La plantilla no tiene frecuencia mensual configurada',
      };

    const [esMesDeParada, equipos, inspecciones] = await Promise.all([
      this.paradasPlanta.esMesDeParada({ anio, mes }),
      this.equipoModel
        .find({ tipo_equipo: { $in: tipos } })
        .select(
          'codigo codigo_antiguo num_serie descripcion estado frecuencia_inspeccion area_id ubicacion_id',
        )
        .populate('area_id', 'nombre')
        .populate('ubicacion_id', 'nombre')
        .lean<EquipoPoblado[]>()
        .exec(),
      this.inspectionModel
        .find({
          templateCode,
          status: { $in: ESTADOS_QUE_CUENTAN },
          submittedAt: { $lt: inicioDeMes(anio, mes + 1) },
        })
        .select(
          'templateCode codigoEquipo equipo_id verification outOfService submittedAt area inspectorSignature.inspectorName',
        )
        .lean<InspeccionLeida[]>()
        .exec(),
    ]);

    const buscada = normalizarArea(area);
    const inventario: (EquipoDeCobertura & { area: string })[] = equipos.map(
      (e) => ({
        id: String(e._id),
        codigo: e.codigo,
        codigoAntiguo: e.codigo_antiguo,
        numSerie: e.num_serie,
        descripcion: e.descripcion,
        ubicacion: e.ubicacion_id?.nombre,
        estado: e.estado,
        frecuencia: e.frecuencia_inspeccion,
        area: normalizarArea(e.area_id?.nombre),
      }),
    );

    const campoCodigo = plantilla.verificationFields?.find(
      (f) => f.datoEquipo === 'codigo',
    )?.label;
    const inicio = inicioDeMes(anio, mes);
    const delMes: InspeccionDeCobertura[] = [];
    const anteriores: InspeccionDeCobertura[] = [];
    const idsDelArea = new Set<string>();
    for (const i of inspecciones) {
      const inspeccion: InspeccionDeCobertura = {
        id: String(i._id),
        equipoId: i.equipo_id ? String(i.equipo_id) : undefined,
        codigos: codigosDeInspeccion(i, campoCodigo),
        fecha: new Date(i.submittedAt),
        inspector: i.inspectorSignature?.inspectorName?.trim() || undefined,
      };
      if (inspeccion.fecha < inicio) {
        anteriores.push(inspeccion);
        continue;
      }
      delMes.push(inspeccion);
      const suArea = i.area?.trim() || areaDeVerificacion(i.verification);
      if (normalizarArea(suArea) === buscada) idsDelArea.add(inspeccion.id);
    }

    return {
      aplica: true,
      templateCode,
      area,
      anio,
      mes,
      ...coberturaDelMes({
        equiposDelArea: inventario.filter((e) => e.area === buscada),
        inventario,
        delMes,
        idsDelArea,
        anteriores,
        esMesDeParada,
      }),
    };
  }
}
