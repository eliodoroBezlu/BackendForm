import { Model } from 'mongoose';
import { AvisosEquiposService } from './avisos-equipos.service';
import { InspectionHerraEquiposDocument } from './schemas/inspection-herra-equipos.schema';
import { Equipo } from '../equipos/schemas/equipo.schema';

/** Una consulta de Mongoose que siempre termina en `datos`. */
const consulta = (datos: unknown) => {
  const q: Record<string, unknown> = {
    exec: () => Promise.resolve(datos),
  };
  for (const paso of ['select', 'sort', 'populate', 'lean']) q[paso] = () => q;
  return q;
};

const servicioCon = (areaEnInventario: string | null) =>
  new AvisosEquiposService(
    {
      find: () =>
        consulta([
          {
            _id: 'i1',
            templateCode: 'F39',
            // Lo que se escribió en «Ubicación física», no el área.
            area: 'Sin Ubicación',
            controlInteligente: {
              evaluadoEn: new Date(),
              fallas: [],
              equipos: [
                { equipo_id: 'e1', codigo: 'A', resultado: 'inoperativo' },
              ],
            },
          },
        ]),
    } as unknown as Model<InspectionHerraEquiposDocument>,
    {
      find: () =>
        consulta([
          {
            _id: 'e1',
            area_id: areaEnInventario && { nombre: areaEnInventario },
          },
        ]),
    } as unknown as Model<Equipo>,
  );

describe('AvisosEquiposService', () => {
  it('avisa al área de la herramienta, no a la escrita en la inspección', async () => {
    const servicio = servicioCon('Flotación');
    const [aviso] = await servicio.listar(['flotacion']);
    expect(aviso.area).toBe('Flotación');
    expect(await servicio.listar(['Sin Ubicación'])).toEqual([]);
  });

  it('sin área en el inventario, usa la de la inspección', async () => {
    const [aviso] = await servicioCon(null).listar([]);
    expect(aviso.area).toBe('Sin Ubicación');
  });
});
