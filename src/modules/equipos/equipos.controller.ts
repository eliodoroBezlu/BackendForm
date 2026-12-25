import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Res,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { EquiposService } from './equipos.service';
import { MigracionService } from './migracion.service';
import { EquiposExcelService } from './equipos-excel.service';
import { CreateEquipoDto } from './dto/create-equipo.dto';
import { UpdateEquipoDto } from './dto/update-equipo.dto';
import { CambiarEstadoDto } from './dto/cambiar-estado.dto';
import { CambioEstadoService } from './cambio-estado.service';
import { ExportarEquiposDto } from './dto/exportar-equipos.dto';
import {
  buildContentDispositionHeader,
  sanitizePart,
} from '../../common/utils/download-filename.util';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { Role } from '../auth/enums/role.enum';
import { Permission } from '../auth/enums/permission.enum';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('equipos')
export class EquiposController {
  constructor(
    private readonly equiposService: EquiposService,
    private readonly migracionService: MigracionService,
    private readonly equiposExcelService: EquiposExcelService,
    private readonly cambiosDeEstado: CambioEstadoService,
  ) {}

  @Post()
  @Roles(Role.ADMIN)
  @Permissions(Permission.MANAGE_SETTINGS)
  create(
    @Body() createDto: CreateEquipoDto,
    @CurrentUser('username') usuario?: string,
  ) {
    return this.equiposService.create(createDto, usuario);
  }

  @Get()
  @Roles(
    Role.ADMIN,
    Role.TECNICO,
    Role.SUPERVISOR,
    Role.SUPERINTENDENTE,
    Role.INSPECTOR,
  )
  findAll() {
    return this.equiposService.findAll();
  }

  /** Los que hoy no se pueden usar y por qué; el supervisor ve su área. */
  @Get('fuera-de-uso')
  @Roles(Role.ADMIN, Role.SUPERVISOR, Role.SUPERINTENDENTE)
  fueraDeUso(
    @CurrentUser('username') username?: string,
    @CurrentUser('roles') roles?: string[],
  ) {
    return this.cambiosDeEstado.fueraDeUso({ username, roles });
  }

  @Get(':id/estados')
  @Roles(Role.ADMIN, Role.SUPERVISOR, Role.SUPERINTENDENTE)
  historialDeEstados(@Param('id') id: string) {
    return this.cambiosDeEstado.historial(id);
  }

  /** Administración cambia cualquiera; el supervisor, solo los de su área. */
  @Post(':id/estado')
  @Roles(Role.ADMIN, Role.SUPERVISOR)
  cambiarEstado(
    @Param('id') id: string,
    @Body() dto: CambiarEstadoDto,
    @CurrentUser('username') username?: string,
    @CurrentUser('roles') roles?: string[],
  ) {
    return this.cambiosDeEstado.cambiar(id, dto, { username, roles });
  }

  @Get(':id')
  @Roles(
    Role.ADMIN,
    Role.TECNICO,
    Role.SUPERVISOR,
    Role.SUPERINTENDENTE,
    Role.INSPECTOR,
  )
  findOne(@Param('id') id: string) {
    return this.equiposService.findOne(id);
  }

  @Patch(':id')
  @Roles(Role.ADMIN)
  @Permissions(Permission.MANAGE_SETTINGS)
  update(
    @Param('id') id: string,
    @Body() updateDto: UpdateEquipoDto,
    @CurrentUser('username') usuario?: string,
  ) {
    return this.equiposService.update(id, updateDto, usuario);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @Permissions(Permission.MANAGE_SETTINGS)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id') id: string, @CurrentUser('username') usuario?: string) {
    return this.equiposService.remove(id, usuario ?? 'desconocido');
  }

  @Post('migrar-excel')
  @Roles(Role.ADMIN)
  @Permissions(Permission.MANAGE_SETTINGS)
  @UseInterceptors(FileInterceptor('file'))
  async migrarExcel(
    @UploadedFile() file?: Express.Multer.File,
    @Query('simular') simular?: string,
    @CurrentUser('username') usuario?: string,
  ) {
    // `?simular=true` es la vista previa: dice qué crearía, qué cambiaría y
    // qué pisaría, sin escribir nada. Al aplicar, antes se respalda el
    // inventario (ver `RespaldoInventarioService`).
    const opciones = { simular: simular === 'true', usuario };
    if (file) {
      // Si suben un archivo por HTTP, procesar el buffer
      return await this.migracionService.ejecutarMigracionDesdeBuffer(
        file.buffer,
        opciones,
      );
    } else {
      // De lo contrario, procesar el archivo local del servidor en src/templates/Inventario.xlsx
      return await this.migracionService.ejecutarMigracionDesdePath(opciones);
    }
  }

  /**
   * Exporta a Excel el lote de equipos que el frontend ya filtró en
   * pantalla — mismo nivel de permiso que crear/editar/borrar, porque el
   * inventario incluye costos. Si el lote mezcla `tipo_equipo` distintos,
   * `EquiposExcelService` arma una hoja por tipo en vez de mezclar columnas
   * incompatibles en una sola hoja.
   */
  @Post('exportar-excel')
  @Roles(Role.ADMIN)
  @Permissions(Permission.MANAGE_SETTINGS)
  async exportarExcel(@Body() dto: ExportarEquiposDto, @Res() res: Response) {
    const equipos = await this.equiposService.findByIds(dto.ids);
    const { buffer, tipos } = await this.equiposExcelService.generar(equipos);

    const fecha = new Date().toISOString().slice(0, 10);
    const nombreArchivo =
      tipos.length === 1
        ? `inventario_${sanitizePart(tipos[0])}_${fecha}.xlsx`
        : `inventario_completo_${fecha}.xlsx`;

    res.set({
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': buildContentDispositionHeader(nombreArchivo),
      'Content-Length': buffer.length,
    });
    res.send(buffer);
  }
}
