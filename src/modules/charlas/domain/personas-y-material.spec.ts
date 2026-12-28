import { archivoSubido, problemaDelMaterial } from './material';
import {
  empresaDelPadron,
  normalizarCi,
  patronDeCi,
  patronSinTildes,
  sumaAlAlcance,
} from './personas';
import {
  diaEnBolivia,
  horaEnBolivia,
  sumarDias,
  ultimoDiaDelMes,
} from './fecha-bolivia';

describe('personas', () => {
  it('el mismo CI escrito de otra forma es el mismo', () => {
    expect(normalizarCi(' 6.543.210 lp ')).toBe('6543210LP');
  });

  it('encuentra un carnet con complemento aunque no se escriba el guion', () => {
    const patron = new RegExp(`^${patronDeCi('39942051b')}$`, 'i');
    expect(patron.test('3994205-1B')).toBe(true);
    expect(patron.test('3994205')).toBe(false);
  });

  it('los contratistas del padrón llevan su empresa y no son de la minera', () => {
    expect(empresaDelPadron('Contratista TESA')).toEqual({
      empresa: 'TESA',
      esMinera: false,
    });
    expect(empresaDelPadron('Chancado').esMinera).toBe(true);
  });

  it('suma cualquiera de MSC aunque no sea del grupo, y no los de otra empresa', () => {
    const grupo = [{ trabajadorId: '1' }];
    expect(sumaAlAlcance({ persona: 't:1', empresa: 'MSC' }, grupo)).toBe(true);
    expect(sumaAlAlcance({ persona: 't:9', empresa: 'MSC' }, grupo)).toBe(true);
    expect(sumaAlAlcance({ persona: 'c:9', empresa: 'TESA' }, grupo)).toBe(
      false,
    );
  });

  it('busca sin que importen las tildes ni los símbolos', () => {
    const patron = new RegExp(patronSinTildes('perez (jr)'), 'i');
    expect(patron.test('Juan Pérez (Jr)')).toBe(true);
  });
});

describe('material', () => {
  it('solo acepta archivos subidos a la carpeta de charlas', () => {
    expect(archivoSubido('/uploads/charlas/file-1-2.pdf')).toBe('file-1-2.pdf');
    for (const mala of [
      '/uploads/charlas/../../.env',
      '/uploads/charlas/..pdf/..%2f.pdf',
      '/uploads/evidencias-tareas/a.pdf',
      '/uploads/charlas/a.exe',
      'https://otro.com/uploads/charlas/a.pdf',
    ])
      expect(archivoSubido(mala)).toBeNull();
  });

  it('un enlace tiene que ser https', () => {
    const enlace = (url: string) =>
      problemaDelMaterial({ modo: 'enlace', url });
    expect(enlace('https://sitio.sharepoint.com/a.pdf')).toBeNull();
    expect(enlace('http://sitio.com/a.pdf')).toMatch(/https/);
    expect(enlace('javascript:alert(1)')).toMatch(/https/);
    expect(enlace('hola')).toMatch(/válida/);
  });
});

describe('fechas en Bolivia', () => {
  it('las 21:00 del 31 siguen siendo ese día aunque en UTC sea el 1', () => {
    const f = new Date('2027-02-01T01:00:00Z');
    expect(diaEnBolivia(f)).toBe('2027-01-31');
    expect(horaEnBolivia(f)).toBe('21:00');
  });

  it('suma días cruzando el mes y conoce el último día', () => {
    expect(sumarDias('2027-01-28', 7)).toBe('2027-02-04');
    expect(ultimoDiaDelMes({ anio: 2028, mes: 2 })).toBe('2028-02-29');
  });
});
