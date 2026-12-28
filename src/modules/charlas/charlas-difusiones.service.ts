import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  FirmaService,
  type ContextoFirma,
} from '../../common/firma/firma.service';
import { MetodoFirma, type Firma } from '../../common/firma/firma.schema';
import { Difusion } from './schemas/difusion.schema';
import { Asistencia } from './schemas/asistencia.schema';
import { CharlasCatalogoService } from './charlas-catalogo.service';
import {
  CharlasPersonasService,
  type PersonaDeLaLista,
} from './charlas-personas.service';
import {
  compararMeses,
  diaEnBolivia,
  horaEnBolivia,
  mesDeDia,
} from './domain/fecha-bolivia';
import { sumaAlAlcance } from './domain/personas';
import { areaDeCharlas, nombresGuardados } from './domain/areas-juntas';
import type {
  CerrarDifusionDto,
  EmpezarDifusionDto,
  FirmarDto,
} from './dto/charlas.dto';

const CLAVE_DUPLICADA = 11000;

/** La lista de asistencia de una charla: empezarla, firmar, cerrar y anular. */
@Injectable()
export class CharlasDifusionesService {
  constructor(
    @InjectModel(Difusion.name) private readonly difusiones: Model<Difusion>,
    @InjectModel(Asistencia.name)
    private readonly asistencias: Model<Asistencia>,
    private readonly catalogo: CharlasCatalogoService,
    private readonly personas: CharlasPersonasService,
    private readonly firmas: FirmaService,
  ) {}

  async empezar(dto: EmpezarDifusionDto, usuario: string) {
    const ahora = new Date();
    const dia = diaEnBolivia(ahora);
    const mes = { anio: dto.anio, mes: dto.mes };
    if (compararMeses(mes, mesDeDia(dia)) > 0)
      throw new BadRequestException('No se puede registrar en un mes futuro.');

    const area = areaDeCharlas(dto.area);
    const { charlaId, tema } = await this.tema(dto);
    const organizador = dto.organizadorPersona
      ? await this.personas.porClave(dto.organizadorPersona)
      : undefined;
    const base = {
      tipo: dto.tipo,
      charlaId,
      tema,
      notas: dto.notas?.trim() || undefined,
      area,
      ...mes,
      dia,
      inicio: ahora,
      lugar: dto.lugar.trim(),
      organizador: organizador?.nombre ?? dto.organizador.trim(),
      organizadorPersona: organizador?.persona,
      creadoPor: usuario,
    };
    if (dto.tipo !== 'pgr') {
      // Se guarda cuántos eran ese día: el total no cambia si el área cambia.
      const { nombre, miembros } = await this.personas.grupo(area);
      return this.difusiones.create({
        ...base,
        grupoNombre: nombre,
        grupo: miembros,
      });
    }

    const meta = await this.catalogo.meta(area, dto.anio, dto.mes);
    const elegida = meta?.pgr.find((c) => c.charlaId === charlaId);
    if (!elegida)
      throw new BadRequestException(
        'Esa charla no está configurada para el área en ese mes.',
      );

    const deLaCharla = {
      tipo: 'pgr',
      charlaId,
      area: { $in: nombresGuardados(area) },
      ...mes,
    };
    const abierta = await this.difusiones
      .findOne({ ...deLaCharla, estado: 'abierta' })
      .exec();
    // Ya había una lista empezada (otra tablet, o se recargó la página): se
    // sigue en esa en vez de abrir una segunda a medias.
    if (abierta) return abierta;

    const [cerradas, grupo] = await Promise.all([
      this.difusiones.countDocuments({ ...deLaCharla, estado: 'cerrada' }),
      this.personas.grupo(area, elegida.grupoId),
    ]);
    return this.difusiones.create({
      ...base,
      vez: cerradas + 1,
      grupoNombre: grupo.nombre,
      grupo: grupo.miembros,
    });
  }

  async detalle(id: string) {
    const difusion = await this.buscar(id);
    const asistencias = await this.asistencias
      .find({ difusionId: difusion._id, vigente: true })
      .sort({ _id: 1 })
      .lean<Asistencia[]>()
      .exec();
    return { difusion, asistencias };
  }

