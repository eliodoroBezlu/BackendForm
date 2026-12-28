import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PdfHerraEquipoModule } from '../inspection-herra-equipos/pdf/excel-to-pdf.module';
import { PgrModule } from '../pgr/pgr.module';
import { Pgr, PgrSchema } from '../pgr/schemas/pgr.schema';
import { Area, AreaSchema } from '../area/schemas/area.schema';
import {
  Trabajador,
  TrabajadorSchema,
} from '../trabajadores/schemas/trabajador.schema';
import { Charla, CharlaSchema } from './schemas/charla.schema';
import { MetaCharlas, MetaCharlasSchema } from './schemas/meta-charlas.schema';
import { Difusion, DifusionSchema } from './schemas/difusion.schema';
import { Asistencia, AsistenciaSchema } from './schemas/asistencia.schema';
import { Contratista, ContratistaSchema } from './schemas/contratista.schema';
import { CharlasController } from './charlas.controller';
import { CharlasMaterialController } from './charlas-material.controller';
import { CharlasCatalogoService } from './charlas-catalogo.service';
import { CharlasDifusionesService } from './charlas-difusiones.service';
import { CharlasDocumentosService } from './charlas-documentos.service';
import { CharlasPersonasService } from './charlas-personas.service';
import { CharlasVistasService } from './charlas-vistas.service';

/** Charlas (PGR, HSDMS, medio ambiente y libres) y sus listas 1.01.P02.F03. */
@Module({
  imports: [
    PdfHerraEquipoModule,
    PgrModule,
    MongooseModule.forFeature([
      { name: Charla.name, schema: CharlaSchema },
      { name: MetaCharlas.name, schema: MetaCharlasSchema },
      { name: Difusion.name, schema: DifusionSchema },
      { name: Asistencia.name, schema: AsistenciaSchema },
      { name: Contratista.name, schema: ContratistaSchema },
      { name: Trabajador.name, schema: TrabajadorSchema },
      { name: Area.name, schema: AreaSchema },
      { name: Pgr.name, schema: PgrSchema },
    ]),
  ],
  // El del material va primero: sus rutas son más específicas.
  controllers: [CharlasMaterialController, CharlasController],
  providers: [
    CharlasCatalogoService,
    CharlasDifusionesService,
    CharlasDocumentosService,
    CharlasPersonasService,
    CharlasVistasService,
  ],
})
export class CharlasModule {}
