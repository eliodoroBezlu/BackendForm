import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ParadaPlanta } from './schemas/parada-planta.schema';
import { CrearParadaPlantaDto } from './dto/crear-parada-planta.dto';
import { mesEnBolivia, type MesDelAño } from './domain/mes-de-parada';

const CLAVE_DUPLICADA = 11000;

@Injectable()
export class ParadasPlantaService {
  constructor(
    @InjectModel(ParadaPlanta.name)
    private readonly modelo: Model<ParadaPlanta>,
  ) {}

  /** Los meses de parada en orden cronológico; solo los de un año si se pide. */
  async listar(anio?: number) {
    return this.modelo
      .find(anio ? { anio } : {})
      .sort({ anio: 1, mes: 1 })
      .lean()
      .exec();
  }

  async crear(dto: CrearParadaPlantaDto, usuario: string) {
    try {
      return await this.modelo.create({
        anio: dto.anio,
        mes: dto.mes,
        nota: dto.nota?.trim() || undefined,
        creadoPor: usuario,
      });
    } catch (e) {
      if ((e as { code?: number }).code === CLAVE_DUPLICADA)
        throw new ConflictException(
          'Ese mes ya está marcado como parada de planta',
        );
      throw e;
    }
  }

  async eliminar(id: string) {
    if (!Types.ObjectId.isValid(id))
      throw new NotFoundException('Parada de planta no encontrada');
    const borrada = await this.modelo.findByIdAndDelete(id).lean().exec();
    if (!borrada) throw new NotFoundException('Parada de planta no encontrada');
    return { ok: true };
  }

  /** Si un mes (por defecto, el actual en Bolivia) es de parada de planta. */
  async esMesDeParada(mes: MesDelAño = mesEnBolivia()): Promise<boolean> {
    return (
      (await this.modelo.exists({ anio: mes.anio, mes: mes.mes })) !== null
    );
  }

  /** El mes actual en Bolivia y si es de parada (para el selector de equipos). */
  async mesActual() {
    const mes = mesEnBolivia();
    return { ...mes, esMesDeParada: await this.esMesDeParada(mes) };
  }
}
