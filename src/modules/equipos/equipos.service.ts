import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { CreateEquipoDto, ResponsableDto } from './dto/create-equipo.dto';
import { UpdateEquipoDto } from './dto/update-equipo.dto';
import { AmbitoEquipo, Equipo, EquipoDocument } from './schemas/equipo.schema';
import { claveDeNombre, limpiarResponsables } from './domain/responsables';
import { revisarEspecificaciones } from './domain/especificaciones';
import { ConfigFormularioService } from '../config-formulario/config-formulario.service';
import { ConfigFormulario } from '../config-formulario/schemas/config-formulario.schema';
import { Trabajador } from '../trabajadores/schemas/trabajador.schema';
import {
  INCLUIR_DADOS_DE_BAJA,
  marcarDadoDeBaja,
  marcarRestaurado,
} from '../../common/baja-logica/baja-logica.plugin';

/** Un responsable listo para guardar: con el vínculo como ObjectId. */
interface ResponsableGuardado {
  trabajador_id?: Types.ObjectId;
  nombre: string;
}

const POBLAR_AREA = {
  path: 'area_id',
  populate: [{ path: 'superintendencia' }, { path: 'areaPadre' }],
};

@Injectable()
export class EquiposService {
  constructor(
    @InjectModel(Equipo.name)
    private readonly equipoModel: Model<EquipoDocument>,
    @InjectModel(Trabajador.name)
    private readonly trabajadorModel: Model<Trabajador>,
    private readonly configService: ConfigFormularioService,
  ) {}

  /** El tipo tiene que estar en el catálogo: ya no se aceptan tipos escritos a mano. */
  private async tipoDelCatalogo(tipoEquipo: string): Promise<ConfigFormulario> {
    try {
      return await this.configService.findOne(tipoEquipo);
    } catch (e) {
      if (e instanceof NotFoundException) {
        throw new BadRequestException(
          `El tipo de equipo '${tipoEquipo}' no está en el catálogo. Créelo en «Tipos de equipo» antes de cargar equipos de ese tipo.`,
        );
      }
      throw e;
    }
  }

  /**
   * Revisa y convierte las características contra las del tipo (números,
   * sí/no, fechas, listas, obligatorios). En una edición, lo que no cambió no
   * se vuelve a revisar. Ver `domain/especificaciones.ts`.
   */
  private async revisarEspecificaciones(
    tipoEquipo: string,
    especificaciones: Record<string, unknown> = {},
    anteriores?: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const tipo = await this.tipoDelCatalogo(tipoEquipo);
    const r = revisarEspecificaciones(tipo.campos ?? [], especificaciones, {
      estricto: true,
      anteriores,
    });
    if (r.errores.length) throw new BadRequestException(r.errores.join(' '));
    return r.valores;
  }

  /**
   * Los responsables con su vínculo al padrón:
   *   - con `trabajador_id`: tiene que existir; el nombre se toma del padrón;
   *   - sin él: si el nombre es exactamente el de una sola persona del padrón,
   *     se vincula; si no, queda como texto libre.
   */
  async resolverResponsables(
    lista: readonly ResponsableDto[] = [],
  ): Promise<ResponsableGuardado[]> {
    const limpios = limpiarResponsables(lista);
    const ids = limpios
      .map((r) => r.trabajador_id)
      .filter((id): id is string => !!id);
    // También los dados de baja: una persona que dejó la empresa sigue siendo
    // la responsable registrada hasta que alguien la cambie, y eso no debe
    // trabar la edición del equipo.
    const conId = ids.length
      ? await this.trabajadorModel
          .find({ _id: { $in: ids } })
          .setOptions({ [INCLUIR_DADOS_DE_BAJA]: true })
          .select('nomina')
          .lean<{ _id: Types.ObjectId; nomina: string }[]>()
          .exec()
      : [];
    const porId = new Map(conId.map((t) => [String(t._id), t]));
    const faltan = ids.filter((id) => !porId.has(id));
    if (faltan.length) {
      throw new BadRequestException(
        'Uno de los responsables no existe en el padrón. Vuelva a elegirlo.',
      );
    }

    const sinId = limpios.filter((r) => !r.trabajador_id);
    const padron = sinId.length
      ? await this.trabajadorModel
          .find()
          .select('nomina')
          .lean<{ _id: Types.ObjectId; nomina: string }[]>()
          .exec()
      : [];
    const porNombre = new Map<
      string,
      { _id: Types.ObjectId; nomina: string }[]
    >();
    for (const t of padron) {
      const k = claveDeNombre(t.nomina ?? '');
      porNombre.set(k, [...(porNombre.get(k) ?? []), t]);
    }

    const resueltos = limpios.map((r): ResponsableGuardado => {
      if (r.trabajador_id) {
        const t = porId.get(r.trabajador_id)!;
        return { trabajador_id: t._id, nombre: t.nomina };
      }
      const iguales = porNombre.get(claveDeNombre(r.nombre)) ?? [];
      return iguales.length === 1
        ? { trabajador_id: iguales[0]._id, nombre: iguales[0].nomina }
        : { nombre: r.nombre };
    });
    // Dos entradas pueden resultar la misma persona después de vincularlas.
    return limpiarResponsables(
      resueltos.map((r) => ({
        nombre: r.nombre,
        trabajador_id: r.trabajador_id ? String(r.trabajador_id) : undefined,
      })),
    ).map((r) => ({
      nombre: r.nombre,
      ...(r.trabajador_id && {
        trabajador_id: new Types.ObjectId(r.trabajador_id),
      }),
    }));
  }

