import { Types } from 'mongoose';
import { ControlInteligenteService } from './control-inteligente.service';

/** El guardado manda: cambia el estado que corresponde y nunca lo hace fallar. */
describe('ControlInteligenteService', () => {
  const equipoId = new Types.ObjectId();
  const inspeccionId = new Types.ObjectId();

  const construir = (equipo: object, tipos = ['Amoladora']) => {
    const updateOne = jest.fn(() => ({ exec: () => Promise.resolve({}) }));
    const leidos = {
      select: () => ({
        lean: () => ({
          exec: () =>
            Promise.resolve([
              {
                _id: equipoId,
                codigo: 'A-1',
                tipo_equipo: 'Amoladora',
                ...equipo,
              },
            ]),
        }),
      }),
    };
    const findByIdAndUpdate = jest.fn((_id: unknown, cambio: unknown) => ({
      exec: () => Promise.resolve(cambio),
    }));
    const plantilla = {
      tiposEquipo: tipos,
      sections: [
        {
          title: 'General',
          questions: [
            {
              text: 'Guarda',
              obligatorio: true,
              responseConfig: { type: 'si_no_na' },
            },
          ],
        },
      ],
    };
    const servicio = new ControlInteligenteService(
      { findByIdAndUpdate } as never,
      { find: () => leidos, updateOne } as never,
      { findOne: () => Promise.resolve(plantilla) } as never,
    );
    return { servicio, updateOne, findByIdAndUpdate };
  };

  const inspeccion = (valor: string, extra: object = {}) =>
    ({
      _id: inspeccionId,
      status: 'completed',
      templateId: new Types.ObjectId(),
      equipo_id: equipoId,
      responses: { section_0: { q0: { value: valor } } },
      ...extra,
    }) as never;

  it('una falla crítica deja Inoperativo al equipo', async () => {
    const { servicio, updateOne } = construir({ estado: 'Operativo' });
    await servicio.evaluar(inspeccion('no'));
    expect(updateOne).toHaveBeenCalledWith(
      { _id: equipoId },
      {
        $set: {
          estado: 'Inoperativo',
          inoperativo_por_inspeccion: inspeccionId,
        },
      },
    );
  });

  it('si todo cumple, o ya estaba de baja, no toca el estado', async () => {
    const bien = construir({ estado: 'Operativo' });
    await bien.servicio.evaluar(inspeccion('si'));
    expect(bien.updateOne).not.toHaveBeenCalled();
    const baja = construir({ estado: 'De Baja' });
    await baja.servicio.evaluar(inspeccion('no'));
    expect(baja.updateOne).not.toHaveBeenCalled();
  });

  it('corregir la respuesta en la misma inspección devuelve su estado', async () => {
    const { servicio, updateOne } = construir({
      estado: 'Inoperativo',
      inoperativo_por_inspeccion: inspeccionId,
    });
    await servicio.evaluar(
      inspeccion('si', {
        controlInteligente: {
          evaluadoEn: new Date(),
          fallas: [],
          equipos: [
            { equipo_id: equipoId, estadoAnterior: 'Parada de planta' },
          ],
        },
      }),
    );
    expect(updateOne).toHaveBeenCalledWith(
      { _id: equipoId },
      {
        $set: { estado: 'Parada de planta', inoperativo_por_inspeccion: null },
      },
    );
  });

  it('no evalúa un borrador ni una plantilla sin inventario', async () => {
    const borrador = construir({});
    await borrador.servicio.evaluar(inspeccion('no', { status: 'draft' }));
    expect(borrador.findByIdAndUpdate).not.toHaveBeenCalled();
    const sinTipos = construir({}, []);
    await sinTipos.servicio.evaluar(inspeccion('no'));
    expect(sinTipos.findByIdAndUpdate).not.toHaveBeenCalled();
  });

  it('si algo falla, devuelve la inspección guardada', async () => {
    const servicio = new ControlInteligenteService(
      {} as never,
      {} as never,
      { findOne: () => Promise.reject(new Error('sin plantilla')) } as never,
    );
    const guardada = inspeccion('no');
    await expect(servicio.evaluar(guardada)).resolves.toBe(guardada);
  });
});
