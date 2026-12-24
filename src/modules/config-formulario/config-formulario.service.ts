import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleInit,
  Logger,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { CreateConfigFormularioDto } from './dto/create-config-formulario.dto';
import {
  ConfigFormulario,
  ConfigFormularioDocument,
} from './schemas/config-formulario.schema';
import { marcarDadoDeBaja } from '../../common/baja-logica/baja-logica.plugin';
import {
  Caracteristica,
  CambioDeCaracteristicasInvalido,
  caracteristicaDeCabecera,
  claveDesdeEtiqueta,
  fusionarCaracteristicas,
} from './domain/caracteristicas';
import { nombreDeTipo, resolverTipo } from './domain/tipos-equipo';

/** Lo que hizo el importador con un tipo: si lo creó y qué características agregó. */
export interface TipoAsegurado {
  tipo: ConfigFormulario;
  creado: boolean;
  nuevas: string[];
}

@Injectable()
export class ConfigFormularioService implements OnModuleInit {
  private readonly logger = new Logger(ConfigFormularioService.name);

  constructor(
    @InjectModel(ConfigFormulario.name)
    private readonly configModel: Model<ConfigFormularioDocument>,
  ) {}

  // Base vacía: siembra los tres tipos con los que nació el inventario.
  async onModuleInit() {
    try {
      const count = await this.configModel.countDocuments().exec();
      if (count > 0) return;
      this.logger.log('Sembrando tipos de equipo iniciales');
      await this.create({
        tipo_equipo: 'Escalera',
        nombre: 'Escalera',
        campos: [
          {
            label: 'Tipo de escalera',
            type: 'select',
            required: true,
            options: ['Tijera', 'Extensión', 'Recta', 'Plataforma'],
          },
          { label: 'Longitud', type: 'text' },
          { label: 'Carga máxima', type: 'text' },
        ],
      });
      await this.create({
        tipo_equipo: 'Amoladora',
        nombre: 'Amoladora',
        campos: [
          { label: 'Amperaje', type: 'text', unidad: 'A' },
          { label: 'Diámetro de disco', type: 'text', unidad: 'pulg' },
          { label: 'Potencia', type: 'text' },
          { label: 'Voltaje', type: 'text', unidad: 'V' },
          { label: 'RPMs', type: 'text' },
        ],
      });
      await this.create({
        tipo_equipo: 'Esmeril de banco',
        nombre: 'Esmeril de banco',
        campos: [
          { label: 'Voltaje', type: 'text', unidad: 'V' },
          { label: 'Amperaje', type: 'text', unidad: 'A' },
          { label: 'RPMs', type: 'text' },
          { label: 'Diámetro de discos', type: 'text' },
        ],
      });
    } catch (e) {
      this.logger.error(`Error sembrando tipos de equipo: ${e}`);
    }
  }

  private fusionar(
    guardadas: readonly Caracteristica[],
    enviadas: readonly Caracteristica[],
  ): Caracteristica[] {
    try {
      return fusionarCaracteristicas(guardadas, enviadas);
    } catch (e) {
      if (e instanceof CambioDeCaracteristicasInvalido) {
        throw new BadRequestException(e.message);
      }
      throw e;
    }
  }

  async create(dto: CreateConfigFormularioDto): Promise<ConfigFormulario> {
    const clave = dto.tipo_equipo.trim();
    const exists = await this.configModel
      .findOne({ tipo_equipo: clave })
      .exec();
    if (exists) {
      throw new ConflictException(`El tipo de equipo '${clave}' ya existe`);
    }
    // Un nombre que ya usa otro tipo (o un nombre viejo de otro) crearía dos
    // tipos para la misma herramienta: «Taladro» y «TALADRO».
    const parecido = resolverTipo(await this.findAll(), dto.nombre || clave);
    if (parecido) {
      throw new ConflictException(
        `Ya existe el tipo '${nombreDeTipo(parecido)}' con ese nombre.`,
      );
    }
    const created = new this.configModel({
      tipo_equipo: clave,
      nombre: dto.nombre?.trim() || clave,
      descripcion: dto.descripcion?.trim() || undefined,
      alias: [],
      version: 1,
      campos: this.fusionar([], (dto.campos ?? []) as Caracteristica[]),
    });
    return await created.save();
  }

  /** Activos, ordenados por el nombre que se ve. */
  async findAll(): Promise<ConfigFormulario[]> {
    const tipos = await this.configModel.find().exec();
    return tipos.sort((a, b) =>
      nombreDeTipo(a).localeCompare(nombreDeTipo(b), 'es'),
    );
  }