  /**
   * Comprueba que el ámbito traiga la referencia que le corresponde.
   *
   * El código ya no se valida por duplicado: en el inventario de SPCC hay
   * pares de equipos físicamente distintos con el mismo ID interno. La
   * identidad de la unidad es `rfid`, y su unicidad la garantiza el índice.
   */
  private resolverAmbito(dto: CreateEquipoDto): Record<string, unknown> {
    const ambito = dto.ambito ?? AmbitoEquipo.AREA;

    const requerido: Record<AmbitoEquipo, keyof CreateEquipoDto> = {
      [AmbitoEquipo.AREA]: 'area_id',
      [AmbitoEquipo.SUPERINTENDENCIA]: 'superintendencia_id',
      [AmbitoEquipo.GERENCIA]: 'gerencia_id',
    };

    const campo = requerido[ambito];
    const valor = dto[campo] as string | undefined;
    if (!valor) {
      throw new BadRequestException(
        `Con ámbito '${ambito}' hace falta '${campo}'.`,
      );
    }

    // Solo se guarda la referencia del ámbito elegido: dejar las otras
    // pobladas haría que el equipo pareciera pertenecer a dos niveles.
    return { ambito, [campo]: new Types.ObjectId(valor) };
  }

  async create(createDto: CreateEquipoDto, usuario?: string): Promise<Equipo> {
    const codigoClean = createDto.codigo.trim();

    if (createDto.rfid) {
      const exists = await this.equipoModel
        .findOne({ rfid: createDto.rfid.trim() })
        .exec();
      if (exists) {
        throw new ConflictException(
          `El RFID '${createDto.rfid}' ya está registrado en el equipo '${exists.codigo}'`,
        );
      }
    }

    const especificaciones = await this.revisarEspecificaciones(
      createDto.tipo_equipo,
      createDto.especificaciones,
    );
    const responsables = await this.resolverResponsables(
      createDto.responsables,
    );
    const created = new this.equipoModel({
      ...createDto,
      especificaciones,
      responsables: responsables.length ? responsables : undefined,
      codigo: codigoClean,
      ...this.resolverAmbito(createDto),
      ubicacion_id: new Types.ObjectId(createDto.ubicacion_id),
      clasificacion_id: new Types.ObjectId(createDto.clasificacion_id),
      creadoPor: usuario,
      actualizadoPor: usuario,
    });

    return await created.save();
  }

  async findAll(): Promise<Equipo[]> {
    return this.equipoModel
      .find()
      .populate(POBLAR_AREA)
      .populate('superintendencia_id')
      .populate('gerencia_id')
      .populate('ubicacion_id')
      .populate('clasificacion_id')
      .exec();
  }

  /**
   * Trae varios equipos por id, ya poblados — mismo `populate` que
   * `findAll()`/`findOne()`, pero acotado a la selección que el usuario ya
   * filtró en pantalla (área/ubicación/búsqueda), para exportaciones en
   * lote. La baja lógica sigue excluyendo inactivos igual que en cualquier
   * otra consulta: el plugin actúa sobre `find()` sin que haga falta nada
   * especial acá.
   */
  async findByIds(ids: string[]): Promise<Equipo[]> {
    return this.equipoModel
      .find({ _id: { $in: ids } })
      .populate(POBLAR_AREA)
      .populate('superintendencia_id')
      .populate('gerencia_id')
      .populate('ubicacion_id')
      .populate('clasificacion_id')
      .exec();
  }

