import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  InspectionHerraEquipos,
  InspectionHerraEquiposDocument,
} from './schemas/inspection-herra-equipos.schema';
import { CreateInspectionHerraEquipoDto } from './dto/create-inspection-herra-equipo.dto';
import {
  UpdateInspectionHerraEquipoDto,
  ApproveInspectionDto,
  RejectInspectionDto,
} from './dto/update-inspection-herra-equipo.dto';
import { EquipmentTrackingService } from '../equipment-tracking/equipment-tracking.service';
import { TemplateConfigService } from '../equipment-tracking/template-config.service';
import { TemplateHerraEquiposService } from '../template-herra-equipos/template-herra-equipos.service';
import { Role, ROLES_VISIBILIDAD_TOTAL } from '../auth/enums/role.enum';
import { TemplateHerraEquipos } from '../template-herra-equipos/schemas/template-herra-equipo.schema';
import { proximaInspeccion } from '../template-herra-equipos/domain/frecuencia.util';
import { InspectionStatus } from './types/IProps';
import { Equipo } from '../equipos/schemas/equipo.schema';
import { claseDeEstado, seInspecciona } from '../equipos/domain/estado-equipo';
import { ParadasPlantaService } from '../paradas-planta/paradas-planta.service';
import { areaDeVerificacion } from './domain/area-de-verificacion';
import { ControlInteligenteService } from './control-inteligente.service';

/**
 * Lo que un **listado** no enseña y sin embargo era casi todo su peso.
 *
 * Medido sobre las 2047 inspecciones de la colección: 47,1 MB en total, de los
 * cuales
 *
 *   firmas (las dos imágenes)      33,0 MB   69 %
 *   vehicle.damageImageBase64       9,0 MB   19 %
 *   responses                       3,5 MB    7 %
 *   ─────────────────────────────────────────────
 *   lo que la tabla sí usa          1,4 MB    3 %
 *
 * Una búsqueda sin filtro llegaba a tardar 15 segundos descargando 35 MB para
 * pintar diez filas de fecha, área y TAG. Recortando los adjuntos queda en
 * torno a 1,4 MB.
 *
 * ⚠️ Se quitan **las imágenes, no los objetos que las contienen**: la tarjeta
 * de actividad del panel lee `inspectorSignature.inspectorName`, y excluir
 * `inspectorSignature` entero la dejaría sin el nombre de quien inspeccionó.
 * Por eso la exclusión baja al subcampo.
 *
 * El detalle de una inspección **no pasa por aquí** —usa `findOne`, que
 * devuelve el documento completo—, así que abrir una sigue mostrándolo todo.
 */
const CAMPOS_FUERA_DEL_LISTADO = [
  '-inspectorSignature.inspectorSignature',
  '-supervisorSignature.supervisorSignature',
  '-vehicle.damageImageBase64',
  '-responses',
].join(' ');

/**
 * Techo del listado aunque quien llama pida más.
 *
 * No es una paginación —esa es harina de otro costal, porque el filtrado por
 * texto todavía ocurre en el cliente y paginar en el servidor lo rompería—.
 * Es solo un tope para que ninguna petición pueda volver a arrastrar la
 * colección entera.
 */
const TOPE_LISTADO = 500;

@Injectable()
export class InspectionsHerraEquiposService {
  private readonly logger = new Logger(InspectionsHerraEquiposService.name);

  constructor(
    @InjectModel(InspectionHerraEquipos.name)
    private inspectionModel: Model<InspectionHerraEquiposDocument>,
    private equipmentTrackingService: EquipmentTrackingService,
    private templateConfigService: TemplateConfigService,
    private templateHerraEquiposService: TemplateHerraEquiposService,
    @InjectModel(Equipo.name)
    private readonly equipoModel: Model<Equipo>,
    private readonly paradasPlanta: ParadasPlantaService,
    private readonly controlInteligente: ControlInteligenteService,
  ) {}

