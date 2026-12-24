import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CoberturaInspeccionService } from './cobertura-inspeccion.service';
import { ConsultaCoberturaDto } from './dto/consulta-cobertura.dto';

/**
 * Cobertura mensual de una plantilla en un área (tarjeta de pendientes de la
 * Carpeta virtual). Solo lectura, para cualquiera con sesión.
 */
@ApiTags('Cobertura de inspecciones')
@Controller('cobertura-inspecciones')
export class CoberturaInspeccionController {
  constructor(private readonly servicio: CoberturaInspeccionService) {}

  @Get()
  cobertura(@Query() consulta: ConsultaCoberturaDto) {
    return this.servicio.cobertura(consulta);
  }
}
