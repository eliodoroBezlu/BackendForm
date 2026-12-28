import { randomBytes } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as QRCode from 'qrcode';
import { marcarDadoDeBaja } from '../../common/baja-logica/baja-logica.plugin';
import { Pgr } from '../pgr/schemas/pgr.schema';
import { Charla, type MaterialCharla } from './schemas/charla.schema';
import {
  MetaCharlas,
  type CharlaProgramada,
} from './schemas/meta-charlas.schema';
import { problemaDelMaterial } from './domain/material';
import { sinTildes } from '../../common/utils/sin-tildes.util';
import { areaJunta, nombresGuardados } from '../area/domain/areas-juntas';
import type { TipoConCatalogo } from './domain/tipos';
import type {
  ActualizarCharlaDto,
  CrearCharlaDto,
  GuardarMetaDto,
  MaterialDto,
} from './dto/charlas.dto';

/** Lo que carga gestión: charlas y hojas, su material y las metas por mes. */
@Injectable()
export class CharlasCatalogoService {
  constructor(
    @InjectModel(Charla.name) private readonly charlas: Model<Charla>,
    @InjectModel(MetaCharlas.name) private readonly metas: Model<MetaCharlas>,
    @InjectModel(Pgr.name) private readonly pgrs: Model<Pgr>,
  ) {}

  listar(tipo?: TipoConCatalogo) {
    return this.charlas
      .find(tipo ? { tipo } : {})
      .sort({ titulo: 1 })
      .lean<Charla[]>()
      .exec();
  }

  async obtener(id: string): Promise<Charla> {
    const charla = await this.charlas.findById(id).lean<Charla>().exec();
    if (!charla) throw new NotFoundException('Charla no encontrada');
    return charla;
  }

  async crear(dto: CrearCharlaDto, usuario: string) {
    const titulo = dto.titulo.trim();
    const repetida = (await this.listar(dto.tipo)).some(
      (c) => sinTildes(c.titulo) === sinTildes(titulo),
    );
    if (repetida)
      throw new ConflictException(`«${titulo}» ya está en la lista.`);
    return this.charlas.create({
      tipo: dto.tipo,
      titulo,
      detalle: dto.detalle?.trim() || undefined,
      pgrId: dto.pgrId,
      actividadId: dto.actividadId,
      material: dto.material ? this.material(dto.material) : undefined,
      codigo: randomBytes(6).toString('hex'),
      creadoPor: usuario,
    });
  }

  async actualizar(id: string, dto: ActualizarCharlaDto) {
    const cambios: Record<string, unknown> = {};
    if (dto.titulo) cambios.titulo = dto.titulo.trim();
    if (dto.detalle !== undefined) cambios.detalle = dto.detalle.trim();
    if (dto.material) cambios.material = this.material(dto.material);
    const charla = await this.charlas
      .findByIdAndUpdate(id, { $set: cambios }, { new: true })
      .lean<Charla>()
      .exec();
    if (!charla) throw new NotFoundException('Charla no encontrada');
    return charla;
  }

  async darDeBaja(id: string, usuario: string) {
    const charla = await this.charlas
      .findByIdAndUpdate(id, { $set: marcarDadoDeBaja(usuario) })
      .lean()
      .exec();
    if (!charla) throw new NotFoundException('Charla no encontrada');
    return { ok: true };
  }

  /** El material de una charla por el código del QR, aunque esté dada de baja. */
  async materialPorCodigo(codigo: string) {
    const charla = await this.charlas
      .findOne({ codigo })
      .setOptions({ incluirDadosDeBaja: true })
      .lean<Charla>()
      .exec();
    return charla ? { titulo: charla.titulo, material: charla.material } : null;
  }

  /** QR de la charla. `origen` es la dirección del sistema que ve el usuario. */
  async qr(id: string, origen: string): Promise<Buffer> {
    const { codigo } = await this.obtener(id);
    return QRCode.toBuffer(direccionDelMaterial(origen, codigo), {
      width: 480,
      margin: 1,
    });
  }

  /** Actividades de los PGR aprobados de una gestión, para traerlas. */
  async actividadesDelPgr(anio: number, texto?: string) {
    const pgrs = await this.pgrs
      .find({ gestion: String(anio), estado: 'APROBADO' })
      .select(
        'codigoAutogenerado superintendencia actividades._id actividades.descripcion actividades.areas',
      )
      .lean<Pgr[]>()
      .exec();
    const buscado = sinTildes(texto ?? '');
    return pgrs
      .flatMap((p) =>
        (p.actividades ?? []).map((a) => ({
          pgrId: String((p as { _id?: unknown })._id),
          pgr: p.codigoAutogenerado,
          superintendencia: p.superintendencia,
          actividadId: String((a as { _id?: unknown })._id),
          descripcion: a.descripcion,
          areas: a.areas ?? [],
        })),
      )
      .filter((a) => !buscado || sinTildes(a.descripcion).includes(buscado))
      .slice(0, 50);
  }

