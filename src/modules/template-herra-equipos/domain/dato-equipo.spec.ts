import {
  caracteristicasInexistentes,
  claveDeCaracteristica,
  esDatoEquipoValido,
} from './dato-equipo';

describe('De qué dato del equipo sale un campo de la plantilla', () => {
  it('acepta los datos fijos y las características con espec:', () => {
    expect(esDatoEquipoValido('marca_modelo')).toBe(true);
    expect(esDatoEquipoValido('responsables')).toBe(true);
    expect(esDatoEquipoValido('espec:Voltaje')).toBe(true);
    expect(esDatoEquipoValido('espec:')).toBe(false);
    expect(esDatoEquipoValido('color')).toBe(false);
  });

  it('separa la clave de la característica', () => {
    expect(claveDeCaracteristica('espec:Tipo de escalera')).toBe(
      'Tipo de escalera',
    );
    expect(claveDeCaracteristica('marca')).toBeUndefined();
  });

  it('avisa las características que ninguno de los tipos tiene', () => {
    expect(
      caracteristicasInexistentes(
        ['marca', 'espec:voltaje', 'espec:color', undefined],
        new Set(['voltaje']),
      ),
    ).toEqual(['color']);
  });
});
