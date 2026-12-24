import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';
import { Firma, FirmaSchema } from '../../../common/firma/firma.schema';
import {
  TIPOS_CHARLA,
  TIPOS_REUNION,
  type EstadoDifusion,
  type TipoCharla,
  type TipoReunion,
} from '../domain/tipos';

/** Una persona a la que la charla debía llegar. */
@Schema({ _id: false })
export class MiembroDelGrupo {
  @Prop({ required: true })
  trabajadorId: string;

  @Prop({ required: true })
  nombre: string;
}

export const MiembroDelGrupoSchema =
  SchemaFactory.createForClass(MiembroDelGrupo);

/**
 * Una charla dada: su lista de asistencia 1.01.P02.F03, sin las firmas, que
 * viven aparte porque son imágenes.
 *
 * El título y el grupo se **copian** al empezar: si mañana cambia el catálogo o
 * alguien pasa a otra área, la lista ya cerrada sigue diciendo lo mismo.
 */
@Schema({ collection: 'charlas_difusiones', timestamps: true })
export class Difusion extends Document {
  @Prop({ required: true, type: String, enum: TIPOS_CHARLA })
  tipo: TipoCharla;

  /** Solo en `pgr` y `hsdms`. */
  @Prop({ index: true })
  charlaId?: string;

  @Prop({ required: true, trim: true })
  tema: string;

  @Prop({ trim: true })
  notas?: string;

  @Prop({ required: true, trim: true })
  area: string;

  /** Mes al que cuenta, que puede ser anterior al día en que se dio. */
  @Prop({ required: true })
  anio: number;

  @Prop({ required: true, min: 1, max: 12 })
  mes: number;

  /** Día en que se dio, `AAAA-MM-DD` en Bolivia. */
  @Prop({ required: true })
  dia: string;

  @Prop({ required: true })
  inicio: Date;

  @Prop()
  fin?: Date;

  @Prop({ required: true, trim: true })
  lugar: string;

  @Prop({ required: true, trim: true })
  organizador: string;

  /**
   * Quién es el organizador (`t:<id>` o `c:<id>`), si se lo eligió del padrón.
   * Con esto firma una sola vez: la misma firma vale como asistente. Sin esto
   * (alguien de afuera, escrito a mano) solo firma al cerrar.
   */
  @Prop()
  organizadorPersona?: string;

  /** 1ª, 2ª… difusión de la misma charla del PGR en el mes. */
  @Prop()
  vez?: number;

  @Prop({ default: '' })
  grupoNombre: string;

  @Prop({ type: [MiembroDelGrupoSchema], default: [] })
  grupo: MiembroDelGrupo[];

  @Prop({ type: String, enum: TIPOS_REUNION, default: 'informativa' })
  tipoReunion: TipoReunion;

  @Prop({ trim: true })
  observaciones?: string;

  @Prop({ type: FirmaSchema })
  firmaOrganizador?: Firma;

  @Prop({
    required: true,
    type: String,
    enum: ['abierta', 'cerrada', 'anulada'],
    default: 'abierta',
  })
  estado: EstadoDifusion;

  @Prop({ trim: true })
  motivoAnulacion?: string;

  @Prop()
  anuladaPor?: string;

  @Prop({ required: true })
  creadoPor: string;

  @Prop()
  cerradaPor?: string;
}

export const DifusionSchema = SchemaFactory.createForClass(Difusion);
DifusionSchema.index({ area: 1, anio: 1, mes: 1, estado: 1 });