  async findOne(id: string): Promise<Equipo> {
    const item = await this.equipoModel
      .findById(id)
      .populate(POBLAR_AREA)
      .populate('superintendencia_id')
      .populate('gerencia_id')
      .populate('ubicacion_id')
      .populate('clasificacion_id')
      .exec();

    if (!item) {
      throw new NotFoundException(`Equipo con ID ${id} no encontrado`);
    }
    return item;
  }

  async update(
    id: string,
    updateDto: UpdateEquipoDto,
    usuario?: string,
  ): Promise<Equipo> {
    const existing = await this.equipoModel.findById(id).exec();
    if (!existing) {
      throw new NotFoundException(`Equipo con ID ${id} no encontrado`);
    }

    if (updateDto.codigo) {
      // El código dejó de ser único a propósito: hay equipos distintos con el
      // mismo ID interno. La unicidad la lleva `rfid`.
      updateDto.codigo = updateDto.codigo.trim();
    }

    if (updateDto.rfid) {
      const exists = await this.equipoModel
        .findOne({ rfid: updateDto.rfid.trim(), _id: { $ne: id } })
        .exec();
      if (exists) {
        throw new ConflictException(
          `El RFID '${updateDto.rfid}' ya está registrado en el equipo '${exists.codigo}'`,
        );
      }
    }

    const { responsables: responsablesDto, ...resto } = updateDto;
    const updateObj: Record<string, unknown> = { ...resto };

    // Cambiar de tipo o de características vuelve a revisar contra el tipo.
    // Lo que no cambió no se revisa: un dato viejo no traba la edición.
    const tipoEquipo = updateDto.tipo_equipo || existing.tipo_equipo;
    if (updateDto.especificaciones || updateDto.tipo_equipo) {
      const anteriores = (existing.especificaciones ?? {}) as Record<
        string,
        unknown
      >;
      updateObj.especificaciones = await this.revisarEspecificaciones(
        tipoEquipo,
        updateDto.especificaciones ?? anteriores,
        tipoEquipo === existing.tipo_equipo ? anteriores : undefined,
      );
    }

    if (responsablesDto !== undefined) {
      updateObj.responsables = await this.resolverResponsables(responsablesDto);
    }
    if (updateDto.area_id)
      updateObj.area_id = new Types.ObjectId(updateDto.area_id);
    if (updateDto.ubicacion_id)
      updateObj.ubicacion_id = new Types.ObjectId(updateDto.ubicacion_id);
    if (updateDto.clasificacion_id)
      updateObj.clasificacion_id = new Types.ObjectId(
        updateDto.clasificacion_id,
      );
    if (usuario) updateObj.actualizadoPor = usuario;
    // Un cambio de estado a mano manda sobre el del control inteligente.
    if (updateDto.estado !== undefined && updateDto.estado !== existing.estado)
      updateObj.inoperativo_por_inspeccion = null;

    const updated = await this.equipoModel
      .findByIdAndUpdate(id, updateObj, { new: true })
      .populate(POBLAR_AREA)
      .populate('superintendencia_id')
      .populate('gerencia_id')
      .populate('ubicacion_id')
      .populate('clasificacion_id')
      .exec();

    if (!updated) {
      throw new NotFoundException(`Equipo con ID ${id} no encontrado`);
    }

    return updated;
  }

  /**
   * Da de baja el registro; no lo borra.
   *
   * Devuelve el documento porque el interceptor de auditoria archiva lo que
   * devuelven los `DELETE`. Un `null` significa que no existe o que ya estaba
   * de baja: desde fuera las dos cosas son un 404.
   */
  async remove(id: string, usuario: string) {
    const result = await this.equipoModel
      .findByIdAndUpdate(id, marcarDadoDeBaja(usuario), { new: true })
      .exec();
    if (!result) {
      throw new NotFoundException(`Equipo con ID ${id} no encontrado`);
    }
    return result;
  }

  /** Devuelve al uso un registro dado de baja. */
  async restaurar(id: string) {
    const result = await this.equipoModel
      .findOneAndUpdate({ _id: id, activo: false }, marcarRestaurado(), {
        new: true,
      })
      .exec();
    if (!result) {
      throw new NotFoundException(
        'No encontrado o no estaba dado de baja: ' + id,
      );
    }
    return result;
  }
}
