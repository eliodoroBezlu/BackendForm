import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Role } from '../auth/enums/role.enum';
import { Auditar } from '../../common/auditoria/auditoria.decorators';
import { MatrizInspeccionesService } from './matriz-inspecciones.service';
import { GuardarMatrizDto } from './dto/guardar-matriz.dto';

/** Configuración › Matriz de inspecciones. Solo administración. */
@ApiTags('Matriz de inspecciones')
@Controller('matriz-inspecciones')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
@Auditar('matriz-inspecciones')
export class MatrizInspeccionesController {
  constructor(private readonly servicio: MatrizInspeccionesService) {}

  @Get()
  obtener() {
    return this.servicio.obtener();
  }

  @Put()
  guardar(
    @Body() dto: GuardarMatrizDto,
    @CurrentUser('username') usuario?: string,
  ) {
    return this.servicio.guardar(dto, usuario ?? 'desconocido');
  }
}