  /** Por su clave exacta. */
  async findOne(tipoEquipo: string): Promise<ConfigFormulario> {
    const config = await this.configModel
      .findOne({ tipo_equipo: tipoEquipo })
      .exec();
    if (!config) {
      throw new NotFoundException(
        `El tipo de equipo '${tipoEquipo}' no existe en el catálogo`,
      );
    }
    return config;
  }

  /** Por su clave, su nombre o un nombre anterior. */
  async buscar(texto: string): Promise<ConfigFormulario | undefined> {
    return resolverTipo(await this.findAll(), texto);
  }

  /**
   * Cambia nombre, descripción y características. La clave del tipo no
   * cambia aunque venga otra; las características guardadas que no vienen
   * quedan obsoletas (ver `domain/caracteristicas.ts`).
   */
  async update(
    tipoEquipo: string,
    dto: CreateConfigFormularioDto,
  ): Promise<ConfigFormulario> {
    const config = await this.findOne(tipoEquipo);
    const nombre = dto.nombre?.trim();
    if (nombre && nombre !== config.nombre) {
      const otro = resolverTipo(
        (await this.findAll()).filter((t) => t.tipo_equipo !== tipoEquipo),
        nombre,
      );
      if (otro) {
        throw new ConflictException(
          `Ya existe el tipo '${nombreDeTipo(otro)}' con ese nombre.`,
        );
      }
    }
    const campos = this.fusionar(
      (config.campos ?? []) as Caracteristica[],
      (dto.campos ?? []) as Caracteristica[],
    );
    const actualizado = await this.configModel
      .findOneAndUpdate(
        { tipo_equipo: tipoEquipo },
        {
          $set: {
            nombre: nombre || config.nombre || tipoEquipo,
            descripcion: dto.descripcion?.trim() || undefined,
            campos,
            version: (config.version ?? 1) + 1,
          },
        },
        { new: true },
      )
      .exec();
    if (!actualizado) {
      throw new NotFoundException(
        `El tipo de equipo '${tipoEquipo}' no existe en el catálogo`,
      );
    }
    return actualizado;
  }

  /**
   * Para el importador: el tipo que nombra la hoja (por clave, nombre o
   * alias). Si no existe lo crea, y si la hoja trae columnas que el tipo no
   * pide, las agrega como características de texto. Así el catálogo sigue
   * siendo el registro de todo lo que se guarda en `especificaciones`.
   */
  async asegurarTipo(
    texto: string,
    columnas: readonly string[],
  ): Promise<TipoAsegurado> {
    const existente = await this.buscar(texto);
    const guardadas = (existente?.campos ?? []) as Caracteristica[];
    const nuevas = columnas
      .map((c) => c.trim())
      .filter(Boolean)
      .filter((c) => !caracteristicaDeCabecera(guardadas, c))
      .filter(
        (c, i, todas) =>
          todas.findIndex(
            (o) => claveDesdeEtiqueta(o) === claveDesdeEtiqueta(c),
          ) === i,
      );

    if (!existente) {
      const tipo = await this.create({
        tipo_equipo: texto.trim(),
        nombre: texto.trim(),
        campos: nuevas.map((label) => ({ label, type: 'text' })),
      });
      return { tipo, creado: true, nuevas };
    }
    if (nuevas.length === 0) {
      return { tipo: existente, creado: false, nuevas };
    }
    // Se agregan al final, conservando lo que ya estaba (vigente u obsoleto).
    const tipo = await this.update(existente.tipo_equipo, {
      tipo_equipo: existente.tipo_equipo,
      nombre: existente.nombre,
      descripcion: existente.descripcion,
      campos: [
        ...guardadas,
        ...nuevas.map((label) => ({ label, type: 'text' })),
      ],
    });
    return { tipo, creado: false, nuevas };
  }

  /**
   * Da de baja la configuracion; no la borra.
   *
   * Explica como se llenaron los formularios de ese tipo de equipo:
   * quitarla impide entender los que ya se llenaron con ella.
   */
  async remove(tipoEquipo: string, usuario: string) {
    const result = await this.configModel
      .findOneAndUpdate(
        { tipo_equipo: tipoEquipo },
        marcarDadoDeBaja(usuario),
        { new: true },
      )
      .exec();
    if (!result) {
      throw new NotFoundException(
        `El tipo de equipo '${tipoEquipo}' no existe en el catálogo`,
      );
    }
    return result;
  }
}
