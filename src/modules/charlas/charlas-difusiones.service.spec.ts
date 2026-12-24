import { Types } from 'mongoose';
import { CharlasDifusionesService } from './charlas-difusiones.service';

/** El organizador firma una sola vez, en la lista o al cerrar. */

const LISTA = new Types.ObjectId();
const ORGANIZADOR = 't:aaaaaaaaaaaaaaaaaaaaaaaa';
const CONTEXTO = { usuario: 'ana' };
const DIBUJO = 'data:image/png;base64,AAAA';

const consulta = (datos: unknown) => {
  const q: Record<string, unknown> = { exec: () => Promise.resolve(datos) };
  for (const paso of ['select', 'lean']) q[paso] = () => q;
  return q;
};

const preparar = (opciones: {
  organizadorPersona?: string;
  yaFirmo?: { imagen: string };
}) => {
  const difusiones = {
    findById: () =>
      consulta({
        _id: LISTA,
        estado: 'abierta',
        grupo: [{ trabajadorId: ORGANIZADOR.slice(2), nombre: 'Ana' }],
        organizadorPersona: opciones.organizadorPersona,
      }),
    findOneAndUpdate: jest.fn((_f: unknown, cambio: unknown) =>
      consulta(cambio),
    ),
  };
  const asistencias = {
    countDocuments: () => Promise.resolve(3),
    findOne: () =>
      consulta(opciones.yaFirmo ? { firma: opciones.yaFirmo } : null),
    create: jest.fn((d: object) => Promise.resolve({ _id: 'a1', ...d })),
  };
  const firmas = {
    sellar: jest.fn((imagen: string) => ({ imagen })),
    registrarAsiento: jest.fn(() => Promise.resolve()),
  };
  const personas = {
    porClave: (persona: string) => Promise.resolve({ persona, nombre: 'Ana' }),
  };
  const servicio = new CharlasDifusionesService(
    difusiones as never,
    asistencias as never,
    {} as never,
    personas as never,
    firmas as never,
  );
  const cerrar = (firma?: string) =>
    servicio.cerrar(
      String(LISTA),
      { tipoReunion: 'informativa', firma },
      CONTEXTO,
    );
  const firmaGuardada = () =>
    (
      difusiones.findOneAndUpdate.mock.calls[0][1] as {
        $set: { firmaOrganizador: unknown };
      }
    ).$set.firmaOrganizador;
  return { cerrar, asistencias, firmas, firmaGuardada };
};

describe('cerrar la lista: firma del organizador', () => {
  it('si ya firmó en la lista, vale esa y no se pide otra', async () => {
    const previa = { imagen: 'la de la lista' };
    const p = preparar({ organizadorPersona: ORGANIZADOR, yaFirmo: previa });
    await p.cerrar();
    expect(p.firmaGuardada()).toBe(previa);
    expect(p.firmas.sellar).not.toHaveBeenCalled();
    expect(p.asistencias.create).not.toHaveBeenCalled();
  });

  it('si firma al cerrar, queda también como asistente', async () => {
    const p = preparar({ organizadorPersona: ORGANIZADOR });
    await p.cerrar(DIBUJO);
    expect(p.firmaGuardada()).toEqual({ imagen: DIBUJO });
    expect(p.asistencias.create).toHaveBeenCalledWith(
      expect.objectContaining({
        persona: ORGANIZADOR,
        cuenta: true,
        firma: { imagen: DIBUJO },
      }),
    );
  });

  it('si no es del padrón, firma al cerrar y no entra en la lista', async () => {
    const p = preparar({});
    await p.cerrar(DIBUJO);
    expect(p.asistencias.create).not.toHaveBeenCalled();
  });

  it('sin ninguna firma no se cierra', async () => {
    const p = preparar({ organizadorPersona: ORGANIZADOR });
    await expect(p.cerrar()).rejects.toThrow('Falta la firma del organizador.');
  });
});
