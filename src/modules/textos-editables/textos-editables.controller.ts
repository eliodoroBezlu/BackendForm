import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Role } from '../auth/enums/role.enum';
import { Auditar } from '../../common/auditoria/auditoria.decorators';
import { TextosEditablesService } from './textos-editables.service';
import { GuardarTextosDto } from './dto/guardar-textos.dto';

/** Configuración › Textos. Los lee cualquiera con sesión; los cambia administración. */
@ApiTags('Textos editables')
@Controller('textos-editables')
@UseGuards(JwtAuthGuard, RolesGuard)
@Auditar('textos')
export class TextosEditablesController {
  constructor(private readonly servicio: TextosEditablesService) {}

  @Get()
  vigentes() {
    return this.servicio.vigentes();
  }

  @Get('historial')
  @Roles(Role.ADMIN)
  conHistorial() {
    return this.servicio.conHistorial();
  }

  @Put()
  @Roles(Role.ADMIN)
  guardar(
    @Body() dto: GuardarTextosDto,
    @CurrentUser('username') usuario?: string,
  ) {
    return this.servicio.guardar(dto, usuario ?? 'desconocido');
  }
}