  /**
   * Código y RFID del equipo elegido, sacados del inventario: más confiable
   * que buscar el campo de código en la cabecera (que solo funcionaba con
   * `campoCodigoEquipo` configurado). `{}` si no se eligió un equipo o ya no
   * existe: la inspección se guarda igual.
   */
  private async identidadDelEquipo(
    equipoId?: string,
    { exigirOperativo = false } = {},
  ): Promise<{ codigoEquipo?: string; rfidEquipo?: string }> {
    if (!equipoId || !Types.ObjectId.isValid(equipoId)) return {};
    const equipo = await this.equipoModel
      .findById(equipoId)
      .select('codigo rfid estado')
      .lean<{ codigo?: string; rfid?: string; estado?: string }>()
      .exec();
    if (!equipo) return {};
    // Solo se inspecciona un equipo operativo (un tecle sin certificación
    // vigente está «Inoperativo»), o uno de «Parada de planta» en un mes de
    // parada. Sin estado cuenta como operativo, como en todo el inventario
    // (`equipos/domain/estado-equipo.ts`). Se exige al crear; editar una
    // inspección que ya existe no se traba porque el equipo haya cambiado.
    if (exigirOperativo) {
      const clase = claseDeEstado(equipo.estado);
      const esParada =
        clase === 'parada-de-planta' &&
        (await this.paradasPlanta.esMesDeParada());
      if (!seInspecciona(equipo.estado, esParada)) {
        throw new BadRequestException(
          clase === 'parada-de-planta'
            ? `El equipo ${equipo.codigo ?? ''} es de parada de planta: solo se inspecciona en un mes de parada`
            : `El equipo ${equipo.codigo ?? ''} está «${equipo.estado?.trim()}»: solo se inspeccionan equipos operativos`,
        );
      }
    }
    return {
      codigoEquipo: equipo.codigo || undefined,
      rfidEquipo: equipo.rfid || undefined,
    };
  }

  /**
   * Carga el template por código sin bloquear la creación/aprobación de la
   * inspección si falla — el control de frecuencia/código es una mejora
   * opt-in, no una dependencia dura del flujo de guardado.
   */
  private async intentarObtenerTemplate(
    templateCode: string,
  ): Promise<TemplateHerraEquipos | null> {
    try {
      return await this.templateHerraEquiposService.findByCode(templateCode);
    } catch {
      return null;
    }
  }

  /**
   * Registra el tracking de frecuencia configurable (por periodo o días; independiente
   * de TemplateConfigService y del control de usos) cuando el
   * template tiene `frecuencia.activa` y `campoCodigoEquipo` configurados.
   */
  private async trackearFrecuenciaSiCorresponde(
    template: TemplateHerraEquipos | null,
    templateCode: string,
    verification: Record<string, string | number>,
  ): Promise<void> {
    if (!template?.frecuencia?.activa || !template.campoCodigoEquipo) return;

    const codigoEquipo = this.extractEquipmentId(
      verification,
      template.campoCodigoEquipo,
    );
    if (!codigoEquipo) return;

    await this.equipmentTrackingService.registrarProximaInspeccionPorFrecuencia(
      {
        equipmentId: codigoEquipo,
        templateCode,
        proximaInspeccion: proximaInspeccion(template.frecuencia),
      },
    );
  }

  /** Cuándo vuelve a tocar, si la plantilla tiene su frecuencia activa. */
  private proximaSegunPlantilla(
    template: TemplateHerraEquipos | null,
  ): Date | null {
    return template?.frecuencia?.activa
      ? proximaInspeccion(template.frecuencia)
      : null;
  }

