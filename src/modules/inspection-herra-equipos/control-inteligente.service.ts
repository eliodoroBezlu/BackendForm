import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  EquipoControlado,
  InspectionHerraEquipos,
  InspectionHerraEquiposDocument,
} from './schemas/inspection-herra-equipos.schema';
import { InspectionStatus } from './types/IProps';
import { Equipo } from '../equipos/schemas/equipo.schema';
import { claseDeEstado } from '../equipos/domain/estado-equipo';
import { CambioEstadoService } from '../equipos/cambio-estado.service';
import { TemplateHerraEquiposService } from '../template-herra-equipos/template-herra-equipos.service';
import { TemplateHerraEquipos } from '../template-herra-equipos/schemas/template-herra-equipo.schema';
import {
  equipoPorCodigo,
  esPorElemento,
  estadoDelControl,
  fallasCriticas,
  fallasDelEquipo,
  type EstadoDelControl,
  type FallaCritica,
} from './domain/control-inteligente';
import { codigosDeInspeccion } from './domain/codigos-de-inspeccion';

interface EquipoLeido {
  _id: Types.ObjectId;
  codigo: string;
  codigo_antiguo?: string;
  descripcion?: string;
  tipo_equipo: string;
  estado?: string;
  inoperativo_por_inspeccion?: Types.ObjectId | null;
}

const CAMPOS_EQUIPO =
  'codigo codigo_antiguo descripcion tipo_equipo estado inoperativo_por_inspeccion';

const RESULTADO: Record<EstadoDelControl, EquipoControlado['resultado']> = {
  Inoperativo: 'inoperativo',
  Mantenimiento: 'mantenimiento',
};

const TERMINADAS: ReadonlySet<InspectionStatus> = new Set([
  InspectionStatus.COMPLETED,
  InspectionStatus.PENDING_APPROVAL,
]);

/**
 * Evalúa una inspección terminada y deja fuera de uso al equipo que no cumplió:
 * Inoperativo, o en Mantenimiento si así lo concluye el formato. Las reglas están en `domain/control-inteligente.ts`.
 *
 * Nunca hace fallar el guardado: la inspección ya está en la base, y perder el
 * trabajo del inspector sería peor que dejar un estado sin cambiar.
 */
@Injectable()
export class ControlInteligenteService {
  private readonly logger = new Logger(ControlInteligenteService.name);

  constructor(
    @InjectModel(InspectionHerraEquipos.name)
    private readonly inspecciones: Model<InspectionHerraEquiposDocument>,
    @InjectModel(Equipo.name)
    private readonly equipos: Model<Equipo>,
    private readonly plantillas: TemplateHerraEquiposService,
    private readonly cambiosDeEstado: CambioEstadoService,
  ) {}

