import {
  Injectable,
  Logger,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  EquipmentInspectionTracking,
  EquipmentInspectionTrackingDocument,
} from './schemas/equipment-tracking.schema';
import { TemplateConfigService } from './template-config.service';
import {
  RegisterInspectionParams,
  RegisterInspectionResult,
} from './types/inspection-frequency.type';
import { TemplateHerraEquiposService } from '../template-herra-equipos/template-herra-equipos.service';
import { EquiposService } from '../equipos/equipos.service';
import { normalizarCodigoEquipo } from '../template-herra-equipos/domain/control-de-usos';
import {
  DecisionDeUsos,
  decidirPlantilla,
  sumarUso,
} from './domain/decision-de-usos';

export interface DisponibilidadEquipo {
  codigo: string;
  ultimaInspeccion: Date | null;
  proximaInspeccion: Date | null;
  disponible: boolean;
}

@Injectable()
export class EquipmentTrackingService {
  private readonly logger = new Logger(EquipmentTrackingService.name);

  constructor(
    @InjectModel(EquipmentInspectionTracking.name)
    private trackingModel: Model<EquipmentInspectionTrackingDocument>,
    private templateConfigService: TemplateConfigService,
    private templateHerraEquiposService: TemplateHerraEquiposService,
    private equiposService: EquiposService,
  ) {}

  // ============================================
  // CONTROL DE USOS (configurado en la plantilla)
  // ============================================

  /**
   * Qué plantilla le toca a un equipo según el control de usos de las
   * plantillas (ver `template-herra-equipos/domain/control-de-usos.ts`): el
   * pre-uso cuenta, y al completar los usos el equipo exige la frecuente.
   * Una plantilla que no participa de ningún control devuelve `aplica: false`.
   */
  async verificarControlDeUsos(params: {
    codigo: string;
    templateCode: string;
  }): Promise<DecisionDeUsos> {
    const codigo = normalizarCodigoEquipo(params.codigo ?? '');
    const pedida = params.templateCode;
    const [propia, previa] = await Promise.all([
      this.templateHerraEquiposService.reglaPropia(pedida),
      this.templateHerraEquiposService.reglaQueExige(pedida),
    ]);
    if (!codigo || (!propia && !previa)) {
      return decidirPlantilla({
        codigo,
        pedida,
        usosPropios: 0,
        usosPrevia: 0,
      });
    }
    const [usosPropios, usosPrevia] = await Promise.all([
      propia ? this.usosDe(codigo, pedida) : 0,
      previa ? this.usosDe(codigo, previa.plantilla) : 0,
    ]);
    return decidirPlantilla({
      codigo,
      pedida,
      propia: propia ?? undefined,
      usosPropios,
      previa: previa ?? undefined,
      usosPrevia,
    });
  }

  /**
   * Anota una inspección terminada (enviada sin aprobación, o aprobada): si
   * su plantilla cuenta usos, suma uno; si es la siguiente de otra, pone en
   * cero la cuenta de esa otra para el equipo.
   */
  async registrarControlDeUsos(params: {
    codigo?: string;
    templateCode: string;
    inspectionId: string;
    inspector?: string;
  }): Promise<void> {
    const codigo = normalizarCodigoEquipo(params.codigo ?? '');
    if (!codigo) return;
    const [propia, previa] = await Promise.all([
      this.templateHerraEquiposService.reglaPropia(params.templateCode),
      this.templateHerraEquiposService.reglaQueExige(params.templateCode),
    ]);

    if (propia) {
      const seguimiento =
        (await this.trackingModel
          .findOne({ equipmentId: codigo, templateCode: params.templateCode })
          .exec()) ??
        new this.trackingModel({
          equipmentId: codigo,
          equipmentName: codigo,
          equipmentType: 'control-de-usos',
          templateCode: params.templateCode,
          status: 'ok',
        });
      const { usos, exigeSiguiente } = sumarUso(
        seguimiento.preUsoCount ?? 0,
        propia,
      );
      seguimiento.preUsoCount = usos;
      seguimiento.preUsoInspections = [
        ...(seguimiento.preUsoInspections ?? []),
        {
          inspectionId: params.inspectionId,
          date: new Date(),
          inspector: params.inspector || 'Sin nombre',
        },
      ];
      seguimiento.needsFrecuenteInspection = exigeSiguiente;
      seguimiento.status = exigeSiguiente ? 'requires-frecuente' : 'ok';
      seguimiento.lastInspectionDate = new Date();
      await seguimiento.save();
      this.logger.log(`${codigo}: ${usos}/${propia.usos} usos`);
    }

    if (previa) {
      await this.reiniciarUsos(codigo, previa.plantilla);
    }
  }

