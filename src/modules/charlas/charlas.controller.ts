import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Role } from '../auth/enums/role.enum';
import { Auditar } from '../../common/auditoria/auditoria.decorators';
import type { ContextoFirma } from '../../common/firma/firma.service';
import { CharlasCatalogoService } from './charlas-catalogo.service';
import { CharlasDifusionesService } from './charlas-difusiones.service';
import {
  CharlasDocumentosService,
  type Documento,
} from './charlas-documentos.service';
import { CharlasPersonasService } from './charlas-personas.service';
import { CharlasVistasService } from './charlas-vistas.service';
import {
  ActualizarCharlaDto,
  AreaYAnioDto,
  AreaYMesDto,
  CerrarDifusionDto,
  CrearCharlaDto,
  EmpezarDifusionDto,
  FirmarDto,
  GuardarMetaDto,
  MotivoDto,
} from './dto/charlas.dto';

/** Quienes cargan el catálogo y ponen las metas. */
const GESTION = [Role.SUPER_ADMIN, Role.ADMIN, Role.SUPERINTENDENTE];
/** Quienes anulan una lista con firmas. */
const AUTORIDAD = [...GESTION, Role.SUPERVISOR];
/** Quienes dan charlas. Las listas tienen carnets: no son para cualquiera. */
const FACILITADORES = [...AUTORIDAD, Role.TECNICO, Role.INSPECTOR];

const contexto = (req: Request, usuario: string): ContextoFirma => ({
  usuario,
  ip: req.ip,
  userAgent: req.headers['user-agent'],
});