  /** Devuelve la inspección con su resultado, o la misma si no corresponde. */
  async evaluar(
    inspeccion: InspectionHerraEquiposDocument,
  ): Promise<InspectionHerraEquiposDocument> {
    const inspeccionId = inspeccion._id;
    if (!inspeccionId || !TERMINADAS.has(inspeccion.status)) return inspeccion;
    try {
      // La revisión con la que se llenó, no la vigente del mismo código.
      const plantilla = await this.plantillas.findOne(
        String(inspeccion.templateId),
      );
      // Sin tipos de equipo no hay inventario que cambiar.
      if (!plantilla.tiposEquipo?.length) return inspeccion;

      const fallas = fallasCriticas(plantilla.sections, inspeccion.responses);
      const porElemento = esPorElemento(plantilla.sections);
      const revisados = await this.equiposRevisados(inspeccion, plantilla);
      const previos = inspeccion.controlInteligente?.equipos ?? [];

      const resultados: EquipoControlado[] = [];
      for (const equipo of revisados) {
        const suyas = fallasDelEquipo(fallas, equipo.tipo_equipo, porElemento);
        const estado = estadoDelControl(
          suyas.length > 0,
          inspeccion.outOfService?.status,
        );
        const previo = previos.find(
          (p) => String(p.equipo_id) === String(equipo._id),
        );
        const estadoAnterior = await this.ajustarEstado(
          equipo,
          inspeccionId,
          estado,
          previo?.estadoAnterior,
        );
        await this.anotarCambio(equipo, inspeccion, estado, previo, suyas);
        resultados.push({
          equipo_id: equipo._id,
          codigo: equipo.codigo,
          descripcion: equipo.descripcion,
          tipo: equipo.tipo_equipo,
          resultado: estado ? RESULTADO[estado] : 'cumple',
          estadoAnterior,
        });
      }

      return (
        (await this.inspecciones
          .findByIdAndUpdate(
            inspeccionId,
            {
              $set: {
                controlInteligente: {
                  // La primera vez: corregir una respuesta no es otro aviso.
                  evaluadoEn:
                    inspeccion.controlInteligente?.evaluadoEn ?? new Date(),
                  fallas,
                  equipos: resultados,
                },
              },
            },
            { new: true },
          )
          .exec()) ?? inspeccion
      );
    } catch (error) {
      const motivo = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `⚠️ Inspección ${String(inspeccionId)} guardada, pero el control inteligente falló: ${motivo}`,
      );
      return inspeccion;
    }
  }

  /** Deja el porqué en el historial del equipo, si esta inspección lo cambió. */
  private async anotarCambio(
    equipo: EquipoLeido,
    inspeccion: InspectionHerraEquiposDocument,
    estado: EstadoDelControl | null,
    previo: EquipoControlado | undefined,
    fallas: readonly FallaCritica[],
  ): Promise<void> {
    const antes = equipo.estado || 'Operativo';
    const loCambioEsta =
      String(equipo.inoperativo_por_inspeccion ?? '') ===
      String(inspeccion._id);
    const clase = claseDeEstado(antes);
    if (!loCambioEsta && clase !== 'operativo' && clase !== 'parada-de-planta')
      return;
    const despues =
      estado ?? (loCambioEsta ? previo?.estadoAnterior || 'Operativo' : antes);
    await this.cambiosDeEstado.anotar({
      equipo_id: equipo._id,
      codigo: equipo.codigo,
      antes,
      despues,
      motivo: estado
        ? `Inspección ${inspeccion.templateCode}`
        : `Se corrigió la inspección ${inspeccion.templateCode}`,
      detalle: fallas
        .map((f) => [f.pregunta, f.observacion].filter(Boolean).join(': '))
        .join('; ')
        .slice(0, 1000),
      origen: 'inspeccion',
      usuario:
        String(inspeccion.inspectorSignature?.inspectorName ?? '').trim() ||
        inspeccion.submittedBy ||
        'desconocido',
      inspeccion_id: inspeccion._id as Types.ObjectId,
    });
  }

  /** Los equipos elegidos o, si no se eligió ninguno, los de sus códigos. */
  private async equiposRevisados(
    inspeccion: InspectionHerraEquiposDocument,
    plantilla: TemplateHerraEquipos,
  ): Promise<EquipoLeido[]> {
    const ids = [
      ...(inspeccion.equipos_ids ?? []),
      ...(inspeccion.equipo_id ? [inspeccion.equipo_id] : []),
    ];
    if (ids.length > 0)
      return this.equipos
        .find({ _id: { $in: ids } })
        .select(CAMPOS_EQUIPO)
        .lean<EquipoLeido[]>()
        .exec();

    const campoCodigo = plantilla.verificationFields?.find(
      (f) => f.datoEquipo === 'codigo',
    )?.label;
    const codigos = codigosDeInspeccion(
      {
        templateCode: inspeccion.templateCode,
        codigoEquipo: inspeccion.codigoEquipo,
        verification: inspeccion.verification,
        outOfService: inspeccion.outOfService as unknown as Record<
          string,
          unknown
        >,
      },
      campoCodigo,
    );
    if (codigos.length === 0) return [];
    const inventario = (
      await this.equipos
        .find({ tipo_equipo: { $in: plantilla.tiposEquipo } })
        .select(CAMPOS_EQUIPO)
        .lean<EquipoLeido[]>()
        .exec()
    ).map((e) => ({ ...e, codigoAntiguo: e.codigo_antiguo }));
    const encontrados = new Map<string, EquipoLeido>();
    for (const c of codigos) {
      const equipo = equipoPorCodigo(inventario, c);
      if (equipo) encontrados.set(String(equipo._id), equipo);
    }
    return [...encontrados.values()];
  }

  /**
   * Cambia el estado si hace falta y devuelve el que tenía antes (solo si esta
   * inspección lo cambió). Un equipo que ya estaba fuera de uso no se toca, y
   * solo se devuelve a su estado lo que dejó inoperativo esta inspección.
   */
  private async ajustarEstado(
    equipo: EquipoLeido,
    inspeccionId: Types.ObjectId,
    estado: EstadoDelControl | null,
    estadoAnterior?: string,
  ): Promise<string | undefined> {
    const loCambioEsta =
      String(equipo.inoperativo_por_inspeccion ?? '') === String(inspeccionId);
    if (estado) {
      if (loCambioEsta && equipo.estado === estado) return estadoAnterior;
      const clase = claseDeEstado(equipo.estado);
      if (
        !loCambioEsta &&
        clase !== 'operativo' &&
        clase !== 'parada-de-planta'
      )
        return undefined;
      await this.equipos
        .updateOne(
          { _id: equipo._id },
          {
            $set: {
              estado,
              inoperativo_por_inspeccion: inspeccionId,
            },
          },
        )
        .exec();
      this.logger.warn(
        `Equipo ${equipo.codigo} pasó a ${estado} por la inspección ${String(inspeccionId)}`,
      );
      return loCambioEsta
        ? estadoAnterior
        : equipo.estado?.trim() || 'Operativo';
    }
    if (loCambioEsta)
      await this.equipos
        .updateOne(
          { _id: equipo._id },
          {
            $set: {
              estado: estadoAnterior || 'Operativo',
              inoperativo_por_inspeccion: null,
            },
          },
        )
        .exec();
    return undefined;
  }
}
