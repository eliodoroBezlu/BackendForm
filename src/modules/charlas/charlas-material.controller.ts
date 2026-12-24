import { existsSync } from 'fs';
import { join } from 'path';
import { Controller, Get, Param, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { Publico } from '../../common/nucleo/publico.decorator';
import { SinAuditoria } from '../../common/auditoria/auditoria.decorators';
import { CharlasCatalogoService } from './charlas-catalogo.service';
import { archivoSubido } from './domain/material';

const AVISO = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Charla sin material</title><body style="font-family:sans-serif;padding:32px;color:#0F1E29"><h1 style="font-size:22px">Esta charla todavía no tiene material</h1><p>Avise al facilitador para que lo cargue.</p></body></html>`;

/**
 * Lo que abre el QR de una charla. Es público a propósito: quien lo escanea lo
 * hace con su celular y no tiene por qué tener cuenta. Solo entrega el material;
 * no registra asistencia ni muestra datos de nadie.
 */
@ApiTags('Charlas')
@Controller('charlas/material')
export class CharlasMaterialController {
  constructor(private readonly catalogo: CharlasCatalogoService) {}

  @Get(':codigo')
  @Publico()
  @SinAuditoria()
  async abrir(@Param('codigo') codigo: string, @Res() res: Response) {
    const charla = await this.catalogo.materialPorCodigo(String(codigo));
    const material = charla?.material;
    if (material?.modo === 'enlace') return res.redirect(302, material.url);

    const archivo = material ? archivoSubido(material.url) : null;
    const ruta = archivo
      ? join(process.cwd(), 'uploads', 'charlas', archivo)
      : null;
    if (!ruta || !existsSync(ruta))
      return res.status(404).type('html').send(AVISO);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline');
    return res.sendFile(ruta);
  }
}