  private async usosDe(codigo: string, templateCode: string): Promise<number> {
    const seguimiento = await this.trackingModel
      .findOne({ equipmentId: codigo, templateCode })
      .select('preUsoCount')
      .lean<{ preUsoCount?: number }>()
      .exec();
    return seguimiento?.preUsoCount ?? 0;
  }

  private async reiniciarUsos(codigo: string, templateCode: string) {
    const seguimiento = await this.trackingModel
      .findOne({ equipmentId: codigo, templateCode })
      .exec();
    if (!seguimiento) return null;
    seguimiento.preUsoCount = 0;
    seguimiento.preUsoInspections = [];
    seguimiento.needsFrecuenteInspection = false;
    seguimiento.status = 'ok';
    await seguimiento.save();
    this.logger.log(`🔄 Cuenta de usos de ${codigo} (${templateCode}) en cero`);
    return seguimiento;
  }

  // ============================================
  // ✅ REGISTRAR INSPECCIÓN CON TRACKING AUTOMÁTICO
  // ============================================

  async registerInspectionWithAutoTracking(
    params: RegisterInspectionParams,
  ): Promise<RegisterInspectionResult> {
    const { inspectionId, templateCode, verificationData } = params;

    const config = this.templateConfigService.getConfig(templateCode);

    // Extraer equipmentId del formulario
    const equipmentId = this.extractEquipmentId(
      verificationData,
      config.equipmentFieldName,
    );

    if (!equipmentId) {
      throw new BadRequestException(
        `Campo ${config.equipmentFieldName} no encontrado en el formulario`,
      );
    }

    this.logger.log(
      `📝 Registrando inspección ${inspectionId} para equipo: ${equipmentId}`,
    );

    // Buscar o crear tracking
    let tracking = await this.trackingModel
      .findOne({ equipmentId, templateCode })
      .exec();

    let isNewEquipment = false;

    if (!tracking) {
      this.logger.warn(`⚠️ Creando tracking automático para ${equipmentId}`);

      tracking = new this.trackingModel({
        equipmentId,
        equipmentName: this.extractEquipmentName(verificationData),
        equipmentType: this.inferEquipmentType(templateCode),
        templateCode,
        equipmentMetadata: this.extractMetadata(verificationData),
        status: 'ok',
      });

      isNewEquipment = true;
    }

    // Procesar según tipo de frecuencia (el control de usos de los tecles va
    // aparte: `registrarControlDeUsos`).
    let message = '';

    switch (config.type) {
      case 'mensual':
      case 'semanal':
      case 'quincenal':
      case 'anual':
      case 'periodica':
        message = await this.handlePeriodic(
          tracking,
          inspectionId,
          config.intervalDays || 30,
          params.proximaInspeccion,
        );
        break;

      case 'pre-uso':
      case 'diaria':
      default:
        message = await this.handleSimple(tracking, inspectionId);
        break;
    }

    await tracking.save();

    this.logger.log(`✅ ${message}`);

    return {
      success: true,
      tracking,
      isNewEquipment,
      needsFrecuenteInspection: false,
      message,
    };
  }

  // ============================================
  // FRECUENCIA CONFIGURABLE DESDE EL TEMPLATE (por días; independiente de
  // TemplateConfigService y del control de usos)
  // ============================================

  /**
   * Registra/actualiza el tracking de (equipo, template) usando la
   * frecuencia configurada en el propio TemplateHerraEquipos, en vez del
   * mapa hardcodeado de TemplateConfigService. Reutiliza la misma colección
   * `equipment_inspection_tracking` — no crea una entidad nueva.
   */
  async registrarProximaInspeccionPorFrecuencia(params: {
    equipmentId: string;
    templateCode: string;
    /** Desde cuándo se puede volver a inspeccionar (`frecuencia.util.ts`). */
    proximaInspeccion: Date | null;
  }): Promise<void> {
    const { equipmentId, templateCode, proximaInspeccion } = params;

    let tracking = await this.trackingModel
      .findOne({ equipmentId, templateCode })
      .exec();

    if (!tracking) {
      tracking = new this.trackingModel({
        equipmentId,
        equipmentName: equipmentId,
        equipmentType: 'generico',
        templateCode,
        status: 'ok',
      });
    }

    tracking.lastInspectionDate = new Date();
    tracking.status = 'ok';

    if (proximaInspeccion) tracking.nextDueDate = proximaInspeccion;

    await tracking.save();

    this.logger.log(
      `✅ Tracking por frecuencia registrado para ${equipmentId} (${templateCode})`,
    );
  }

