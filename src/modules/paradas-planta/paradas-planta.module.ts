import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ParadasPlantaController } from './paradas-planta.controller';
import { ParadasPlantaService } from './paradas-planta.service';
import {
  ParadaPlanta,
  ParadaPlantaSchema,
} from './schemas/parada-planta.schema';
import {
  AjusteInspeccion,
  AjusteInspeccionSchema,
} from './schemas/ajuste-inspeccion.schema';
import { FrecuenciaEquiposService } from './frecuencia-equipos.service';
import { Equipo, EquipoSchema } from '../equipos/schemas/equipo.schema';
import { TemplateHerraEquiposModule } from '../template-herra-equipos/template-herra-equipos.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ParadaPlanta.name, schema: ParadaPlantaSchema },
      { name: AjusteInspeccion.name, schema: AjusteInspeccionSchema },
      { name: Equipo.name, schema: EquipoSchema },
    ]),
    // De qué tipos de equipo hay plantilla.
    TemplateHerraEquiposModule,
  ],
  controllers: [ParadasPlantaController],
  providers: [ParadasPlantaService, FrecuenciaEquiposService],
  exports: [ParadasPlantaService],
})
export class ParadasPlantaModule {}
