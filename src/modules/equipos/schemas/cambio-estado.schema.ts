import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

/** Quién decidió el cambio: una persona, una inspección o la carga del Excel. */
export const ORIGENES_DE_CAMBIO = ['persona', 'inspeccion', 'excel'] as const;
export type OrigenDeCambio = (typeof ORIGENES_DE_CAMBIO)[number];

/**
 * Un cambio de estado de un equipo, con su porqué. Solo se agregan: el
 * historial no se edita ni se borra.
 */
@Schema({
  collection: 'equipos_cambios_estado',
  timestamps: { createdAt: 'fecha', updatedAt: false },
})
export class CambioEstado extends Document {
  @Prop({ required: true, type: Types.ObjectId })
  equipo_id: Types.ObjectId;

  @Prop({ required: true })
  codigo: string;

  @Prop({ required: true })
  antes: string;

  @Prop({ required: true })
  despues: string;

  @Prop({ required: true })
  motivo: string;

  @Prop()
  detalle?: string;

  @Prop({ required: true, type: String, enum: ORIGENES_DE_CAMBIO })
  origen: OrigenDeCambio;

  @Prop({ required: true })
  usuario: string;

  @Prop({ type: Types.ObjectId })
  inspeccion_id?: Types.ObjectId;

  fecha: Date;
}

export const CambioEstadoSchema = SchemaFactory.createForClass(CambioEstado);
CambioEstadoSchema.index({ equipo_id: 1, fecha: -1 });
