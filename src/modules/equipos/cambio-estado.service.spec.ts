import { Types } from 'mongoose';
import { CambioEstadoService } from './cambio-estado.service';

/** Quién puede cambiar el estado de qué equipo, y qué queda escrito. */

const ID = String(new Types.ObjectId());

const consulta = (datos: unknown) => {
  const q: Record<string, unknown> = { exec: () => Promise.resolve(datos) };
  for (const paso of ['select', 'populate', 'lean', 'sort']) q[paso] = () => q;
  return q;
};

const preparar = (opciones: { areaDelUsuario?: string; matched?: number }) => {
  const updateOne = jest.fn(() => ({
    exec: () => Promise.resolve({ matchedCount: opciones.matched ?? 1 }),
  }));
  const create = jest.fn((d: unknown) => Promise.resolve(d));
  const servicio = new CambioEstadoService(
    {
      findById: () =>
        consulta({
          _id: ID,
          codigo: '710HS105',
          tipo_equipo: 'Tecle',
          estado: 'Inoperativo',
          area_id: { nombre: 'Taller Soldadura', nombreIam: 'Taller General' },
        }),
      updateOne,
    } as never,
    { create } as never,
    { findOne: () => consulta({ area: opciones.areaDelUsuario }) } as never,
    { buscar: () => Promise.resolve({ campos: [] }) } as never,
  );
  const cambiar = (roles: string[]) =>
    servicio.cambiar(
      ID,
      { estado: 'Operativo', motivo: 'Reparado', detalle: ' Gancho nuevo ' },
      { username: 'juan', roles },
    );
  return { cambiar, updateOne, create };
};

describe('CambioEstadoService.cambiar', () => {
  it('guarda quién, de qué a qué y por qué', async () => {
    const p = preparar({});
    await p.cambiar(['admin']);
    expect(p.create).toHaveBeenCalledWith(
      expect.objectContaining({
        antes: 'Inoperativo',
        despues: 'Operativo',
        motivo: 'Reparado',
        detalle: 'Gancho nuevo',
        usuario: 'juan',
        origen: 'persona',
      }),
    );
  });

  it('el supervisor cambia los de su área, aunque el padrón la llame distinto', async () => {
    const p = preparar({ areaDelUsuario: 'taller general' });
    await p.cambiar(['supervisor']);
    expect(p.updateOne).toHaveBeenCalled();
  });

  it('el supervisor de otra área, o sin área, no puede', async () => {
    for (const areaDelUsuario of ['Molienda', undefined]) {
      const p = preparar({ areaDelUsuario });
      await expect(p.cambiar(['supervisor'])).rejects.toThrow(/área/);
      expect(p.updateOne).not.toHaveBeenCalled();
    }
  });

  it('si otro lo cambió mientras tanto, no se anota nada', async () => {
    const p = preparar({ matched: 0 });
    await expect(p.cambiar(['admin'])).rejects.toThrow(
      'cambió hace un momento',
    );
    expect(p.create).not.toHaveBeenCalled();
  });
});
