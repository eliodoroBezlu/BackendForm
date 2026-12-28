import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Area, AreaSchema } from '../area/schemas/area.schema';
import { Equipo, EquipoSchema } from '../equipos/schemas/equipo.schema';
import { TemplateHerraEquiposModule } from '../template-herra-equipos/template-herra-equipos.module';
import {
  MatrizInspecciones,
  MatrizInspeccionesSchema,
} from './schemas/matriz-inspecciones.schema';
import { MatrizInspeccionesController } from './matriz-inspecciones.controller';
import { MatrizInspeccionesService } from './matriz-inspecciones.service';

/** Qué inspecciona cada área. Solo configura: no cambia ningún formulario. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MatrizInspecciones.name, schema: MatrizInspeccionesSchema },
      { name: Area.name, schema: AreaSchema },
      { name: Equipo.name, schema: EquipoSchema },
    ]),
    TemplateHerraEquiposModule,
  ],
  controllers: [MatrizInspeccionesController],
  providers: [MatrizInspeccionesService],
})
export class MatrizInspeccionesModule {}
