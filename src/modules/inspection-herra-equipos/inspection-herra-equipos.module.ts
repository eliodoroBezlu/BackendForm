import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  InspectionHerraEquipos,
  InspectionHerraEquiposSchema,
} from './schemas/inspection-herra-equipos.schema';
import { InspectionsHerraEquiposController } from './inspection-herra-equipos.controller';
import { InspectionsHerraEquiposService } from './inspection-herra-equipos.service';
import { InspectionHerraEquiposDocumentService } from './inspection-herra-equipos-document.service';
import { EquipmentTrackingModule } from '../equipment-tracking/equipment-tracking.module';
import { ExcelHerraEquipoModule } from './excel-generator/excel-generator-herra.module';
import { TemplateHerraEquiposModule } from '../template-herra-equipos/template-herra-equipos.module';
import { PdfHerraEquipoModule } from './pdf/excel-to-pdf.module';
import { CommonModule } from '../../common/common.module';
import { ParadasPlantaModule } from '../paradas-planta/paradas-planta.module';
import { Equipo, EquipoSchema } from '../equipos/schemas/equipo.schema';
import { EquiposModule } from '../equipos/equipos.module';
import { CoberturaInspeccionController } from './cobertura-inspeccion.controller';
import {
  AvisosEquiposController,
  GraficosHerramientasController,
} from './graficos-herramientas.controller';
import { GraficosHerramientasService } from './graficos-herramientas.service';
import { GraficosDocumentosService } from './graficos-documentos.service';
import { AvisosEquiposService } from './avisos-equipos.service';
import { ControlInteligenteService } from './control-inteligente.service';
import { CoberturaInspeccionService } from './cobertura-inspeccion.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      {
        name: InspectionHerraEquipos.name,
        schema: InspectionHerraEquiposSchema,
      },
      // El equipo elegido en la inspección, y el inventario de la cobertura.
      { name: Equipo.name, schema: EquipoSchema },
    ]),
    EquipmentTrackingModule,
    ExcelHerraEquipoModule,
    TemplateHerraEquiposModule,
    PdfHerraEquipoModule,
    CommonModule,
    ParadasPlantaModule,
    EquiposModule,
  ],
  controllers: [
    InspectionsHerraEquiposController,
    CoberturaInspeccionController,
    GraficosHerramientasController,
    AvisosEquiposController,
  ],
  providers: [
    InspectionsHerraEquiposService,
    InspectionHerraEquiposDocumentService,
    CoberturaInspeccionService,
    ControlInteligenteService,
    GraficosHerramientasService,
    GraficosDocumentosService,
    AvisosEquiposService,
  ],
  exports: [InspectionsHerraEquiposService, MongooseModule], // Si lo necesitas en otros módulos
})
export class InspectionsHerraEquiposModule {}
