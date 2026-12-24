import {
  CambioDeCaracteristicasInvalido,
  caracteristicaDeCabecera,
  caracteristicasVigentes,
  claveDesdeEtiqueta,
  fusionarCaracteristicas,
} from './caracteristicas';
import { nombreDeTipo, resolverTipo } from './tipos-equipo';

const voltaje = { name: 'voltaje', label: 'Voltaje', type: 'text' };
const disco = {
  name: 'Diametro de disco',
  label: 'Diametro de disco',
  type: 'text',
};

describe('Características de un tipo de equipo', () => {
  it('la clave de una característica nueva sale de su etiqueta', () => {
    expect(claveDesdeEtiqueta('Diámetro de disco (pulg)')).toBe(
      'diametro_de_disco_pulg',
    );
    const [nueva] = fusionarCaracteristicas(
      [],
      [{ name: '', label: 'Carga máxima', type: 'number' }],
    );
    expect(nueva).toMatchObject({ name: 'carga_maxima', type: 'number' });
  });

  it('corregir la etiqueta no cambia la clave: los datos siguen ahí', () => {
    const [c] = fusionarCaracteristicas(
      [disco],
      [{ ...disco, label: 'Diámetro del disco' }],
    );
    expect(c).toMatchObject({
      name: 'Diametro de disco',
      label: 'Diámetro del disco',
    });
  });

  it('la que deja de enviarse queda obsoleta (no se borra) y al final', () => {
    const r = fusionarCaracteristicas(
      [voltaje, disco],
      [{ ...disco, required: true }],
    );
    expect(r.map((c) => [c.name, !!c.obsoleto, c.orden])).toEqual([
      ['Diametro de disco', false, 0],
      ['voltaje', true, 1],
    ]);
    expect(caracteristicasVigentes(r).map((c) => c.name)).toEqual([
      'Diametro de disco',
    ]);
  });

  it('una obsoleta no puede ser obligatoria', () => {
    const [c] = fusionarCaracteristicas(
      [],
      [{ ...voltaje, required: true, obsoleto: true }],
    );
    expect(c.required).toBe(false);
  });

  it('rechaza claves repetidas o características sin nombre', () => {
    expect(() =>
      fusionarCaracteristicas([], [voltaje, { ...voltaje, label: 'Volt.' }]),
    ).toThrow(CambioDeCaracteristicasInvalido);
    expect(() =>
      fusionarCaracteristicas([], [{ name: 'x', label: ' ', type: 'text' }]),
    ).toThrow(CambioDeCaracteristicasInvalido);
  });

  it('las opciones de una lista quedan sin repetidos ni vacíos', () => {
    const [c] = fusionarCaracteristicas(
      [],
      [
        {
          label: 'Normativa',
          name: '',
          type: 'select',
          options: ['ANSI', ' ANSI ', ''],
        },
      ],
    );
    expect(c.options).toEqual(['ANSI']);
  });

  it('la cabecera del Excel encuentra la característica por clave o etiqueta', () => {
    const campos = [
      voltaje,
      { name: 'carga_maxima', label: 'Carga máxima', type: 'text' },
    ];
    expect(caracteristicaDeCabecera(campos, 'VOLTAJE')?.name).toBe('voltaje');
    expect(caracteristicaDeCabecera(campos, 'Carga Maxima')?.name).toBe(
      'carga_maxima',
    );
    expect(caracteristicaDeCabecera(campos, 'carga_maxima')?.name).toBe(
      'carga_maxima',
    );
    expect(caracteristicaDeCabecera(campos, 'Potencia')).toBeUndefined();
  });
});

describe('Catálogo de tipos de equipo', () => {
  const tipos = [
    {
      tipo_equipo: 'Taladro de banco',
      nombre: 'Taladro de banco',
      alias: ['Taldro de banco'],
    },
    { tipo_equipo: 'EquiposSoldar', nombre: 'Equipos de soldar' },
    { tipo_equipo: 'TALADRO' },
  ];

  it('un tipo se reconoce por su clave, su nombre o un nombre anterior', () => {
    expect(resolverTipo(tipos, 'equipossoldar')?.tipo_equipo).toBe(
      'EquiposSoldar',
    );
    expect(resolverTipo(tipos, 'Equipos de Soldar')?.tipo_equipo).toBe(
      'EquiposSoldar',
    );
    expect(resolverTipo(tipos, 'Taldro de banco')?.tipo_equipo).toBe(
      'Taladro de banco',
    );
    expect(resolverTipo(tipos, 'Tecle')).toBeUndefined();
  });

  it('sin nombre se muestra la clave', () => {
    expect(nombreDeTipo(tipos[2])).toBe('TALADRO');
    expect(nombreDeTipo(tipos[1])).toBe('Equipos de soldar');
  });
});