const enviar = (res: Response, { nombre, tipo, contenido }: Documento) => {
  res.setHeader('Content-Type', tipo);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename*=UTF-8''${encodeURIComponent(nombre)}`,
  );
  res.send(contenido);
};

/** Charlas: catálogo, metas por mes, listas de asistencia y su avance. */
@ApiTags('Charlas')
@Controller('charlas')
@Auditar('charlas')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...FACILITADORES)
export class CharlasController {
  constructor(
    private readonly catalogo: CharlasCatalogoService,
    private readonly difusiones: CharlasDifusionesService,
    private readonly personas: CharlasPersonasService,
    private readonly vistas: CharlasVistasService,
    private readonly documentos: CharlasDocumentosService,
  ) {}

  // ── Vistas ────────────────────────────────────────────────────────────────

  @Get('inicio')
  inicio(@Query('area') area: string) {
    return this.vistas.inicio(String(area ?? ''));
  }

  @Get('mes')
  mes(@Query() { area, anio, mes }: AreaYMesDto) {
    return this.vistas.mes(area, { anio, mes });
  }

  @Get('mes/excel')
  async mesExcel(
    @Query() { area, anio, mes }: AreaYMesDto,
    @Res() res: Response,
  ) {
    enviar(res, await this.documentos.mesExcel(area, { anio, mes }));
  }

  @Get('gestion')
  gestion(@Query() { area, anio }: AreaYAnioDto) {
    return this.vistas.gestion(area, anio);
  }

  @Get('gestion/excel')
  async gestionExcel(
    @Query() { area, anio }: AreaYAnioDto,
    @Res() res: Response,
  ) {
    enviar(res, await this.documentos.gestionExcel(area, anio));
  }

  // ── Personas ──────────────────────────────────────────────────────────────

  @Get('personas')
  buscarPersonas(@Query('q') q: string) {
    return this.personas.buscar(String(q ?? ''));
  }

  @Get('personal')
  personal(@Query('area') area: string) {
    return this.personas.personal(String(area ?? ''));
  }

  @Get('areas')
  areas() {
    return this.personas.areasDeCharlas();
  }

  @Get('personas/:persona/ultima-firma')
  async ultimaFirma(@Param('persona') persona: string) {
    return { firma: await this.personas.ultimaFirma(persona) };
  }

  // ── Catálogo y metas ──────────────────────────────────────────────────────

  @Get('catalogo')
  listarCatalogo(@Query('tipo') tipo?: string) {
    const valido = tipo === 'pgr' || tipo === 'hsdms' ? tipo : undefined;
    return this.catalogo.listar(valido);
  }

  @Post('catalogo')
  @Roles(...GESTION)
  crearCharla(
    @Body() dto: CrearCharlaDto,
    @CurrentUser('username') usuario: string,
  ) {
    return this.catalogo.crear(dto, usuario);
  }

  @Patch('catalogo/:id')
  @Roles(...GESTION)
  actualizarCharla(@Param('id') id: string, @Body() dto: ActualizarCharlaDto) {
    return this.catalogo.actualizar(id, dto);
  }

  @Delete('catalogo/:id')
  @Roles(...GESTION)
  darDeBaja(@Param('id') id: string, @CurrentUser('username') usuario: string) {
    return this.catalogo.darDeBaja(id, usuario);
  }

  @Get('catalogo/:id/qr')
  async qr(
    @Param('id') id: string,
    @Query('origen') origen: string,
    @Res() res: Response,
  ) {
    res.setHeader('Content-Type', 'image/png');
    res.send(await this.catalogo.qr(id, String(origen ?? '')));
  }

  @Get('actividades-pgr')
  @Roles(...GESTION)
  actividadesDelPgr(
    @Query('anio', ParseIntPipe) anio: number,
    @Query('q') q?: string,
  ) {
    return this.catalogo.actividadesDelPgr(anio, q);
  }

  @Get('metas')
  metas(@Query() { area, anio }: AreaYAnioDto) {
    return this.catalogo.metasDelAnio(area, anio);
  }

  @Put('metas')
  @Roles(...GESTION)
  guardarMeta(
    @Body() dto: GuardarMetaDto,
    @CurrentUser('username') usuario: string,
  ) {
    return this.catalogo.guardarMeta(dto, usuario);
  }

  // ── Listas de asistencia ──────────────────────────────────────────────────

  @Post('listas')
  empezar(
    @Body() dto: EmpezarDifusionDto,
    @CurrentUser('username') usuario: string,
  ) {
    return this.difusiones.empezar(dto, usuario);
  }

  @Get('listas/:id')
  detalle(@Param('id') id: string) {
    return this.difusiones.paraFirmar(id);
  }

  @Get('listas/:id/excel')
  async listaExcel(
    @Param('id') id: string,
    @Query('origen') origen: string | undefined,
    @Res() res: Response,
  ) {
    enviar(res, await this.documentos.listaExcel(id, origen));
  }

  @Get('listas/:id/pdf')
  async listaPdf(
    @Param('id') id: string,
    @Query('origen') origen: string | undefined,
    @Res() res: Response,
  ) {
    enviar(res, await this.documentos.listaPdf(id, origen));
  }

  @Post('listas/:id/firmas')
  firmar(
    @Param('id') id: string,
    @Body() dto: FirmarDto,
    @CurrentUser('username') usuario: string,
    @Req() req: Request,
  ) {
    return this.difusiones.firmar(id, dto, contexto(req, usuario));
  }

  @Post('listas/:id/firmas/:firmaId/quitar')
  quitar(
    @Param('id') id: string,
    @Param('firmaId') firmaId: string,
    @Body() { motivo }: MotivoDto,
    @CurrentUser('username') usuario: string,
  ) {
    return this.difusiones.quitar(id, firmaId, motivo, usuario);
  }

  @Post('listas/:id/cerrar')
  cerrar(
    @Param('id') id: string,
    @Body() dto: CerrarDifusionDto,
    @CurrentUser('username') usuario: string,
    @Req() req: Request,
  ) {
    return this.difusiones.cerrar(id, dto, contexto(req, usuario));
  }

  @Post('listas/:id/anular')
  anular(
    @Param('id') id: string,
    @Body() { motivo }: MotivoDto,
    @CurrentUser() usuario: { username: string; roles?: Role[] },
  ) {
    return this.difusiones.anular(
      id,
      motivo,
      usuario.username,
      AUTORIDAD.some((r) => usuario.roles?.includes(r)),
    );
  }
}
