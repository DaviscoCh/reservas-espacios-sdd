import { Types } from 'mongoose';
import { IOT_OCCUPANCY_STATES, IotDeviceModel } from '../../src/models/iot-device.model';
import { OccupancyEventModel } from '../../src/models/occupancy-event.model';

describe('modelo DispositivoIoT', () => {
  it('normaliza el código y establece los valores iniciales seguros', async () => {
    const device = new IotDeviceModel({
      deviceCode: '  esp32-sala-norte-01 ',
      credentialHash: 'hash-secreto',
    });

    await expect(device.validate()).resolves.toBeUndefined();
    expect(device.deviceCode).toBe('ESP32-SALA-NORTE-01');
    expect(device.associationActive).toBe(false);
    expect(device.credentialHash).toBe('hash-secreto');
    expect(device.credentialRevokedAt).toBeNull();
    expect(device.isEnabled).toBe(true);
    expect(device.lastOccupancy).toBe('desconocido');
    expect(device.lastReportedAt).toBeNull();
    expect(device.credentialRotatedAt).toBeInstanceOf(Date);
    expect(device.toJSON()).not.toHaveProperty('credentialHash');
  });

  it('requiere un código válido y rechaza estados de ocupación desconocidos', async () => {
    const device = new IotDeviceModel({ deviceCode: '   ', lastOccupancy: 'libre' });
    const error = await device.validate().catch((caught: unknown) => caught as { errors: Record<string, unknown> });

    expect(error).toHaveProperty('errors.deviceCode');
    expect(error).toHaveProperty('errors.lastOccupancy');
    expect(IOT_OCCUPANCY_STATES).toEqual(['ocupado', 'desocupado', 'desconocido']);
  });

  it('define unicidad de código y asociación activa mediante un índice parcial único', () => {
    const indexes = IotDeviceModel.schema.indexes();

    expect(indexes).toContainEqual([
      { deviceCode: 1 },
      expect.objectContaining({ unique: true }),
    ]);
    expect(indexes).toContainEqual([
      { spaceId: 1 },
      expect.objectContaining({
        unique: true,
        partialFilterExpression: { associationActive: true, spaceId: { $exists: true } },
      }),
    ]);
  });
});

describe('modelo EventoOcupacion', () => {
  it('requiere referencias y estado permitido, y asigna recepción desde el backend', async () => {
    const event = new OccupancyEventModel({
      deviceId: new Types.ObjectId(),
      spaceId: new Types.ObjectId(),
      state: 'ocupado',
    });

    await expect(event.validate()).resolves.toBeUndefined();
    expect(event.receivedAt).toBeInstanceOf(Date);
    expect(OccupancyEventModel.schema.path('spaceId').options.immutable).toBe(true);

    const invalid = new OccupancyEventModel({ state: 'presencia' });
    const error = await invalid.validate().catch((caught: unknown) => caught as { errors: Record<string, unknown> });
    expect(error).toHaveProperty('errors.deviceId');
    expect(error).toHaveProperty('errors.spaceId');
    expect(error).toHaveProperty('errors.state');
  });

  it('define índices de historial por espacio y dispositivo', () => {
    const keys = OccupancyEventModel.schema.indexes().map(([fields]) => fields);

    expect(keys).toContainEqual({ spaceId: 1, receivedAt: -1 });
    expect(keys).toContainEqual({ deviceId: 1, receivedAt: -1 });
  });
});
