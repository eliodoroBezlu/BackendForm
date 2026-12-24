import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

/** Los ajustes de la inspección de herramientas. Hay un solo documento. */
@Schema({ collection: 'ajustes_inspeccion', timestamps: true })
export class AjusteInspeccion extends Document {
  @Prop({ required: true, unique: true, default: 'herramientas' })
  clave: string;

  /** Si se pregunta la frecuencia al inspeccionar una herramienta sin definir. */
  @Prop({ required: true, default: false })
  preguntarFrecuencia: boolean;

  @Prop()
  actualizadoPor?: string;
}

export const AjusteInspeccionSchema =
  SchemaFactory.createForClass(AjusteInspeccion);
