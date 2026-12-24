import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';
import { bajaLogica } from '../../../common/baja-logica/baja-logica.plugin';

/**
 * Trabajador de otra empresa que firmó alguna charla. Llena sus datos la primera
 * vez y después aparece con su carnet.
 *
 * Va aparte de `trabajadores` a propósito: esa colección es el espejo del padrón
 * del IAM y alimenta los grupos y buscadores del personal de la minera.
 */
@Schema({ collection: 'charlas_contratistas', timestamps: true })
export class Contratista extends Document {
  /** Normalizado: sin espacios ni puntos, en mayúsculas. */
  @Prop({ required: true, unique: true })
  ci: string;

  @Prop({ required: true, trim: true })
  nombre: string;

  @Prop({ required: true, trim: true })
  empresa: string;

  @Prop({ default: '', trim: true })
  gerencia: string;

  @Prop({ required: true, trim: true })
  cargo: string;

  @Prop({ default: true })
  activo: boolean;

  @Prop()
  creadoPor?: string;
}

export const ContratistaSchema = SchemaFactory.createForClass(Contratista);
ContratistaSchema.plugin(bajaLogica);
