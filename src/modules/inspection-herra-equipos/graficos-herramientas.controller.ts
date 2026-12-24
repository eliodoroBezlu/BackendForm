import { Controller, Get, Param, Query, Res, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Role } from '../auth/enums/role.enum';
import { buildContentDispositionHeader } from '../../common/utils/download-filename.util';
import { GraficosHerramientasService } from './graficos-herramientas.service';
import {
  GraficosDocumentosService,
  type Documento,
} from './graficos-documentos.service';
import { AvisosEquiposService } from './avisos-equipos.service';
import {
  ConsultaDetalleDto,
  ConsultaGraficosDto,
} from './dto/consulta-graficos.dto';

const enviar = (res: Response, d: Documento) => {
  res.set({
    'Content-Type': d.tipo,
    'Content-Disposition': buildContentDispositionHeader(d.nombre),
    'Content-Length': String(d.contenido.length),
  });
  res.end(d.contenido);
};

/**
 * Gráficos de herramientas y equipos, y el historial de cada una. Solo
 * lectura, para los mismos roles que los demás gráficos.
 */
@ApiTags('Gráficos de herramientas')
@Controller('graficos-herramientas')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPERINTENDENTE)
export class GraficosHerramientasController {
  constructor(
    private readonly servicio: GraficosHerramientasService,
    private readonly documentos: GraficosDocumentosService,
  ) {}

  @Get()
  graficos(@Query() consulta: ConsultaGraficosDto) {
    return this.servicio.graficos(consulta);
  }

  @Get('detalle')
  detalle(@Query() consulta: ConsultaDetalleDto) {
    return this.servicio.detalle(consulta, consulta.areaDetalle);
  }

  @Get('excel')
  async excel(@Query() consulta: ConsultaGraficosDto, @Res() res: Response) {
    enviar(res, await this.documentos.historialDelAñoExcel(consulta));
  }

  @Get('pdf')
  async pdf(@Query() consulta: ConsultaGraficosDto, @Res() res: Response) {
    enviar(res, await this.documentos.reportePdf(consulta));
  }

  @Get('equipos/:id')
  historial(@Param('id') id: string) {
    return this.servicio.historial(id);
  }

  @Get('equipos/:id/excel')
  async historialExcel(@Param('id') id: string, @Res() res: Response) {
    enviar(res, await this.documentos.herramientaExcel(id));
  }
}

/** Los equipos que quedaron inoperativos, para la campana. */
@ApiTags('Avisos de equipos')
@Controller('avisos-equipos')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPERINTENDENTE, Role.SUPERVISOR)
export class AvisosEquiposController {
  constructor(private readonly servicio: AvisosEquiposService) {}

  @Get()
  listar(
    @Query('area') area?: string,
    @CurrentUser('roles') roles: string[] = [],
  ) {
    if (roles.includes(Role.ADMIN)) return this.servicio.listar([]);
    // Los demás, solo su área; sin área no hay a qué limitarlo.
    const suya = area?.trim();
    return suya ? this.servicio.listar([suya]) : [];
  }
}
