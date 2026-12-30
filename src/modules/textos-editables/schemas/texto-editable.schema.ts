import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

/** Lo que decía un texto antes de un cambio, y quién lo cambió. */
@Schema({ _id: false })
export class CambioDeTexto {
  /** `null`: mostraba el original. */
  @Prop({ type: String, default: null })
  antes: string | null;

  @Prop({ required: true })
  usuario: string;

  @Prop({ required: true })
  fecha: Date;
}
const CambioDeTextoSchema = SchemaFactory.createForClass(CambioDeTexto);

/** El reemplazo de un texto de la pantalla. Ver `domain/textos.ts`. */
@Schema({ collection: 'textos_editables', timestamps: true })
export class TextoEditable extends Document {
  @Prop({ required: true, unique: true })
  clave: string;

  /** `null`: se muestra el original. */
  @Prop({ type: String, default: null })
  texto: string | null;

  /** Del más nuevo al más viejo. */
  @Prop({ type: [CambioDeTextoSchema], default: [] })
  historial: CambioDeTexto[];
}

export const TextoEditableSchema = SchemaFactory.createForClass(TextoEditable);