  /**
   * Lista la disponibilidad de los códigos de equipo del catálogo para un
   * template dado. Si el template no tiene frecuencia configurada/activa,
   * todos los códigos se devuelven disponibles (comportamiento actual, sin
   * restricción — retrocompatible).
   */
  async listarDisponibilidad(
    templateCode: string,
    area?: string,
  ): Promise<DisponibilidadEquipo[]> {
    const template =
      await this.templateHerraEquiposService.findByCode(templateCode);

    const equipos = await this.equiposService.findAll();
    const equiposDelArea = area
      ? equipos.filter((e) => {
          const areaPopulada = e.area_id as unknown as { nombre?: string };
          const areaNombre = areaPopulada?.nombre;
          return (
            typeof areaNombre === 'string' &&
            areaNombre.trim().toLowerCase() === area.trim().toLowerCase()
          );
        })
      : equipos;

    const frecuenciaActiva = template.frecuencia?.activa === true;

    if (!frecuenciaActiva) {
      return equiposDelArea.map((e) => ({
        codigo: e.codigo,
        ultimaInspeccion: null,
        proximaInspeccion: null,
        disponible: true,
      }));
    }

    const ahora = new Date();

    const trackings = await this.trackingModel
      .find({
        templateCode,
        equipmentId: { $in: equiposDelArea.map((e) => e.codigo) },
      })
      .exec();
    const trackingPorCodigo = new Map(trackings.map((t) => [t.equipmentId, t]));

    return equiposDelArea.map((e) => {
      const tracking = trackingPorCodigo.get(e.codigo);
      if (!tracking || !tracking.nextDueDate) {
        return {
          codigo: e.codigo,
          ultimaInspeccion: tracking?.lastInspectionDate ?? null,
          proximaInspeccion: null,
          disponible: true,
        };
      }

      return {
        codigo: e.codigo,
        ultimaInspeccion: tracking.lastInspectionDate ?? null,
        proximaInspeccion: tracking.nextDueDate,
        disponible: ahora >= tracking.nextDueDate,
      };
    });
  }

  // ============================================
  // ✅ RESETEAR CONTADOR (después de frecuente)
  // ============================================

  async resetPreUsoCounter(equipmentId: string, templateCode: string) {
    const codigo = normalizarCodigoEquipo(equipmentId);
    const seguimiento = await this.reiniciarUsos(codigo, templateCode);
    if (!seguimiento) {
      throw new NotFoundException(`Tracking no encontrado para ${codigo}`);
    }
    return {
      success: true,
      message: `Contador reseteado para ${codigo}`,
      tracking: seguimiento,
    };
  }

  // ============================================
  // MÉTODOS INTERNOS
  // ============================================

  private async handlePeriodic(
    tracking: EquipmentInspectionTrackingDocument,
    inspectionId: string,
    intervalDays: number,
    proximaInspeccion?: Date | null,
  ): Promise<string> {
    tracking.lastInspectionDate = new Date();
    tracking.status = 'ok';

    if (proximaInspeccion) {
      tracking.nextDueDate = proximaInspeccion;
      return `${tracking.equipmentId}: Próxima inspección el ${proximaInspeccion.toISOString()}`;
    }

    tracking.nextDueDate = new Date();
    tracking.nextDueDate.setDate(tracking.nextDueDate.getDate() + intervalDays);

    return `${tracking.equipmentId}: Próxima inspección en ${intervalDays} días`;
  }

  private async handleSimple(
    tracking: EquipmentInspectionTrackingDocument,
    _inspectionId: string,
  ): Promise<string> {
    tracking.lastInspectionDate = new Date();
    tracking.status = 'ok';
    return `${tracking.equipmentId}: Inspección registrada`;
  }

  // ============================================
  // HELPERS
  // ============================================

  private extractEquipmentId(
    verificationData: Record<string, any>,
    fieldName: string,
  ): string | null {
    const key = Object.keys(verificationData).find(
      (k) =>
        k.trim().toLowerCase().replace(/\s+/g, '') ===
        fieldName.trim().toLowerCase().replace(/\s+/g, ''),
    );

    if (!key) return null;

    const value = verificationData[key];
    return typeof value === 'string' ? value.trim() : String(value);
  }

  private extractEquipmentName(verificationData: Record<string, any>): string {
    const possibleFields = ['DESCRIPCION', 'NOMBRE', 'EQUIPO', 'TIPO'];

    for (const field of possibleFields) {
      const key = Object.keys(verificationData).find(
        (k) => k.trim().toLowerCase() === field.toLowerCase(),
      );
      if (key && verificationData[key]) {
        return String(verificationData[key]);
      }
    }

    return 'Sin nombre';
  }

