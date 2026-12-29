import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { TextoEditable } from './schemas/texto-editable.schema';
import type { GuardarTextosDto } from './dto/guardar-textos.dto';
import {
  limpiarTexto,
  MAXIMO_HISTORIAL,
  problemaDelTexto,
  TEXTOS_EDITABLES,
} from './domain/textos';

@Injectable()
export class TextosEditablesService {
  constructor(
    @InjectModel(TextoEditable.name)
    private readonly textos: Model<TextoEditable>,
  ) {}

  /** Los textos cambiados, por clave. Los demás muestran el original. */
  async vigentes(): Promise<Record<string, string>> {
    const guardados = await this.textos
      .find({ texto: { $ne: null } })
      .select('clave texto')
      .lean<Pick<TextoEditable, 'clave' | 'texto'>[]>()
      .exec();
    return Object.fromEntries(
      guardados.flatMap(({ clave, texto }) =>
        texto && TEXTOS_EDITABLES.has(clave) ? [[clave, texto]] : [],
      ),
    );
  }

  /** Para la pantalla de configuración: cada uno con sus cambios anteriores. */
  async conHistorial() {
    const guardados = await this.textos
      .find({})
      .select('-_id clave texto historial')
      .lean<Pick<TextoEditable, 'clave' | 'texto' | 'historial'>[]>()
      .exec();
    return guardados.filter((t) => TEXTOS_EDITABLES.has(t.clave));
  }

  /** Guarda todos o ninguno: si uno no vale, no se cambia nada. */
  async guardar({ cambios }: GuardarTextosDto, usuario: string) {
    const nuevos = cambios.map(({ clave, texto }) => ({
      clave,
      texto: limpiarTexto(texto),
    }));
    for (const { clave, texto } of nuevos) {
      const problema = problemaDelTexto(clave, texto);
      if (problema) throw new BadRequestException(problema);
    }

    const actuales = new Map(
      (await this.conHistorial()).map((t) => [t.clave, t.texto]),
    );
    const fecha = new Date();
    const operaciones = nuevos.flatMap(({ clave, texto }) => {
      const antes = actuales.get(clave) ?? null;
      const ahora = texto || null;
      if (antes === ahora) return [];
      return [
        {
          updateOne: {
            filter: { clave },
            update: {
              $set: { texto: ahora },
              $push: {
                historial: {
                  $each: [{ antes, usuario, fecha }],
                  $position: 0,
                  $slice: MAXIMO_HISTORIAL,
                },
              },
            },
            upsert: true,
          },
        },
      ];
    });
    if (operaciones.length > 0) await this.textos.bulkWrite(operaciones);
    return this.conHistorial();
  }
}
