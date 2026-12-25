import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Equipo, EquipoDocument } from './schemas/equipo.schema';
import { CambioEstado } from './schemas/cambio-estado.schema';
import { CERTIFICADO, problemaDelCambio } from './domain/cambio-estado';
import { claseDeEstado } from './domain/estado-equipo';
import { claveDeNombre } from './domain/responsables';
import type { CambiarEstadoDto } from './dto/cambiar-estado.dto';
import { Trabajador } from '../trabajadores/schemas/trabajador.schema';
import { ConfigFormularioService } from '../config-formulario/config-formulario.service';
import { Role } from '../auth/enums/role.enum';

export interface QuienCambia {
  username?: string;
  roles?: string[];
}

export type CambioPorAnotar = Pick<
  CambioEstado,
  | 'equipo_id'
  | 'codigo'
  | 'antes'
  | 'despues'
  | 'motivo'
  | 'detalle'
  | 'origen'
  | 'usuario'
  | 'inspeccion_id'
>;

interface AreaLeida {
  nombre?: string;
  nombreIam?: string;
}

interface EquipoLeido {
  _id: Types.ObjectId;
  codigo: string;
  descripcion?: string;
  tipo_equipo: string;
  estado?: string;
  especificaciones?: Record<string, unknown>;
  area_id?: AreaLeida | null;
}

const CAMPOS = 'codigo descripcion tipo_equipo estado especificaciones area_id';
const POBLAR_AREA = { path: 'area_id', select: 'nombre nombreIam' };

const hoyEnBolivia = (): string =>
  new Date(Date.now() - 4 * 3_600_000).toISOString().slice(0, 10);

/** Cambia el estado de un equipo dejando escrito quién, cuándo y por qué. */
@Injectable()
export class CambioEstadoService {
  private readonly logger = new Logger(CambioEstadoService.name);

  constructor(
    @InjectModel(Equipo.name)
    private readonly equipos: Model<EquipoDocument>,
    @InjectModel(CambioEstado.name)
    private readonly cambios: Model<CambioEstado>,
    @InjectModel(Trabajador.name)
    private readonly trabajadores: Model<Trabajador>,
    private readonly tipos: ConfigFormularioService,
  ) {}

  async cambiar(id: string, dto: CambiarEstadoDto, quien: QuienCambia) {
    const equipo = Types.ObjectId.isValid(id)
      ? await this.equipos
          .findById(id)
          .select(CAMPOS)
          .populate(POBLAR_AREA)
          .lean<EquipoLeido>()
          .exec()
      : null;
    if (!equipo) throw new NotFoundException('Equipo no encontrado');
    await this.exigirSuArea(equipo, quien);

    const tipo = await this.tipos.buscar(equipo.tipo_equipo);
    const problema = problemaDelCambio({
      estadoActual: equipo.estado,
      estadoNuevo: dto.estado,
      motivo: dto.motivo,
      detalle: dto.detalle,
      llevaCertificado: !!tipo?.campos?.some(
        (c) => c.name === CERTIFICADO && !c.obsoleto,
      ),
      vencimiento: equipo.especificaciones?.[CERTIFICADO],
      hoy: hoyEnBolivia(),
    });
    if (problema) throw new BadRequestException(problema);

    const usuario = quien.username ?? 'desconocido';
    // Solo si nadie lo cambió mientras tanto: el historial diría otra cosa.
    const r = await this.equipos
      .updateOne(
        { _id: equipo._id, estado: equipo.estado ?? null },
        {
          $set: {
            estado: dto.estado,
            inoperativo_por_inspeccion: null,
            actualizadoPor: usuario,
          },
        },
      )
      .exec();
    if (r.matchedCount === 0)
      throw new ConflictException(
        'El estado cambió hace un momento. Vuelva a abrir el equipo.',
      );
    return this.cambios.create({
      equipo_id: equipo._id,
      codigo: equipo.codigo,
      antes: equipo.estado || 'Operativo',
      despues: dto.estado,
      motivo: dto.motivo,
      detalle: dto.detalle?.trim() || undefined,
      origen: 'persona',
      usuario,
    });
  }