  private inferEquipmentType(templateCode: string): string {
    const typeMap: Record<string, string> = {
      '3.04.P37.F24': 'tecle',
      '3.04.P37.F25': 'tecle',
      '1.02.P06.F39': 'amoladora',
      '1.02.P06.F40': 'esmeril',
      '1.02.P06.F37': 'man-lift',
      '1.02.P06.F33': 'escalera',
      '3.04.P04.F23': 'puente-grua',
      '3.04.P04.F35': 'puente-grua',
      '1.02.P06.F20': 'cilindro-gas',
      '1.02.P06.F42': 'soldadura',
      '2.03.P10.F05': 'taladro',
    };

    return typeMap[templateCode] || 'generico';
  }

  private extractMetadata(
    verificationData: Record<string, any>,
  ): Record<string, string> {
    const metadata: Record<string, string> = {};
    const relevantFields = [
      'AREA',
      'ÁREA',
      'MARCA',
      'MODELO',
      'CAPACIDAD',
      'SERIE',
    ];

    for (const field of relevantFields) {
      const key = Object.keys(verificationData).find(
        (k) => k.trim().toLowerCase() === field.toLowerCase(),
      );
      if (key && verificationData[key]) {
        metadata[field] = String(verificationData[key]);
      }
    }

    return metadata;
  }

  // ============================================
  // BUSINESS METHODS
  // ============================================

  async getDashboardData(): Promise<any> {
    const trackings = await this.trackingModel.find().exec();
    const now = new Date();

    trackings.forEach((t) => {
      if (t.nextDueDate) {
        const diffTime = t.nextDueDate.getTime() - now.getTime();
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        t.daysUntilDue = diffDays;

        if (diffDays < 0) {
          t.status = 'overdue';
        } else if (diffDays <= 7) {
          t.status = 'due-soon';
        } else if (t.status !== 'requires-frecuente') {
          t.status = 'ok';
        }
      }
    });

    return {
      summary: {
        total: trackings.length,
        ok: trackings.filter((t) => t.status === 'ok').length,
        dueSoon: trackings.filter((t) => t.status === 'due-soon').length,
        overdue: trackings.filter((t) => t.status === 'overdue').length,
        requiresFrecuente: trackings.filter(
          (t) => t.status === 'requires-frecuente',
        ).length,
      },
      equipments: trackings.map((t) => ({
        equipmentId: t.equipmentId,
        equipmentName: t.equipmentName,
        equipmentType: t.equipmentType,
        templateCode: t.templateCode,
        status: t.status,
        preUsoCount: t.preUsoCount,
        needsFrecuente: t.needsFrecuenteInspection,
        lastInspection: t.lastInspectionDate,
        nextDue: t.nextDueDate,
        daysUntilDue: t.daysUntilDue,
        metadata: t.equipmentMetadata,
      })),
    };
  }

  async findAll(): Promise<EquipmentInspectionTrackingDocument[]> {
    return this.trackingModel.find().exec();
  }

  async getEquipmentNeedingFrecuente(): Promise<
    EquipmentInspectionTrackingDocument[]
  > {
    return this.trackingModel
      .find({
        needsFrecuenteInspection: true,
        status: 'requires-frecuente',
      })
      .exec();
  }

  async getEquipmentStats(equipmentId: string): Promise<any> {
    const trackings = await this.trackingModel.find({ equipmentId }).exec();

    if (trackings.length === 0) {
      throw new NotFoundException(
        `No se encontró tracking para el equipo ${equipmentId}`,
      );
    }

    const now = new Date();

    trackings.forEach((t) => {
      if (t.nextDueDate) {
        const diffTime = t.nextDueDate.getTime() - now.getTime();
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        t.daysUntilDue = diffDays;

        if (diffDays < 0) {
          t.status = 'overdue';
        } else if (diffDays <= 7) {
          t.status = 'due-soon';
        } else if (t.status !== 'requires-frecuente') {
          t.status = 'ok';
        }
      }
    });

    return {
      equipmentId,
      totalTrackings: trackings.length,
      trackings: trackings.map((t) => ({
        templateCode: t.templateCode,
        equipmentType: t.equipmentType,
        status: t.status,
        preUsoCount: t.preUsoCount,
        needsFrecuente: t.needsFrecuenteInspection,
        lastInspection: t.lastInspectionDate,
        nextDue: t.nextDueDate,
        daysUntilDue: t.daysUntilDue,
        metadata: t.equipmentMetadata,
      })),
    };
  }
}
