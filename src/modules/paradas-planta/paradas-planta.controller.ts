import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { ParadasPlantaService } from './paradas-planta.service';
import { CrearParadaPlantaDto } from './dto/crear-parada-planta.dto';
import { FrecuenciaEquiposService } from './frecuencia-equipos.service';
import {
  CambiarAjusteFrecuenciaDto,
  DefinirFrecuenciaDto,
} from './dto/frecuencia-equipos.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../auth/enums/role.enum';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Auditar } from '../../common/auditoria/auditoria.decorators';

/**
 * Calendario de paradas de planta (de toda la planta, por mes). Consultarlo es
 * de cualquiera con sesión: el selector de equipos y la cobertura lo usan.
 * Anotar y quitar meses es de administración.
 */
@ApiTags('Paradas de planta')
@Controller('paradas-planta')
@Auditar('paradas-planta')
export class ParadasPlantaController {
  constructor(
    private readonly servicio: ParadasPlantaService,
    private readonly frecuencia: FrecuenciaEquiposService,
  ) {}

  @Get()
  listar(@Query('anio', new ParseIntPipe({ optional: true })) anio?: number) {
    return this.servicio.listar(anio);
  }

  @Get('mes-actual')
  mesActual() {
    return this.servicio.mesActual();
  }

  /** Si hay que preguntar la frecuencia; lo consulta el formulario. */
  @Get('frecuencia/ajuste')
  ajusteFrecuencia() {
    return this.frecuencia.ajuste();
  }

  @Get('frecuencia/resumen')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPERINTENDENTE)
  resumenFrecuencia() {
    return this.frecuencia.resumen();
  }

  @Put('frecuencia/ajuste')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPERINTENDENTE)
  cambiarAjusteFrecuencia(
    @Body() dto: CambiarAjusteFrecuenciaDto,
    @CurrentUser('username') usuario?: string,
  ) {
    return this.frecuencia.cambiarAjuste(
      dto.preguntarFrecuencia,
      usuario ?? 'desconocido',
    );
  }

  /** La respuesta del inspector, una sola vez por herramienta. */
  @Post('frecuencia/respuestas')
  definirFrecuencia(
    @Body() dto: DefinirFrecuenciaDto,
    @CurrentUser('username') usuario?: string,
  ) {
    return this.frecuencia.definir(dto.respuestas, usuario ?? 'desconocido');
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPERINTENDENTE)
  crear(@Body() dto: CrearParadaPlantaDto, @Req() req: Request) {
    const usuario =
      (req as Request & { user?: { username?: string } }).user?.username ??
      'desconocido';
    return this.servicio.crear(dto, usuario);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPERINTENDENTE)
  eliminar(@Param('id') id: string) {
    return this.servicio.eliminar(id);
  }
}