  /** Anota un cambio que ya se hizo. Si falla, el cambio de estado queda igual. */
  async anotar(cambio: CambioPorAnotar): Promise<void> {
    if (claseDeEstado(cambio.antes) === claseDeEstado(cambio.despues)) return;
    try {
      await this.cambios.create(cambio);
    } catch (e) {
      this.logger.error(
        `No se anotó el cambio de estado de ${cambio.codigo}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  async historial(id: string) {
    if (!Types.ObjectId.isValid(id)) return [];
    return this.cambios
      .find({ equipo_id: new Types.ObjectId(id) })
      .sort({ fecha: -1 })
      .lean()
      .exec();
  }

  /**
   * Los equipos que hoy no se pueden usar, con el último porqué. Un supervisor
   * ve los de su área; administración y superintendencia, todos.
   */
  async fueraDeUso(quien: QuienCambia) {
    const suya = this.veTodo(quien) ? null : await this.areaDe(quien);
    if (suya === '') return [];
    const equipos = (
      await this.equipos
        .find({ estado: { $nin: [null, '', 'Operativo'] } })
        .select(CAMPOS)
        .populate(POBLAR_AREA)
        .sort({ codigo: 1 })
        .lean<EquipoLeido[]>()
        .exec()
    ).filter(
      (e) =>
        ['inoperativo', 'mantenimiento'].includes(claseDeEstado(e.estado)) &&
        (suya === null || this.esDelArea(e, suya)),
    );
    const ultimos = await this.cambios
      .aggregate<{
        _id: Types.ObjectId;
        ultimo: CambioEstado;
      }>([
        { $match: { equipo_id: { $in: equipos.map((e) => e._id) } } },
        { $sort: { fecha: -1 } },
        { $group: { _id: '$equipo_id', ultimo: { $first: '$$ROOT' } } },
      ])
      .exec();
    const porEquipo = new Map(ultimos.map((u) => [String(u._id), u.ultimo]));
    return equipos.map((e) => {
      const u = porEquipo.get(String(e._id));
      return {
        id: String(e._id),
        codigo: e.codigo,
        descripcion: e.descripcion,
        area: e.area_id?.nombre ?? '',
        estado: e.estado,
        desde: u?.fecha ?? null,
        motivo: u ? [u.motivo, u.detalle].filter(Boolean).join(': ') : null,
      };
    });
  }

  // ── Interno ───────────────────────────────────────────────────────────────

  private veTodo(quien: QuienCambia): boolean {
    return [Role.ADMIN, Role.SUPER_ADMIN, Role.SUPERINTENDENTE].some((r) =>
      quien.roles?.includes(r),
    );
  }

  /** Administración cambia cualquiera; un supervisor, solo los de su área. */
  private async exigirSuArea(
    equipo: EquipoLeido,
    quien: QuienCambia,
  ): Promise<void> {
    if ([Role.ADMIN, Role.SUPER_ADMIN].some((r) => quien.roles?.includes(r)))
      return;
    const suya = await this.areaDe(quien);
    if (!suya)
      throw new ForbiddenException(
        'Su usuario no tiene un área asignada. Pídale al administrador que la cargue.',
      );
    if (!this.esDelArea(equipo, suya))
      throw new ForbiddenException(
        `${equipo.codigo} es de ${equipo.area_id?.nombre ?? 'otra área'}. Solo puede cambiar los equipos de su área.`,
      );
  }

  /** El área sale del padrón, no de lo que mande el navegador. */
  private async areaDe(quien: QuienCambia): Promise<string> {
    if (!quien.username) return '';
    const t = await this.trabajadores
      .findOne({ username: quien.username })
      .select('area')
      .lean<{ area?: string }>()
      .exec();
    return claveDeNombre(t?.area ?? '');
  }

  /** El padrón puede llamarla distinto: valen el nombre local y el del IAM. */
  private esDelArea(equipo: EquipoLeido, area: string): boolean {
    return [equipo.area_id?.nombre, equipo.area_id?.nombreIam].some(
      (n) => !!n && claveDeNombre(n) === area,
    );
  }
}