  /**
   * El control de usos (los 6 pre-usos del tecle y luego la frecuente) cuenta
   * la inspección cuando queda **terminada**: completada sin aprobación, o
   * aprobada. Un borrador o una pendiente de aprobación todavía no cuentan.
   *
   * Contabilidad secundaria, como el resto del seguimiento: si falla queda en
   * el log y la inspección sigue guardada.
   */
  private async anotarControlDeUsos(
    inspection: Pick<
      InspectionHerraEquiposDocument,
      '_id' | 'status' | 'templateCode' | 'verification' | 'submittedBy'
    > & { codigoEquipo?: string },
    template?: TemplateHerraEquipos | null,
  ): Promise<void> {
    const terminada =
      inspection.status === InspectionStatus.COMPLETED ||
      inspection.status === InspectionStatus.APPROVED;
    if (!terminada) return;
    try {
      const plantilla =
        template ??
        (await this.intentarObtenerTemplate(inspection.templateCode));
      const campoCodigo = plantilla?.verificationFields?.find(
        (f) => f.datoEquipo === 'codigo',
      )?.label;
      const codigo =
        inspection.codigoEquipo ||
        (campoCodigo
          ? this.extractEquipmentId(inspection.verification, campoCodigo)
          : null) ||
        this.extractEquipmentId(inspection.verification, 'TAG') ||
        undefined;
      await this.equipmentTrackingService.registrarControlDeUsos({
        codigo,
        templateCode: inspection.templateCode,
        inspectionId: String(inspection._id),
        inspector: inspection.submittedBy,
      });
    } catch (error) {
      const motivo = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `⚠️ Inspección ${String(inspection._id)}: no se pudo anotar el control de usos: ${motivo}`,
      );
    }
  }

  // ============================================
  // CREAR INSPECCIÓN
  // ============================================
  async create(createDto: CreateInspectionHerraEquipoDto): Promise<any> {
    try {
      this.logger.log(`📝 Creando inspección: ${createDto.templateCode}`);

      const config = this.templateConfigService.getConfig(
        createDto.templateCode,
      );
      const template = await this.intentarObtenerTemplate(
        createDto.templateCode,
      );

      const delEquipo = await this.identidadDelEquipo(createDto.equipo_id, {
        exigirOperativo: true,
      });

      // ✅ Guardar inspección
      const inspection = new this.inspectionModel({
        ...createDto,
        submittedAt: new Date(createDto.submittedAt),
        // Extraer área desde verification (clave puede variar)
        area: this.extractAreaFromVerification(createDto.verification),
        // Código de equipo denormalizado (si el template lo tiene configurado)
        codigoEquipo: template?.campoCodigoEquipo
          ? (this.extractEquipmentId(
              createDto.verification,
              template.campoCodigoEquipo,
            ) ?? undefined)
          : undefined,
        // Con un equipo elegido, su código y su RFID mandan.
        ...delEquipo,
      });

      const guardada = await inspection.save();
      this.logger.log(`✅ Inspección guardada con ID: ${guardada._id}`);
      const saved = await this.controlInteligente.evaluar(guardada);

      await this.anotarControlDeUsos(saved, template);

      // Si requiere aprobación, no hacer tracking todavía
      if (
        saved.requiresApproval &&
        saved.status === InspectionStatus.PENDING_APPROVAL
      ) {
        this.logger.log(
          '⏳ Inspección pendiente de aprobación - tracking suspendido',
        );
        return { inspection: saved };
      }

      // ── A partir de aquí la inspección YA ESTÁ GUARDADA ────────────────
      //
      // Todo lo que sigue es contabilidad: llevar la cuenta de cuándo toca la
      // próxima revisión de cada equipo. Es útil, pero **es secundario**, y
      // por eso va dentro de un `try` propio.
      //
      // Antes no lo estaba, y una plantilla cuyo campo de código no cuadraba
      // con la configuración hacía fracasar toda la petición: el inspector
      // veía «Error al guardar borrador» y volvía a llenar el formulario,
      // cuando su inspección estaba guardada desde hacía tres líneas. Perder
      // el trabajo de quien inspecciona para no perder una fecha de
      // seguimiento es exactamente el intercambio equivocado.
      try {
        // Frecuencia configurable desde el template (por días): corre
        // siempre que aplique.
        await this.trackearFrecuenciaSiCorresponde(
          template,
          createDto.templateCode,
          createDto.verification,
        );

        // Tracking normal para inspecciones que no requieren aprobación
        if (config.type === 'pre-uso' || config.type === 'diaria') {
          this.logger.log('✅ Inspección sin tracking especial');
          return { inspection: saved };
        }

        const trackingResult =
          await this.equipmentTrackingService.registerInspectionWithAutoTracking(
            {
              inspectionId: String(saved._id),
              templateCode: createDto.templateCode,
              verificationData: createDto.verification,
              inspectorName: createDto.submittedBy,
              proximaInspeccion: this.proximaSegunPlantilla(template),
            },
          );

        this.logger.log(`✅ Tracking registrado: ${trackingResult.message}`);

        return {
          inspection: saved,
          tracking: trackingResult.tracking,
          warning: trackingResult.needsFrecuenteInspection
            ? `⚠️ El equipo requiere inspección FRECUENTE en el próximo uso`
            : null,
        };
      } catch (fallo) {
        // Se avisa fuerte en el registro —hay seguimiento que no se anotó y
        // alguien tendrá que mirarlo— pero la respuesta es un éxito, porque
        // guardar es lo que pidió quien llamó y guardar se hizo.
        const motivo =
          fallo instanceof Error ? fallo.message : 'error desconocido';
        this.logger.error(
          `⚠️ Inspección ${String(saved._id)} guardada, pero el seguimiento ` +
            `de frecuencia no se pudo registrar: ${motivo}`,
        );

        return {
          inspection: saved,
          warning:
            'La inspección se guardó. No se pudo registrar el seguimiento ' +
            `de frecuencia del equipo: ${motivo}`,
        };
      }
    } catch (error) {
      this.logger.error('❌ Error al crear inspección:', error);
      throw error;
    }
  }

  // ============================================
  // ✅ NUEVOS MÉTODOS DE APROBACIÓN
  // ============================================

  async approveInspection(
    id: string,
    approveDto: ApproveInspectionDto,
  ): Promise<InspectionHerraEquiposDocument> {
    const inspection = await this.inspectionModel.findById(id).exec();

    if (!inspection) {
      throw new NotFoundException(`Inspección ${id} no encontrada`);
    }

    if (inspection.status !== InspectionStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        'Solo se pueden aprobar inspecciones pendientes de aprobación',
      );
    }

    // Actualizar estado y aprobación
    inspection.status = InspectionStatus.APPROVED;
    inspection.approval = {
      status: 'approved',
      approvedBy: approveDto.approvedBy,
      approvedAt: new Date(),
      supervisorComments: approveDto.supervisorComments,
    };

    const approved = await inspection.save();

    this.logger.log(
      `✅ Inspección ${id} aprobada por ${approveDto.approvedBy}`,
    );

    await this.registrarSeguimientoTrasAprobar(approved);
    return approved;
  }

  /**
   * El seguimiento del equipo (frecuencia y tracking) que `create` **deja en
   * suspenso** mientras la inspección espera aprobación: se registra cuando
   * se aprueba.
   *
   * Antes solo lo hacía `approveInspection`, que ninguna pantalla llamaba —la
   * aprobación viajaba por el `PATCH` general—, así que las inspecciones con
   * aprobación nunca registraban su seguimiento. Ahora lo llaman las dos vías.
   *
   * Es contabilidad secundaria: si falla se registra en el log y la
   * aprobación queda hecha igual, como en `create`.
   */
  private async registrarSeguimientoTrasAprobar(
    inspection: InspectionHerraEquiposDocument,
  ): Promise<void> {
    await this.anotarControlDeUsos(inspection);
    try {
      const config = this.templateConfigService.getConfig(
        inspection.templateCode,
      );
      const template = await this.intentarObtenerTemplate(
        inspection.templateCode,
      );

      await this.trackearFrecuenciaSiCorresponde(
        template,
        inspection.templateCode,
        inspection.verification,
      );

      if (config.type !== 'pre-uso' && config.type !== 'diaria') {
        await this.equipmentTrackingService.registerInspectionWithAutoTracking({
          inspectionId: String(inspection._id),
          templateCode: inspection.templateCode,
          verificationData: inspection.verification,
          inspectorName: inspection.submittedBy,
          proximaInspeccion: this.proximaSegunPlantilla(template),
        });
        this.logger.log(`✅ Tracking registrado después de aprobación`);
      }
    } catch (error) {
      const motivo = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `⚠️ Inspección ${String(inspection._id)} aprobada, pero el seguimiento ` +
          `no se pudo registrar: ${motivo}`,
      );
    }
  }

  async rejectInspection(
    id: string,
    rejectDto: RejectInspectionDto,
  ): Promise<InspectionHerraEquiposDocument> {
    const inspection = await this.inspectionModel.findById(id).exec();

    if (!inspection) {
      throw new NotFoundException(`Inspección ${id} no encontrada`);
    }

    if (inspection.status !== InspectionStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        'Solo se pueden rechazar inspecciones pendientes de aprobación',
      );
    }

    inspection.status = InspectionStatus.REJECTED;
    inspection.approval = {
      status: 'rejected',
      approvedBy: rejectDto.rejectedBy,
      approvedAt: new Date(),
      rejectionReason: rejectDto.rejectionReason,
    };

    const rejected = await inspection.save();

    this.logger.log(
      `❌ Inspección ${id} rechazada por ${rejectDto.rejectedBy}`,
    );

    return rejected;
  }

  async findPendingApprovals(
    options: {
      excludeSubmittedBy?: string;
      areas?: string[]; // array de áreas (soporte multi-área)
      isAdmin?: boolean;
    } = {},
  ): Promise<InspectionHerraEquiposDocument[]> {
    const { excludeSubmittedBy, areas, isAdmin } = options;

    const query: Record<string, unknown> = {
      status: InspectionStatus.PENDING_APPROVAL,
      requiresApproval: true,
    };

    // Excluir propias del supervisor (no puede aprobar las suyas)
    if (excludeSubmittedBy) {
      query.submittedBy = { $ne: excludeSubmittedBy };
    }

    // Si no es admin, filtrar estrictamente por áreas seleccionadas
    if (!isAdmin) {
      if (!areas || areas.length === 0) {
        this.logger.warn(
          '⚠️ Supervisor sin áreas definidas: devolviendo lista vacía',
        );
        return [];
      }
      // $in con regex case-insensitive por cada área seleccionada
      query.area = {
        $in: areas.map((a) => new RegExp(`^${this.escapeRegex(a)}$`, 'i')),
      };
    }

    this.logger.log(
      `📋 findPendingApprovals — áreas: [${areas?.join(', ') ?? 'TODAS'}] | isAdmin: ${isAdmin ?? false}`,
    );

    return this.inspectionModel
      .find(query)
      .populate('templateId')
      .sort({ submittedAt: -1 })
      .exec();
  }

  // ============================================
  // MÉTODOS EXISTENTES
  // ============================================

  // ============================================
  // HELPERS PRIVADOS
  // ============================================

  /**
   * Extrae el área desde `verification` para guardarla en su propio campo.
   *
   * Ese campo denormalizado es lo que usan los informes, el panel y el filtro
   * por área; si sale vacío, la inspección existe pero **no aparece en ninguna
   * vista organizada por área**, sin que nada falle ni avise.
   *
   * ── Por qué no basta una lista de grafías ────────────────────────────────
   *
   * Antes aceptaba exactamente `area` y `area/seccion`. Cada plantilla nombra
   * el campo a su manera, así que se quedaban fuera:
   *
   * ```
   * UBICACIÓN FÍSICA EL EQUIPO               F39, F40, F42   ← nótese «EL»
   * AREA FÍSICA DE UBICACIÓN DE LA ESCALERA  F33
   * ÁREA FÍSICA DEL MONTAJE DEL ANDAMIO      F30
   * ```
   *
   * 312 inspecciones con el área bien escrita se guardaron sin ella. La de F39
   * es además una errata de la plantilla —«FÍSICA EL EQUIPO»— que ninguna
   * lista de grafías habría previsto: de ahí que se reconozca por significado.
   *
   * Se descartan los campos que nombran a una persona: `SUPERVISOR DE ÁREA`
   * lleva «área» en la etiqueta y contiene un nombre propio.
   */
  private extractAreaFromVerification(
    verification: Record<string, string | number>,
  ): string | undefined {
    return areaDeVerificacion(verification);
  }

  /** Escapa caracteres especiales para usar en RegExp de MongoDB */
  private escapeRegex(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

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

  async updateInProgress(
    id: string,
    updateDto: Partial<CreateInspectionHerraEquipoDto>,
  ): Promise<InspectionHerraEquiposDocument> {
    const inspection = await this.inspectionModel.findById(id).exec();

    if (!inspection) {
      throw new NotFoundException(`Inspección ${id} no encontrada`);
    }

    if (inspection.status !== InspectionStatus.IN_PROGRESS) {
      throw new BadRequestException(
        'Solo se pueden actualizar inspecciones en progreso',
      );
    }

    if (updateDto.scaffold?.routineInspections) {
      inspection.scaffold = {
        ...inspection.scaffold,
        routineInspections: updateDto.scaffold.routineInspections,
      };
    }

    if (updateDto.status) {
      inspection.status = updateDto.status;
    }

    const updated = await inspection.save();

    this.logger.log('🔄 Inspección en progreso actualizada:', updated._id);

    return updated;
  }

  async findInProgress(
    filters?: any,
  ): Promise<InspectionHerraEquiposDocument[]> {
    const query: any = { status: InspectionStatus.IN_PROGRESS };

    if (filters?.templateCode) {
      query.templateCode = filters.templateCode;
    }

    if (filters?.submittedBy) {
      query.submittedBy = filters.submittedBy;
    }

    return this.inspectionModel.find(query).sort({ updatedAt: -1 }).exec();
  }

  async findAll(
    filters?: any,
    roles?: string[],
  ): Promise<InspectionHerraEquiposDocument[]> {
    const query: any = {};

    if (filters?.status) query.status = filters.status;
    if (filters?.templateCode) query.templateCode = filters.templateCode;
    if (filters?.submittedBy) query.submittedBy = filters.submittedBy;

    // Acota el listado a las plantillas visibles para los roles del usuario.
    // Los roles de visibilidad total no se filtran; los restringidos ven
    // inspecciones de sus plantillas asignadas — de cualquier usuario, no
    // solo las propias.
    //
    // La regla de visibilidad se pide al servicio de plantillas en vez de
    // reimplementarla: duplicarla es la forma segura de que las dos copias
    // se desincronicen con el tiempo.
    if (
      roles?.length &&
      !roles.some((r) => ROLES_VISIBILIDAD_TOTAL.includes(r))
    ) {
      const visibles =
        await this.templateHerraEquiposService.codigosVisibles(roles);
      const pedido = query.templateCode as string | undefined;
      query.templateCode = pedido
        ? // Si ya pedía un código concreto, solo pasa si está permitido;
          // si no, se fuerza un resultado vacío en vez de devolverlo todo.
          visibles.includes(pedido)
          ? pedido
          : { $in: [] }
        : { $in: visibles };
    }

    if (filters?.startDate || filters?.endDate) {
      query.submittedAt = {};
      if (filters.startDate)
        query.submittedAt.$gte = new Date(filters.startDate);
      if (filters.endDate) query.submittedAt.$lte = new Date(filters.endDate);
    }

    const consulta = this.inspectionModel
      .find(query)
      .select(CAMPOS_FUERA_DEL_LISTADO)
      // Solo `revision`, que es lo único que la tabla enseña de la plantilla.
      // Traerla entera multiplicaba: 24 plantillas de 16 KB incrustadas en
      // 2047 filas son ~31 MB de repetir lo mismo una y otra vez.
      .populate('templateId', 'revision')
      .sort({ submittedAt: -1 });

    if (filters?.limit && filters.limit > 0) {
      consulta.limit(Math.min(filters.limit, TOPE_LISTADO));
    }

    return consulta.exec();
  }

  async findOne(id: string): Promise<InspectionHerraEquiposDocument> {
    const inspection = await this.inspectionModel
      .findById(id)
      .populate('templateId')
      .exec();

    if (!inspection) {
      throw new NotFoundException(`Inspección ${id} no encontrada`);
    }

    return inspection;
  }

  /**
   * Estados a los que **este** `PATCH` puede llevar una inspección sin ser una
   * aprobación. `approved` y `rejected` solo se alcanzan resolviendo una
   * inspección pendiente (ver `update`).
   */
  private static readonly ESTADOS_QUE_PUEDE_ESCRIBIR_UN_PATCH: ReadonlySet<InspectionStatus> =
    new Set([
      InspectionStatus.DRAFT,
      InspectionStatus.IN_PROGRESS,
      InspectionStatus.COMPLETED,
      InspectionStatus.PENDING_APPROVAL,
    ]);

  /** Una vez resuelta, la inspección no se reabre editándola. */
  private static readonly ESTADOS_CERRADOS: ReadonlySet<InspectionStatus> =
    new Set([InspectionStatus.APPROVED, InspectionStatus.REJECTED]);

  /**
   * Roles que resuelven (aprueban o rechazan) una inspección pendiente. Son
   * los mismos que las configuraciones de formulario del frontend declaran en
   * `approval.requiredRoles` (admin, supervisor, superintendente), más
   * super admin.
   */
  static readonly ROLES_APROBADORES: ReadonlySet<string> = new Set([
    Role.SUPER_ADMIN,
    Role.ADMIN,
    Role.SUPERINTENDENTE,
    Role.SUPERVISOR,
  ]);

  /**
   * Edita una inspección.
   *
   * **Resolver una inspección pendiente también pasa por aquí.** El
   * formulario de detalle guarda en una sola petición la firma del
   * supervisor, sus comentarios y la decisión; separar eso en dos llamadas
   * dejaría una ventana con la firma puesta y la decisión sin tomar. Por eso
   * el `PATCH` acepta salir de `pending_approval` —a `approved`, a
   * `rejected`, o a `in_progress` en los andamios, que tras aprobarse siguen
   * acumulando rutinarias—, pero solo:
   *
   * - si quien edita tiene un rol aprobador (`ROLES_APROBADORES`), y
   * - con quién y cuándo tomados de la sesión y del servidor: el `approval`
   *   que mande el navegador se reemplaza. Antes el nombre del aprobador lo
   *   escribía el propio cliente.
   *
   * Fuera de una resolución, un `approval` con decisión (`approved` /
   * `rejected`) que llegue en el cuerpo se ignora: la decisión no se escribe
   * editando.
   *
   * Historia: el 2026-09-26 se cerró la vía para que cualquier usuario
   * autenticado dejara una inspección aprobada, pero el frontend seguía
   * aprobando por aquí y los supervisores quedaron sin poder aprobar. Ver
   * `transicion-de-estado.spec.ts`.
   */
  async update(
    id: string,
    updateDto: UpdateInspectionHerraEquipoDto,
    actor: { username?: string; roles?: string[] } = {},
  ): Promise<InspectionHerraEquiposDocument> {
    const destino = updateDto.status;
    const decisionEntrante = updateDto.approval?.status;
    let resolucion: 'approved' | 'rejected' | null = null;
    let estadoAnterior: string | undefined;

    if (destino || decisionEntrante) {
      const actual = await this.inspectionModel
        .findById(id)
        .select('status')
        .lean()
        .exec();

      if (!actual) {
        throw new NotFoundException(`Inspección ${id} no encontrada`);
      }
      const estadoActual = actual.status;
      estadoAnterior = estadoActual;

      if (
        destino &&
        InspectionsHerraEquiposService.ESTADOS_CERRADOS.has(estadoActual)
      ) {
        throw new BadRequestException(
          `La inspección está «${actual.status}» y no se reabre editándola.`,
        );
      }

      const esResolucion =
        !!destino &&
        estadoActual === InspectionStatus.PENDING_APPROVAL &&
        destino !== InspectionStatus.PENDING_APPROVAL &&
        destino !== InspectionStatus.DRAFT;

      if (
        destino &&
        !esResolucion &&
        !InspectionsHerraEquiposService.ESTADOS_QUE_PUEDE_ESCRIBIR_UN_PATCH.has(
          destino,
        )
      ) {
        throw new BadRequestException(
          `El estado «${destino}» solo se alcanza resolviendo una inspección pendiente de aprobación.`,
        );
      }

      if (esResolucion) {
        const esAprobador = (actor.roles ?? []).some((r) =>
          InspectionsHerraEquiposService.ROLES_APROBADORES.has(r),
        );
        if (!esAprobador) {
          throw new ForbiddenException(
            'Solo un supervisor, superintendente o administrador puede aprobar o rechazar una inspección.',
          );
        }

        resolucion =
          destino === InspectionStatus.REJECTED ? 'rejected' : 'approved';
        const quien = actor.username || 'desconocido';
        const ahora = new Date().toISOString();
        updateDto.approval =
          resolucion === 'approved'
            ? {
                status: 'approved',
                approvedBy: quien,
                approvedAt: ahora,
                supervisorComments: updateDto.approval?.supervisorComments,
              }
            : {
                status: 'rejected',
                approvedBy: quien,
                approvedAt: ahora,
                rejectionReason: updateDto.approval?.rejectionReason,
              };
      } else if (
        decisionEntrante === 'approved' ||
        decisionEntrante === 'rejected'
      ) {
        // No es una resolución: se conserva la decisión que ya tenía.
        delete updateDto.approval;
      }
    }

    // Si en la edición se eligió otro equipo, su código y RFID lo acompañan.
    const delEquipo = updateDto.equipo_id
      ? await this.identidadDelEquipo(updateDto.equipo_id)
      : {};

    const inspection = await this.inspectionModel
      .findByIdAndUpdate(
        id,
        { $set: { ...updateDto, ...delEquipo } },
        { new: true, runValidators: true },
      )
      .exec();

    if (!inspection) {
      throw new NotFoundException(`Inspección ${id} no encontrada`);
    }

    if (resolucion) {
      this.logger.log(
        `✅ Inspección ${id} ${resolucion === 'approved' ? 'aprobada' : 'rechazada'} por ${actor.username}`,
      );
    }
    if (resolucion === 'approved') {
      await this.registrarSeguimientoTrasAprobar(inspection);
    } else if (
      destino === InspectionStatus.COMPLETED &&
      estadoAnterior !== InspectionStatus.COMPLETED
    ) {
      // Un borrador que se termina sin pasar por aprobación.
      await this.anotarControlDeUsos(inspection);
    }

    // Al terminarla, y si se corrige una respuesta después. La decisión del
    // supervisor no la vuelve a evaluar.
    const seTermina = !!destino && destino !== estadoAnterior;
    const corrigeRespuestas =
      !!updateDto.responses && !!inspection.controlInteligente;
    if (!resolucion && (seTermina || corrigeRespuestas))
      return this.controlInteligente.evaluar(inspection);
    return inspection;
  }

  /**
   * Da de baja una inspección. **No la borra.**
   *
   * Una inspección es el registro de que alguien revisó un equipo un día
   * concreto; eso no deja de haber ocurrido porque se retire el asiento de las
   * pantallas. Antes esto era un `findByIdAndDelete` y lo borrado no se podía
   * recuperar: la bitácora guardaba quién y cuándo, pero no el documento.
   *
   * Devuelve la inspección **tal como quedó** porque el interceptor de
   * auditoría archiva lo que devuelven los `DELETE`. Es la copia de seguridad
   * de segundo nivel, por si alguien vaciara la colección por otra vía.
   */
  async remove(
    id: string,
    usuario?: string,
  ): Promise<{ message: string; data: InspectionHerraEquiposDocument }> {
    const inspeccion = await this.inspectionModel
      .findByIdAndUpdate(
        id,
        {
          activo: false,
          eliminadaEn: new Date(),
          eliminadaPor: usuario ?? 'desconocido',
        },
        { new: true },
      )
      .exec();

    // El gancho del esquema ya excluye las dadas de baja, así que un `null`
    // aquí significa «no existe» o «ya estaba de baja». Las dos cosas son un
    // 404 desde fuera: para quien pregunta, no hay nada que dar de baja.
    if (!inspeccion) {
      throw new NotFoundException(`Inspección ${id} no encontrada`);
    }

    return { message: 'Inspección dada de baja', data: inspeccion };
  }

  /**
   * Revierte la baja. El filtro nombra `activo` a propósito: es lo que
   * desactiva el gancho de exclusión del esquema, sin el cual no se podría
   * encontrar lo que se quiere restaurar.
   */
  async restaurar(id: string): Promise<InspectionHerraEquiposDocument> {
    const inspeccion = await this.inspectionModel
      .findOneAndUpdate(
        { _id: id, activo: false },
        { activo: true, $unset: { eliminadaEn: '', eliminadaPor: '' } },
        { new: true },
      )
      .exec();

    if (!inspeccion) {
      throw new NotFoundException(
        `Inspección ${id} no encontrada entre las dadas de baja`,
      );
    }

    return inspeccion;
  }

  async findDrafts(userId?: string): Promise<InspectionHerraEquiposDocument[]> {
    const query: any = { status: 'draft' };

    if (userId) {
      query.submittedBy = userId;
    }

    return this.inspectionModel.find(query).sort({ updatedAt: -1 }).exec();
  }

  async findByEquipo(
    equipoNombre: string,
  ): Promise<InspectionHerraEquiposDocument[]> {
    return this.inspectionModel
      .find({ 'verification.equipo': new RegExp(equipoNombre, 'i') })
      .sort({ submittedAt: -1 })
      .exec();
  }

  async findByTemplateCode(
    templateCode: string,
  ): Promise<InspectionHerraEquiposDocument[]> {
    return this.inspectionModel
      .find({ templateCode })
      .sort({ submittedAt: -1 })
      .exec();
  }

  async getStats(templateCode?: string) {
    const match: any = {};
    if (templateCode) {
      match.templateCode = templateCode;
    }

    const stats = await this.inspectionModel.aggregate([
      { $match: match },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
        },
      },
    ]);

    const totalByType = await this.inspectionModel.aggregate([
      { $match: match },
      {
        $group: {
          _id: '$templateCode',
          count: { $sum: 1 },
          lastInspection: { $max: '$submittedAt' },
        },
      },
    ]);

    return {
      total: stats.reduce((acc, curr) => acc + curr.count, 0),
      byStatus: stats.reduce((acc, curr) => {
        acc[curr._id] = curr.count;
        return acc;
      }, {}),
      byTemplateCode: totalByType,
    };
  }
}
