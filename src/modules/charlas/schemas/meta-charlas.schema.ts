import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

/** Una charla del PGR elegida para el mes y el grupo al que debe llegar. */
@Schema({ _id: false })
export class CharlaElegida {
  @Prop({ required: true })
  charlaId: string;

  /** Grupo del catálogo del PGR. Vacío = todo el personal del área. */
  @Prop()
  grupoId?: string;
}

export const CharlaElegidaSchema = SchemaFactory.createForClass(CharlaElegida);

/** Lo que un área debe dar en un mes. */
@Schema({ collection: 'charlas_metas', timestamps: true })
export class MetaCharlas extends Document {
  @Prop({ required: true, trim: true })
  area: string;

  @Prop({ required: true })
  anio: number;

  /** 1–12 */
  @Prop({ required: true, min: 1, max: 12 })
  mes: number;

  @Prop({ type: [CharlaElegidaSchema], default: [] })
  pgr: CharlaElegida[];

  @Prop({ required: true, default: 0, min: 0 })
  hsdms: number;

  @Prop({ required: true, default: 0, min: 0 })
  ambiente: number;

  @Prop()
  actualizadoPor?: string;
}

export const MetaCharlasSchema = SchemaFactory.createForClass(MetaCharlas);
MetaCharlasSchema.index({ area: 1, anio: 1, mes: 1 }, { unique: true });