  /**
   * La lista tal como se firma en la tablet: además de las firmas, quiénes
   * deben firmar (el grupo de la charla o, sin grupo, el personal del área) y el
   * código para abrir su material.
   */
  async paraFirmar(id: string) {
    const { difusion, asistencias } = await this.detalle(id);
    const [personal, charla] = await Promise.all([
      difusion.estado !== 'abierta'
        ? []
        : difusion.grupo.length
          ? this.personas.delPadronPorId(
              difusion.grupo.map((m) => m.trabajadorId),
            )
          : this.personas.personal(difusion.area),
      // Aunque ya no esté en el catálogo, la lista se tiene que poder ver.
      difusion.charlaId
        ? this.catalogo.obtener(difusion.charlaId).catch(() => null)
        : null,
    ]);
    return {
      difusion,
      asistencias,
      personal,
      codigoMaterial: charla?.material ? charla.codigo : undefined,
    };
  }

  async firmar(id: string, dto: FirmarDto, contexto: ContextoFirma) {
    const difusion = await this.abierta(id);
    if (!dto.persona && !dto.contratista)
      throw new BadRequestException('Falta indicar quién firma.');
    const persona = dto.contratista
      ? await this.personas.guardarContratista(
          dto.contratista,
          contexto.usuario,
        )
      : await this.personas.porClave(dto.persona as string);

    const previa = await this.asistencias
      .findOne({
        difusionId: difusion._id,
        persona: persona.persona,
        vigente: true,
      })
      .select('createdAt')
      .lean<{ createdAt: Date }>()
      .exec();
    if (previa) throw this.yaFirmo(persona.nombre, previa.createdAt);

    const firma = this.firmas.sellar(dto.firma, MetodoFirma.DIBUJADA, contexto);
    return this.anotar(difusion, persona, firma);
  }

  /** Pone a alguien en la lista con su firma ya sellada. */
  private async anotar(
    difusion: Difusion,
    persona: PersonaDeLaLista,
    firma: Firma,
  ) {
    try {
      const asistencia = await this.asistencias.create({
        difusionId: difusion._id,
        ...persona,
        cuenta: sumaAlAlcance(persona, difusion.grupo),
        firma,
      });
      await this.firmas.registrarAsiento(firma, {
        coleccion: 'charlas_asistencias',
        documentoId: String(asistencia._id),
        campo: 'firma',
      });
      return asistencia;
    } catch (e) {
      if ((e as { code?: number }).code === CLAVE_DUPLICADA)
        throw this.yaFirmo(persona.nombre, new Date());
      throw e;
    }
  }

  async quitar(
    id: string,
    asistenciaId: string,
    motivo: string,
    usuario: string,
  ) {
    const difusion = await this.abierta(id);
    const quitada = await this.asistencias
      .findOneAndUpdate(
        {
          _id: idValido(asistenciaId),
          difusionId: difusion._id,
          vigente: true,
        },
        {
          $set: {
            vigente: false,
            motivoQuitada: motivo.trim(),
            quitadaPor: usuario,
            quitadaEn: new Date(),
          },
        },
      )
      .lean()
      .exec();
    if (!quitada) throw new NotFoundException('Esa firma ya no está');
    return { ok: true };
  }

  async cerrar(id: string, dto: CerrarDifusionDto, contexto: ContextoFirma) {
    const difusion = await this.abierta(id);
    const firmaron = await this.asistencias.countDocuments({
      difusionId: difusion._id,
      vigente: true,
    });
    if (firmaron === 0)
      throw new BadRequestException(
        'La lista no tiene firmas. Si no se dio la charla, anúlela.',
      );

    const firma = await this.firmaDelOrganizador(difusion, dto, contexto);
    const cerrada = await this.difusiones
      .findOneAndUpdate(
        { _id: difusion._id, estado: 'abierta' },
        {
          $set: {
            estado: 'cerrada',
            fin: new Date(),
            tipoReunion: dto.tipoReunion,
            observaciones: dto.observaciones?.trim() || undefined,
            firmaOrganizador: firma,
            cerradaPor: contexto.usuario,
          },
        },
        { new: true },
      )
      .lean<Difusion>()
      .exec();
    if (!cerrada) throw new ConflictException('La lista ya estaba cerrada.');
    await this.firmas.registrarAsiento(firma, {
      coleccion: 'charlas_difusiones',
      documentoId: id,
      campo: 'firmaOrganizador',
    });
    return cerrada;
  }

