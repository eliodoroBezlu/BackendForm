import {
  aBooleano,
  aFecha,
  aNumero,
  revisarEspecificaciones,
} from './especificaciones';

const tipo = [
  { name: 'voltaje', label: 'Voltaje', type: 'number', min: 0, max: 1000 },
  { name: 'aislado', label: 'Aislado', type: 'boolean' },
  { name: 'vence', label: 'Vencimiento', type: 'date' },
  {
    name: 'Tipo de escalera',
    label: 'Tipo de escalera',
    type: 'select',
    options: ['Tijera', 'Extensión'],
    required: true,
  },
  {
    name: 'viejo',
    label: 'Viejo',
    type: 'text',
    obsoleto: true,
    required: true,
  },
];

describe('Características de un equipo', () => {
  it('convierte números escritos a la boliviana', () => {
    expect(aNumero('3,5')).toBe(3.5);
    expect(aNumero('1.234,5')).toBe(1234.5);
    expect(aNumero('1,234.5')).toBe(1234.5);
    expect(aNumero('220 ')).toBe(220);
    expect(aNumero('220V')).toBeUndefined();
  });

  it('sí/no y fechas', () => {
    expect(aBooleano('Sí')).toBe(true);
    expect(aBooleano('no')).toBe(false);
    expect(aBooleano('talvez')).toBeUndefined();
    expect(aFecha('31/12/2026')).toBe('2026-12-31');
    expect(aFecha('2026-02-30')).toBeUndefined();
  });

  it('desde la pantalla, un valor que no cumple impide guardar', () => {
    const r = revisarEspecificaciones(
      tipo,
      { voltaje: 'doscientos', 'Tipo de escalera': 'tijera' },
      { estricto: true },
    );
    expect(r.errores).toEqual(['«Voltaje» tiene que ser un número.']);
    expect(r.valores['Tipo de escalera']).toBe('Tijera');
  });

  it('falta un obligatorio (los obsoletos no cuentan)', () => {
    const r = revisarEspecificaciones(
      tipo,
      { voltaje: '220' },
      { estricto: true },
    );
    expect(r.errores).toEqual([
      'Falta «Tipo de escalera», que es obligatorio para este tipo de equipo.',
    ]);
    expect(r.valores.voltaje).toBe(220);
  });

  it('desde el Excel no traba: guarda tal cual y avisa', () => {
    const r = revisarEspecificaciones(
      tipo,
      { voltaje: '2000', 'Tipo de escalera': 'Recta', aislado: 'SI' },
      { estricto: false },
    );
    expect(r.errores).toEqual([]);
    expect(r.avisos).toHaveLength(2);
    expect(r.valores).toEqual({
      voltaje: '2000',
      'Tipo de escalera': 'Recta',
      aislado: true,
    });
  });

  it('en una edición, lo que no cambió no se revisa y los vacíos no se guardan', () => {
    const anteriores = { 'Tipo de escalera': 'Recta', 'Columna vieja': 'x' };
    const r = revisarEspecificaciones(
      tipo,
      { ...anteriores, vence: '', aislado: 'no' },
      { estricto: true, anteriores },
    );
    expect(r.errores).toEqual([]);
    expect(r.valores).toEqual({ ...anteriores, aislado: false });
  });

  it('una característica que el tipo no tiene no entra desde la pantalla', () => {
    const r = revisarEspecificaciones(
      tipo,
      { color: 'rojo', 'Tipo de escalera': 'Tijera' },
      { estricto: true },
    );
    expect(r.errores).toEqual([
      '«color» no es una característica de este tipo de equipo.',
    ]);
  });

  it('en una edición, borrar un obligatorio que tenía valor es un error; no tenerlo nunca, no', () => {
    expect(
      revisarEspecificaciones(tipo, {}, { estricto: true, anteriores: {} })
        .errores,
    ).toEqual([]);
    expect(
      revisarEspecificaciones(
        tipo,
        { 'Tipo de escalera': '' },
        { estricto: true, anteriores: { 'Tipo de escalera': 'Tijera' } },
      ).errores,
    ).toHaveLength(1);
  });
});
