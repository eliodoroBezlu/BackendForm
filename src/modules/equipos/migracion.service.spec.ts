import { Test, TestingModule } from '@nestjs/testing';
import * as ExcelJS from 'exceljs';
import { getModelToken } from '@nestjs/mongoose';
import { MigracionService } from './migracion.service';
import { Equipo } from './schemas/equipo.schema';
import { UbicacionService } from '../ubicacion/ubicacion.service';
import { ClasificacionService } from '../clasificacion/clasificacion.service';
import { ResolucionOrganizacionalService } from './importacion/resolucion-organizacional.service';
import { ConfigFormularioService } from '../config-formulario/config-formulario.service';
import { RespaldoInventarioService } from './importacion/respaldo-inventario.service';
import { CambioEstadoService } from './cambio-estado.service';

describe('MigracionService', () => {
  let service: MigracionService;
  /** Los equipos que el importador crea, para revisar qué guardó. */
  const creados: Record<string, unknown>[] = [];

  const mockUbicacionService = {
    findOrCreateByRuta: jest
      .fn()
      .mockResolvedValue({ _id: 'mock-ubicacion-id', nombre: 'Taller' }),
    buscarPorRuta: jest.fn().mockResolvedValue(null),
  };

  const mockClasificacionService = {
    findByNameOrCreate: jest.fn().mockResolvedValue({
      _id: 'mock-clasificacion-id',
      nombre: 'Herramientas_eléctricas',
    }),
    buscarPorNombre: jest.fn().mockResolvedValue(null),
  };

  const mockResolucion = {
    precargar: jest.fn().mockResolvedValue(undefined),
    resolver: jest.fn().mockReturnValue({ ambito: 'area', area_id: 'a1' }),
    // Solo «Thompson…» está en el padrón.
    responsableDelPadron: jest.fn((nombre: string) =>
      nombre.startsWith('Thompson')
        ? { trabajador_id: 't1', nombre: 'Thompson Velasquez Erik Eduardo' }
        : undefined,
    ),
  };

  /**
   * El catálogo de tipos: «Taldro de banco» es un nombre viejo de «Taladro de
   * banco»; el resto existe con lo que traiga la hoja.
   */
  const mockTipos = {
    asegurarTipo: jest.fn(async (texto: string, columnas: string[]) => ({
      tipo: {
        tipo_equipo: texto === 'Taldro de banco' ? 'Taladro de banco' : texto,
        nombre: texto,
        campos: [
          { name: 'voltaje', label: 'Voltaje', type: 'number' },
          ...columnas
            .filter((c) => c !== 'Voltaje')
            .map((c) => ({ name: c, label: c, type: 'text' })),
        ],
      },
      creado: false,
      nuevas: [],
    })),
    buscar: jest.fn().mockResolvedValue(undefined),
  };

  const mockRespaldo = {
    respaldar: jest.fn().mockResolvedValue('respaldos/prueba_importacion'),
  };

  class MockEquipoModel {
    constructor(data: any) {
      Object.assign(this, data);
      creados.push(data);
    }
    save = jest.fn().mockResolvedValue(this);
    static find = jest.fn().mockReturnValue({
      exec: jest.fn().mockResolvedValue([]),
    });
    static findOne = jest.fn().mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });
    static findByIdAndUpdate = jest.fn().mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });
  }

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MigracionService,
        { provide: getModelToken(Equipo.name), useValue: MockEquipoModel },
        { provide: UbicacionService, useValue: mockUbicacionService },
        { provide: ClasificacionService, useValue: mockClasificacionService },
        {
          provide: ResolucionOrganizacionalService,
          useValue: mockResolucion,
        },
        { provide: ConfigFormularioService, useValue: mockTipos },
        { provide: RespaldoInventarioService, useValue: mockRespaldo },
        { provide: CambioEstadoService, useValue: { anotar: jest.fn() } },
      ],
    }).compile();

    service = module.get<MigracionService>(MigracionService);
  });

  afterEach(() => {
    jest.clearAllMocks();
    creados.length = 0;
  });

  /** Un equipo que ya existe en la base. */
  const yaExiste = (doc: Record<string, unknown>) => {
    const existente = { _id: 'e1', especificaciones: {}, ...doc };
    MockEquipoModel.find.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue([
        {
          ...existente,
          toObject: () => existente,
        },
      ]),
    });
    MockEquipoModel.findByIdAndUpdate.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue(null),
    });
  };
  const cambio = () =>
    MockEquipoModel.findByIdAndUpdate.mock.calls[0][1] as {
      $set: Record<string, unknown>;
      $unset: Record<string, unknown>;
    };
  const aBuffer = async (wb: ExcelJS.Workbook) =>
    Buffer.from(await wb.xlsx.writeBuffer());

  describe('lo que el Excel no trae se conserva', () => {
    const libro = async (cabeceras: string[], valores: string[]) => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Vehiculos');
      ws.addRow(['Item', 'Area', 'Cód. Nuevo Asig', ...cabeceras]);
      ws.addRow(['Vehiculo', 'CONFIABILIDAD', 'L-140', ...valores]);
      return aBuffer(wb);
    };
    const enLaBase = {
      codigo: 'L-140',
      placa: '2328BRN',
      cantidad: 3,
      estado: 'Inoperativo',
      descripcion: 'Camioneta de confiabilidad',
      ubicacion_id: 'u1',
      clasificacion_id: 'c1',
    };

    it('una columna que falta no toca su campo', async () => {
      yaExiste(enLaBase);
      await service.ejecutarMigracionDesdeBuffer(
        await libro(['Marca'], ['TOYOTA']),
      );
      const { $set, $unset } = cambio();
      expect($set.marca).toBe('TOYOTA');
      for (const campo of Object.keys(enLaBase).slice(1)) {
        expect($set).not.toHaveProperty(campo);
        expect($unset).not.toHaveProperty(campo);
      }
    });

    it('la vista previa tampoco los anuncia', async () => {
      yaExiste({ ...enLaBase, marca: 'NISSAN' });
      const r = await service.ejecutarMigracionDesdeBuffer(
        await libro(['Marca'], ['TOYOTA']),
        { simular: true },
      );
      expect(r.cambios[0].campos).toContain('marca');
      for (const campo of ['placa', 'estado', 'ubicación', 'clasificación'])
        expect(r.cambios[0].campos).not.toContain(campo);
    });

    it('con la columna, una celda vacía borra la placa pero no el estado', async () => {
      yaExiste(enLaBase);
      await service.ejecutarMigracionDesdeBuffer(
        await libro(['Placa', 'Estado', 'Marca'], ['', '', 'TOYOTA']),
      );
      const { $set, $unset } = cambio();
      expect($unset).toHaveProperty('placa');
      expect($unset).not.toHaveProperty('estado');
      expect($set).not.toHaveProperty('estado');
    });

    it('un estado escrito sí se aplica', async () => {
      yaExiste(enLaBase);
      await service.ejecutarMigracionDesdeBuffer(
        await libro(['Estado'], ['De Baja']),
      );
      expect(cambio().$set.estado).toBe('De Baja');
    });

    it('un equipo nuevo se crea con los valores de siempre', async () => {
      await service.ejecutarMigracionDesdeBuffer(await libro([], []));
      expect(creados[0]).toMatchObject({
        cantidad: 1,
        descripcion: 'Vehiculo L-140',
        ubicacion_id: 'mock-ubicacion-id',
      });
    });
  });

  describe('responsables', () => {
    const libro = async (responsable: string) => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Vehiculos');
      ws.addRow(['Item', 'Area', 'Responsable', 'Cód. Nuevo Asig']);
      ws.addRow(['Vehiculo', 'SUPERINTENDENTE', responsable, 'L-215']);
      return aBuffer(wb);
    };

    it('cada nombre se busca en el padrón; el que no está queda como texto', async () => {
      const r = await service.ejecutarMigracionDesdeBuffer(
        await libro('Thompson Velásquez Erik Eduardo /  Turno nocturno'),
      );
      expect(r.creados).toBe(1);
      expect(mockResolucion.resolver).toHaveBeenCalledWith(
        'SUPERINTENDENTE',
        'Thompson Velásquez Erik Eduardo',
      );
      expect(creados[0].responsables).toEqual([
        { trabajador_id: 't1', nombre: 'Thompson Velasquez Erik Eduardo' },
        { nombre: 'Turno nocturno' },
      ]);
      expect(r.responsablesSinPadron).toEqual(['Turno nocturno']);
      expect(creados[0]).not.toHaveProperty('responsable');
    });

    it('sin responsable no guarda una lista vacía', async () => {
      await service.ejecutarMigracionDesdeBuffer(await libro(''));
      expect(creados[0].responsables).toBeUndefined();
    });

    it('una hoja sin la columna conserva los responsables del equipo', async () => {
      yaExiste({
        codigo: 'ZM-ES-ML-0001',
        responsables: [{ nombre: 'Ana Quispe' }],
      });
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Escalera');
      ws.addRow(['Item', 'Area', 'Cód. Nuevo Asig']);
      ws.addRow(['Escalera', 'Molienda', 'ZM-ES-ML-0001']);
      const r = await service.ejecutarMigracionDesdeBuffer(await aBuffer(wb));
      expect(r.actualizados).toBe(1);
      expect(cambio().$set).not.toHaveProperty('responsables');
      expect(cambio().$unset).not.toHaveProperty('responsables');
    });

    it('con la columna, una celda vacía quita los responsables', async () => {
      yaExiste({
        codigo: 'L-215',
        responsables: [{ nombre: 'Ana Quispe' }],
      });
      await service.ejecutarMigracionDesdeBuffer(await libro(''));
      expect(cambio().$unset).toHaveProperty('responsables');
    });
  });

  describe('tipos y características', () => {
    const libroTaladro = async (hoja = 'Taldro de banco') => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet(hoja);
      ws.addRow(['Item', 'Area', 'Cód. Nuevo Asig', 'VOLTAJE', 'Marca']);
      ws.addRow(['Taladro', 'Molienda', 'ZM-TB-ML-0001', '220,5', 'Makita']);
      return aBuffer(wb);
    };

    it('el tipo sale del catálogo (un nombre viejo cae en el corregido)', async () => {
      await service.ejecutarMigracionDesdeBuffer(await libroTaladro());
      expect(mockTipos.asegurarTipo).toHaveBeenCalledWith('Taldro de banco', [
        'VOLTAJE',
      ]);
      expect(creados[0].tipo_equipo).toBe('Taladro de banco');
    });

    it('la cabecera va a la clave de la característica y el número se convierte', async () => {
      await service.ejecutarMigracionDesdeBuffer(await libroTaladro());
      expect(creados[0].especificaciones).toEqual({ voltaje: 220.5 });
    });

    it('firma el alta con la importación y quien la hizo', async () => {
      await service.ejecutarMigracionDesdeBuffer(await libroTaladro(), {
        usuario: 'mflores',
      });
      expect(creados[0]).toMatchObject({
        creadoPor: 'importación Excel (mflores)',
        actualizadoPor: 'importación Excel (mflores)',
      });
    });

    it('antes de aplicar respalda el inventario', async () => {
      const r = await service.ejecutarMigracionDesdeBuffer(
        await libroTaladro(),
      );
      expect(mockRespaldo.respaldar).toHaveBeenCalledTimes(1);
      expect(r.respaldo).toBe('respaldos/prueba_importacion');
    });

    it('un equipo que el Excel no cambia no se toca', async () => {
      yaExiste({
        codigo: 'ZM-TB-ML-0001',
        descripcion: 'Taladro ZM-TB-ML-0001',
        marca: 'Makita',
        cantidad: 1,
        tipo_equipo: 'Taladro de banco',
        ambito: 'area',
        area_id: 'a1',
        ubicacion_id: 'mock-ubicacion-id',
        clasificacion_id: 'mock-clasificacion-id',
        especificaciones: { voltaje: 220.5 },
      });
      const r = await service.ejecutarMigracionDesdeBuffer(
        await libroTaladro(),
      );
      expect(r.sinCambios).toBe(1);
      expect(MockEquipoModel.findByIdAndUpdate).not.toHaveBeenCalled();
    });
  });

  it('lee la base una vez, no una vez por fila', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Vehiculos');
    ws.addRow(['Item', 'Area', 'Cód. Nuevo Asig', 'Ubicación']);
    for (let i = 0; i < 60; i++)
      ws.addRow(['Vehiculo', 'Molienda', `L-${i}`, 'Patio']);

    const r = await service.ejecutarMigracionDesdeBuffer(await aBuffer(wb));

    expect(r.creados).toBe(60);
    expect(MockEquipoModel.find).toHaveBeenCalledTimes(1);
    expect(MockEquipoModel.findOne).not.toHaveBeenCalled();
    expect(mockUbicacionService.findOrCreateByRuta).toHaveBeenCalledTimes(1);
    expect(mockClasificacionService.findByNameOrCreate).toHaveBeenCalledTimes(
      1,
    );
  });

  it('una fila que no se puede guardar no detiene a las demás', async () => {
    yaExiste({ codigo: 'L-1', marca: 'Toyota' });
    MockEquipoModel.findByIdAndUpdate.mockReset().mockReturnValue({
      exec: jest.fn().mockRejectedValue(new Error('RFID repetido')),
    });
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Vehiculos');
    ws.addRow(['Item', 'Area', 'Cód. Nuevo Asig', 'Marca']);
    ws.addRow(['Vehiculo', 'Molienda', 'L-1', 'Nissan']);
    ws.addRow(['Vehiculo', 'Molienda', 'L-2', 'Nissan']);

    const r = await service.ejecutarMigracionDesdeBuffer(await aBuffer(wb));

    expect(r).toMatchObject({ creados: 1, actualizados: 0, omitidos: 1 });
    expect(r.detalles.join()).toContain('RFID repetido');
  });

  describe('simulación', () => {
    it('dice qué haría sin crear, cambiar ni respaldar nada', async () => {
      yaExiste({ codigo: 'L-1', marca: 'Toyota', especificaciones: {} });
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Vehiculos');
      ws.addRow(['Item', 'Area', 'Cód. Nuevo Asig', 'Marca', 'Ubicación']);
      ws.addRow(['Vehiculo', 'Molienda', 'L-1', 'Nissan', 'Patio nuevo']);
      ws.addRow(['Vehiculo', 'Molienda', 'L-2', 'Nissan', 'Patio nuevo']);

      const r = await service.ejecutarMigracionDesdeBuffer(await aBuffer(wb), {
        simular: true,
      });

      expect(r.simulado).toBe(true);
      expect(r.creados).toBe(1);
      expect(r.actualizados).toBe(1);
      expect(r.cambios[0]).toMatchObject({
        codigo: 'L-1',
        accion: 'actualizar',
      });
      expect(r.cambios[0].campos).toEqual(
        expect.arrayContaining(['marca', 'ubicación']),
      );
      expect(r.tiposNuevos).toEqual(['Vehiculos']);
      expect(creados).toHaveLength(0);
      expect(MockEquipoModel.findByIdAndUpdate).not.toHaveBeenCalled();
      expect(mockUbicacionService.findOrCreateByRuta).not.toHaveBeenCalled();
      expect(
        mockClasificacionService.findByNameOrCreate,
      ).not.toHaveBeenCalled();
      expect(mockTipos.asegurarTipo).not.toHaveBeenCalled();
      expect(mockRespaldo.respaldar).not.toHaveBeenCalled();
    });
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getCellStringValue', () => {
    it('should return empty string for null or undefined cell', () => {
      expect(service['getCellStringValue'](null as any)).toBe('');
      expect(service['getCellStringValue'](undefined as any)).toBe('');
    });

    it('should return primitive string value', () => {
      const cell = { value: '  Hello World  ' } as any;
      expect(service['getCellStringValue'](cell)).toBe('Hello World');
    });

    it('should return string representation of primitive number value', () => {
      const cell = { value: 1234 } as any;
      expect(service['getCellStringValue'](cell)).toBe('1234');
    });

    it('should extract the result of formula cells', () => {
      const cell = { value: { formula: 'SUM(A1:A2)', result: '350' } } as any;
      expect(service['getCellStringValue'](cell)).toBe('350');
    });

    it('should return empty string if formula result is null/undefined', () => {
      const cell = { value: { formula: 'SUM(A1:A2)', result: null } } as any;
      expect(service['getCellStringValue'](cell)).toBe('');
    });

    it('should extract the text of hyperlink cells', () => {
      const cell = {
        value: { text: 'PL-713', hyperlink: 'http://example.com' },
      } as any;
      expect(service['getCellStringValue'](cell)).toBe('PL-713');
    });

    it('should extract text from rich text cells', () => {
      const cell = {
        value: {
          richText: [{ text: 'Rich ' }, { text: 'Text', font: { bold: true } }],
        },
      } as any;
      expect(service['getCellStringValue'](cell)).toBe('Rich Text');
    });

    it('should handle array value containing objects/text', () => {
      const cell = {
        value: [{ text: 'A' }, 'B', null, 12],
      } as any;
      expect(service['getCellStringValue'](cell)).toBe('AB12');
    });

    it('should return empty string for raw objects', () => {
      const cell = { value: { customObj: true } } as any;
      expect(service['getCellStringValue'](cell)).toBe('');
    });
  });

  describe('valor', () => {
    const cabeceras = (mapa: Record<string, number>) => ({
      mapa,
      original: {},
    });

    it('devuelve el valor de la columna encontrada', () => {
      const row = {
        getCell: jest.fn().mockReturnValue({ value: 'Test Value' }),
      } as any;

      expect(service['valor'](row, cabeceras({ test: 3 }), ['test'])).toBe(
        'Test Value',
      );
      expect(row.getCell).toHaveBeenCalledWith(3);
    });

    it('prueba las claves siguientes cuando la primera no está', () => {
      const row = {
        getCell: jest.fn().mockReturnValue({ value: 'Alternative Value' }),
      } as any;

      expect(
        service['valor'](row, cabeceras({ alternative: 4 }), [
          'missing',
          'alternative',
        ]),
      ).toBe('Alternative Value');
      expect(row.getCell).toHaveBeenCalledWith(4);
    });

    it('devuelve undefined si ninguna clave está en las cabeceras', () => {
      const row = { getCell: jest.fn() } as any;

      expect(
        service['valor'](row, cabeceras({ alternative: 4 }), [
          'missing1',
          'missing2',
        ]),
      ).toBeUndefined();
      expect(row.getCell).not.toHaveBeenCalled();
    });

    it('sigue buscando cuando la columna existe pero está vacía', () => {
      const row = {
        getCell: jest
          .fn()
          .mockReturnValueOnce({ value: '' })
          .mockReturnValueOnce({ value: 'Segunda' }),
      } as any;

      expect(service['valor'](row, cabeceras({ a: 1, b: 2 }), ['a', 'b'])).toBe(
        'Segunda',
      );
    });
  });

  describe('esCodigoInvalido', () => {
    it.each(['', 'SinItem-01', '-SinArea-0000', '#VALUE!', 'PL-#NAME?'])(
      'descarta "%s"',
      (codigo) => {
        expect(service['esCodigoInvalido'](codigo)).toBe(true);
      },
    );

    it('acepta un código real', () => {
      expect(service['esCodigoInvalido']('519-A-0001')).toBe(false);
    });
  });
});
