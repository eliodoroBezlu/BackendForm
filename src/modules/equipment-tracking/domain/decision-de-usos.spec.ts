import { decidirPlantilla, sumarUso } from './decision-de-usos';
import {
  normalizarCodigoEquipo,
  problemaDeControlDeUsos,
} from '../../template-herra-equipos/domain/control-de-usos';

const preUso = { activo: true, usos: 6, plantillaSiguiente: 'F25' };

describe('control de usos', () => {
  describe('decidirPlantilla', () => {
    it('en el pre-uso, con usos pendientes, sigue y dice cuántos faltan', () => {
      const d = decidirPlantilla({
        codigo: '210HS01',
        pedida: 'F24',
        propia: preUso,
        usosPropios: 4,
        usosPrevia: 0,
      });
      expect(d).toMatchObject({
        aplica: true,
        abrir: 'F24',
        redirigir: false,
        usos: 4,
        limite: 6,
        faltan: 2,
      });
    });

    it('en el pre-uso, con los usos completos, manda a la siguiente', () => {
      const d = decidirPlantilla({
        codigo: '210HS01',
        pedida: 'F24',
        propia: preUso,
        usosPropios: 6,
        usosPrevia: 0,
      });
      expect(d).toMatchObject({ abrir: 'F25', redirigir: true, faltan: 0 });
    });

    it('en la siguiente, antes de completar los usos, manda al pre-uso', () => {
      const d = decidirPlantilla({
        codigo: '210HS01',
        pedida: 'F25',
        usosPropios: 0,
        previa: { plantilla: 'F24', control: preUso },
        usosPrevia: 3,
      });
      expect(d).toMatchObject({ abrir: 'F24', redirigir: true, faltan: 3 });
    });

    it('en la siguiente, con los usos completos, sigue', () => {
      const d = decidirPlantilla({
        codigo: '210HS01',
        pedida: 'F25',
        usosPropios: 0,
        previa: { plantilla: 'F24', control: preUso },
        usosPrevia: 6,
      });
      expect(d).toMatchObject({ abrir: 'F25', redirigir: false });
    });

    it('una regla inactiva o una plantilla ajena no aplican', () => {
      expect(
        decidirPlantilla({
          codigo: 'X',
          pedida: 'F24',
          propia: { ...preUso, activo: false },
          usosPropios: 9,
          usosPrevia: 0,
        }),
      ).toMatchObject({ aplica: false, abrir: 'F24', redirigir: false });
      expect(
        decidirPlantilla({
          codigo: 'X',
          pedida: 'F39',
          usosPropios: 0,
          usosPrevia: 0,
        }).aplica,
      ).toBe(false);
    });
  });

  it('sumarUso avisa al completar los usos', () => {
    expect(sumarUso(4, preUso)).toEqual({ usos: 5, exigeSiguiente: false });
    expect(sumarUso(5, preUso)).toEqual({ usos: 6, exigeSiguiente: true });
  });

  it('el código del equipo se cuenta sin espacios y en mayúsculas', () => {
    expect(normalizarCodigoEquipo(' 710 HS 182 ')).toBe('710HS182');
    expect(normalizarCodigoEquipo('710hs182')).toBe('710HS182');
  });

  describe('problemaDeControlDeUsos', () => {
    it('sin regla o inactiva no hay problema', () => {
      expect(problemaDeControlDeUsos(undefined, 'F24')).toBeNull();
      expect(
        problemaDeControlDeUsos({ ...preUso, usos: 0, activo: false }, 'F24'),
      ).toBeNull();
    });
    it('pide usos enteros, una plantilla siguiente y que no sea la misma', () => {
      expect(problemaDeControlDeUsos({ ...preUso, usos: 0 }, 'F24')).toMatch(
        /usos/,
      );
      expect(problemaDeControlDeUsos({ ...preUso, usos: 2.5 }, 'F24')).toMatch(
        /usos/,
      );
      expect(
        problemaDeControlDeUsos({ ...preUso, plantillaSiguiente: ' ' }, 'F24'),
      ).toMatch(/plantilla/);
      expect(
        problemaDeControlDeUsos(
          { ...preUso, plantillaSiguiente: 'F24' },
          'F24',
        ),
      ).toMatch(/misma/);
      expect(problemaDeControlDeUsos(preUso, 'F24')).toBeNull();
    });
  });
});
