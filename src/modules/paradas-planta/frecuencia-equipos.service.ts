import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Equipo } from '../equipos/schemas/equipo.schema';
import { claseDeEstado } from '../equipos/domain/estado-equipo';
import { TemplateHerraEquiposService } from '../template-herra-equipos/template-herra-equipos.service';
import { AjusteInspeccion } from './schemas/ajuste-inspeccion.schema';
import type { RespuestaFrecuenciaDto } from './dto/frecuencia-equipos.dto';

const CLAVE = 'herramientas';
const SIN_DEFINIR = { frecuencia_inspeccion: { $in: [null, ''] } };

export interface ResumenFrecuencia {
  preguntarFrecuencia: boolean;
  total: number;
  cotidiano: number;
  paradaDePlanta: number;
  sinDefinir: number;
}

/**
 * La pregunta única «¿cada cuánto se inspecciona esta herramienta?»: si está
 * encendida, las respuestas y cuántas faltan.
 */
@Injectable()
export class FrecuenciaEquiposService {
  constructor(
    @InjectModel(AjusteInspeccion.name)
    private readonly ajustes: Model<AjusteInspeccion>,
    @InjectModel(Equipo.name)
    private readonly equipos: Model<Equipo>,
    private readonly plantillas: TemplateHerraEquiposService,
  ) {}

  async ajuste(): Promise<{ preguntarFrecuencia: boolean }> {
    const doc = await this.ajustes
      .findOne({ clave: CLAVE })
      .lean<{ preguntarFrecuencia?: boolean }>()
      .exec();
    return { preguntarFrecuencia: doc?.preguntarFrecuencia === true };
  }

  async cambiarAjuste(preguntarFrecuencia: boolean, usuario: string) {
    await this.ajustes
      .updateOne(
        { clave: CLAVE },
        { $set: { preguntarFrecuencia, actualizadoPor: usuario } },
        { upsert: true },
      )
      .exec();
    return this.resumen();
  }

  /**
   * Las herramientas a las que alcanza la pregunta: las de los tipos que
   * ofrecen las plantillas vigentes, sin las dadas de baja.
   */
  async resumen(): Promise<ResumenFrecuencia> {
    const [{ preguntarFrecuencia }, plantillas] = await Promise.all([
      this.ajuste(),
      this.plantillas.findAll(),
    ]);
    const tipos = [
      ...new Set(
        plantillas
          .filter((p) => !p.controlDeUsos?.activo)
          .flatMap((p) => p.tiposEquipo ?? []),
      ),
    ];
    const equipos = await this.equipos
      .find({ tipo_equipo: { $in: tipos } })
      .select('estado frecuencia_inspeccion')
      .lean<{ estado?: string; frecuencia_inspeccion?: string }[]>()
      .exec();
    const resumen: ResumenFrecuencia = {
      preguntarFrecuencia,
      total: 0,
      cotidiano: 0,
      paradaDePlanta: 0,
      sinDefinir: 0,
    };
    for (const e of equipos) {
      const clase = claseDeEstado(e.estado);
      if (clase === 'de-baja') continue;
      resumen.total++;
      if (
        clase === 'parada-de-planta' ||
        e.frecuencia_inspeccion === 'parada-de-planta'
      )
        resumen.paradaDePlanta++;
      else if (e.frecuencia_inspeccion === 'cotidiano') resumen.cotidiano++;
      else resumen.sinDefinir++;
    }
    return resumen;
  }

  /**
   * Guarda la respuesta del inspector. Solo mientras la pregunta está
   * encendida y solo si la herramienta no la tenía: después la cambia un
   * administrador desde el inventario.
   */
  async definir(respuestas: RespuestaFrecuenciaDto[], usuario: string) {
    if (!(await this.ajuste()).preguntarFrecuencia)
      throw new ForbiddenException(
        'La pregunta de frecuencia de inspección está apagada',
      );
    let guardadas = 0;
    for (const r of respuestas) {
      const res = await this.equipos
        .updateOne(
          { _id: new Types.ObjectId(r.equipoId), ...SIN_DEFINIR },
          {
            $set: {
              frecuencia_inspeccion: r.frecuencia,
              frecuencia_definida_por: usuario,
            },
          },
        )
        .exec();
      guardadas += res.modifiedCount;
    }
    return { guardadas };
  }
}