  /**
   * El organizador firma una sola vez. Si ya firmó en la lista, vale esa firma;
   * si firma al cerrar, queda también como asistente.
   */
  private async firmaDelOrganizador(
    difusion: Difusion,
    dto: CerrarDifusionDto,
    contexto: ContextoFirma,
  ): Promise<Firma> {
    const { organizadorPersona } = difusion;
    const enLaLista = organizadorPersona
      ? await this.asistencias
          .findOne({
            difusionId: difusion._id,
            persona: organizadorPersona,
            vigente: true,
          })
          .select('firma')
          .lean<{ firma: Firma }>()
          .exec()
      : null;
    if (enLaLista) return enLaLista.firma;

    if (!dto.firma)
      throw new BadRequestException('Falta la firma del organizador.');
    const firma = this.firmas.sellar(dto.firma, MetodoFirma.DIBUJADA, contexto);
    if (organizadorPersona)
      await this.anotar(
        difusion,
        await this.personas.porClave(organizadorPersona),
        firma,
      );
    return firma;
  }

  /**
   * Anula una lista. No se borra: deja de contar y conserva el motivo. Una lista
   * sin firmas la descarta cualquiera que la abrió por error; con firmas hace
   * falta alguien con autoridad.
   */
  async anular(
    id: string,
    motivo: string,
    usuario: string,
    tieneAutoridad: boolean,
  ) {
    const difusion = await this.buscar(id);
    if (difusion.estado === 'anulada')
      throw new ConflictException('La lista ya estaba anulada.');
    if (!tieneAutoridad) {
      const firmas = await this.asistencias.countDocuments({
        difusionId: difusion._id,
        vigente: true,
      });
      if (firmas > 0 || difusion.estado === 'cerrada')
        throw new ForbiddenException(
          'Una lista con firmas solo la anula un supervisor.',
        );
    }
    await this.difusiones
      .updateOne(
        { _id: difusion._id },
        {
          $set: {
            estado: 'anulada',
            motivoAnulacion: motivo.trim(),
            anuladaPor: usuario,
          },
        },
      )
      .exec();
    return { ok: true };
  }

  // ── Interno ───────────────────────────────────────────────────────────────

  /** El tema: sale del catálogo, o lo escribió el facilitador. */
  private async tema(
    dto: EmpezarDifusionDto,
  ): Promise<{ charlaId?: string; tema: string }> {
    if (dto.tipo === 'ambiente' || dto.tipo === 'libre') {
      const tema = dto.tema?.trim();
      if (!tema) throw new BadRequestException('Escriba de qué hablaron.');
      return { tema };
    }
    if (!dto.charlaId) throw new BadRequestException('Elija la charla.');
    const charla = await this.catalogo.obtener(dto.charlaId);
    if (charla.tipo !== dto.tipo)
      throw new BadRequestException('La charla no es de ese tipo.');
    return { charlaId: dto.charlaId, tema: charla.titulo };
  }

  private async buscar(id: string): Promise<Difusion> {
    const difusion = await this.difusiones
      .findById(idValido(id))
      .lean<Difusion>()
      .exec();
    if (!difusion) throw new NotFoundException('Lista no encontrada');
    return difusion;
  }

  private async abierta(id: string): Promise<Difusion> {
    const difusion = await this.buscar(id);
    if (difusion.estado !== 'abierta')
      throw new ConflictException('La lista ya está cerrada.');
    return difusion;
  }

  private yaFirmo(nombre: string, cuando: Date) {
    return new ConflictException(
      `${nombre} ya firmó esta lista a las ${horaEnBolivia(cuando)}.`,
    );
  }
}

function idValido(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id))
    throw new NotFoundException('Lista no encontrada');
  return new Types.ObjectId(id);
}