  // ── Metas ─────────────────────────────────────────────────────────────────

  /**
   * Las metas de un área, una por mes. Si da sus charlas junto con otra y antes
   * tenían metas separadas, vale la que se puso ya juntas o, sin esa, la última.
   */
  async metasDelAnio(area: string, anio: number): Promise<MetaCharlas[]> {
    const nombre = areaJunta(area);
    const guardadas = await this.metas
      .find({ area: { $in: nombresGuardados(area) }, anio })
      .sort({ updatedAt: 1 })
      .lean<MetaCharlas[]>()
      .exec();
    const porMes = new Map<number, MetaCharlas>();
    for (const m of guardadas)
      if (porMes.get(m.mes)?.area !== nombre) porMes.set(m.mes, m);
    return [...porMes.values()].map(
      (m) => ({ ...m, area: nombre }) as MetaCharlas,
    );
  }

  async meta(area: string, anio: number, mes: number) {
    const metas = await this.metasDelAnio(area, anio);
    return metas.find((m) => m.mes === mes) ?? null;
  }

  async guardarMeta(dto: GuardarMetaDto, usuario: string) {
    const ids = [...new Set(dto.pgr.map((c) => c.charlaId))];
    if (ids.length !== dto.pgr.length)
      throw new BadRequestException('Hay una charla repetida.');
    const validas = await this.charlas.countDocuments({
      _id: { $in: ids },
      tipo: 'pgr',
    });
    if (validas !== ids.length)
      throw new BadRequestException('Alguna charla ya no está disponible.');

    const programadas = await this.programadas(dto);
    const ultimo = dto.restoDelAnio ? 12 : dto.mes;
    const meses = Array.from(
      { length: ultimo - dto.mes + 1 },
      (_, i) => dto.mes + i,
    );
    await this.metas.bulkWrite(
      meses.map((mes) => ({
        updateOne: {
          filter: { area: areaJunta(dto.area), anio: dto.anio, mes },
          update: {
            $set: {
              pgr: dto.pgr,
              ...programadas,
              // Nunca menos que las programadas.
              hsdms: Math.max(
                dto.hsdms,
                programadas.hsdmsProgramadas?.length ?? 0,
              ),
              ambiente: Math.max(
                dto.ambiente,
                programadas.ambienteProgramadas?.length ?? 0,
              ),
              actualizadoPor: usuario,
            },
          },
          upsert: true,
        },
      })),
    );
    return { ok: true, meses: meses.length };
  }

  /** Las programadas que se mandaron, con el título de cada hoja. */
  private async programadas(dto: GuardarMetaDto): Promise<{
    hsdmsProgramadas?: CharlaProgramada[];
    ambienteProgramadas?: CharlaProgramada[];
  }> {
    const { hsdmsProgramadas: ids, ambienteProgramadas: temas } = dto;
    const claves = (temas ?? []).map(sinTildes);
    if (new Set(claves).size !== claves.length)
      throw new BadRequestException('Hay un tema ambiental repetido.');
    // También las retiradas: un mes ya programado se tiene que poder guardar.
    const hojas = ids?.length
      ? await this.charlas
          .find({ _id: { $in: ids }, tipo: 'hsdms' })
          .setOptions({ incluirDadosDeBaja: true })
          .select('titulo')
          .lean<{ _id: unknown; titulo: string }[]>()
          .exec()
      : [];
    const titulos = new Map(hojas.map((h) => [String(h._id), h.titulo]));
    if (ids?.some((id) => !titulos.has(id)))
      throw new BadRequestException('Alguna hoja ya no está disponible.');
    return {
      ...(ids && {
        hsdmsProgramadas: ids.map((charlaId) => ({
          charlaId,
          tema: titulos.get(charlaId) as string,
        })),
      }),
      ...(temas && {
        ambienteProgramadas: temas.map((tema) => ({ tema: tema.trim() })),
      }),
    };
  }

  private material(dto: MaterialDto): MaterialCharla {
    const problema = problemaDelMaterial(dto);
    if (problema) throw new BadRequestException(problema);
    return {
      modo: dto.modo,
      url: dto.url.trim(),
      nombre: dto.nombre?.trim() || undefined,
      peso: dto.peso,
      actualizadoEn: new Date(),
    };
  }
}

/** Dirección que abre el material. Es siempre la misma para una charla. */
export function direccionDelMaterial(origen: string, codigo: string): string {
  let base: URL;
  try {
    base = new URL(origen);
  } catch {
    throw new BadRequestException('Falta la dirección del sistema.');
  }
  if (!['http:', 'https:'].includes(base.protocol))
    throw new BadRequestException('La dirección del sistema no es válida.');
  return `${base.origin}/api/forms/charlas/material/${codigo}`;
}
