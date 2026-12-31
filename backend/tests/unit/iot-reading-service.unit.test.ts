import mongoose, { Types } from 'mongoose';
import type { NextFunction, Request, Response } from 'express';
import { authenticateIotDevice } from '../../src/middleware/authenticate-iot-device';
import * as iotDeviceService from '../../src/services/iot/iot-device.service';
import { IOT_OCCUPANCY_STATES, IotDeviceModel } from '../../src/models/iot-device.model';
import { OccupancyEventModel } from '../../src/models/occupancy-event.model';
import { parseReadingState, processOccupancyReading } from '../../src/services/iot/iot-reading.service';
import { HttpError } from '../../src/utils/http-error';

function mockTransaction() {
  const session = {
    withTransaction: jest.fn(async (callback: () => Promise<unknown>) => callback()),
    endSession: jest.fn().mockResolvedValue(undefined),
  };
  jest.spyOn(mongoose, 'startSession').mockResolvedValue(session as never);
  return session;
}

function mockDeviceQuery(device: InstanceType<typeof IotDeviceModel>) {
  const query = { session: jest.fn().mockResolvedValue(device) };
  jest.spyOn(IotDeviceModel, 'findById').mockReturnValue(query as never);
  return query;
}

function middlewareRequest(authorization?: string): Request {
  return {
    headers: authorization === undefined ? {} : { authorization },
    params: { deviceId: String(new Types.ObjectId()) },
  } as unknown as Request;
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('autenticación de reportes IoT', () => {
  it('acepta Authorization: Device y coloca el dispositivo autenticado en res.locals', async () => {
    const id = String(new Types.ObjectId());
    const device = new IotDeviceModel({
      deviceCode: 'ESP32-AUTH',
      spaceId: new Types.ObjectId(),
      associationActive: true,
      credentialHash: 'hash',
    });
    const verify = jest.spyOn(iotDeviceService, 'verifyDeviceCredential').mockResolvedValue(device);
    const req = middlewareRequest('Device token-individual');
    req.params['deviceId'] = id;
    const res = { locals: {} } as Response;
    const next = jest.fn() as NextFunction;

    await authenticateIotDevice(req, res, next);

    expect(verify).toHaveBeenCalledWith(id, 'token-individual');
    expect(next).toHaveBeenCalledWith();
  });

  it.each([undefined, 'Bearer token', 'Device ', 'Basic token'])(
    'rechaza encabezado ausente o con esquema inválido (%s)',
    async (authorization) => {
      const verify = jest.spyOn(iotDeviceService, 'verifyDeviceCredential');
      const next = jest.fn() as NextFunction;

      await authenticateIotDevice(middlewareRequest(authorization), { locals: {} } as Response, next);

      expect(verify).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 401 }));
    },
  );

  it('reenvía el rechazo del verificador para una credencial incorrecta o revocada', async () => {
    const unauthorized = HttpError.unauthorized();
    jest.spyOn(iotDeviceService, 'verifyDeviceCredential').mockRejectedValue(unauthorized);
    const next = jest.fn() as NextFunction;

    await authenticateIotDevice(
      middlewareRequest('Device credencial-invalida'),
      { locals: {} } as Response,
      next,
    );

    expect(next).toHaveBeenCalledWith(unauthorized);
  });
});

describe('servicio de recepción de lecturas', () => {
  it.each(IOT_OCCUPANCY_STATES)('acepta el estado %s', (state) => {
    expect(parseReadingState({ state })).toBe(state);
  });

  it.each([undefined, null, 'presencia', 'libre', 1, {}])('rechaza estados inválidos (%s)', (state) => {
    expect(() => parseReadingState({ state })).toThrow(
      expect.objectContaining({ status: 400, code: 'VALIDATION_ERROR' }),
    );
  });

  it('registra una transición junto al dispositivo dentro de una transacción', async () => {
    const session = mockTransaction();
    const spaceId = new Types.ObjectId();
    const device = new IotDeviceModel({
      deviceCode: 'ESP32-TRANSICION',
      spaceId,
      associationActive: true,
      isEnabled: true,
      lastOccupancy: 'desconocido',
    });
    mockDeviceQuery(device);
    const save = jest.spyOn(device, 'save').mockResolvedValue(device);
    const createEvent = jest.spyOn(OccupancyEventModel, 'create').mockResolvedValue([] as never);

    const result = await processOccupancyReading(String(device._id), { state: 'ocupado' });

    expect(session.withTransaction).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ session });
    expect(device.lastOccupancy).toBe('ocupado');
    expect(device.lastReportedAt).toBeInstanceOf(Date);
    expect(createEvent).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          deviceId: device._id,
          spaceId,
          state: 'ocupado',
          receivedAt: result.receivedAt,
        }),
      ],
      { session },
    );
    expect(session.endSession).toHaveBeenCalledTimes(1);
  });

  it('actualiza el heartbeat repetido sin duplicar el evento de transición', async () => {
    const session = mockTransaction();
    const device = new IotDeviceModel({
      deviceCode: 'ESP32-HEARTBEAT',
      spaceId: new Types.ObjectId(),
      associationActive: true,
      isEnabled: true,
      lastOccupancy: 'ocupado',
      lastReportedAt: new Date('2026-12-30T00:00:00.000Z'),
    });
    mockDeviceQuery(device);
    const save = jest.spyOn(device, 'save').mockResolvedValue(device);
    const createEvent = jest.spyOn(OccupancyEventModel, 'create');

    await processOccupancyReading(String(device._id), { state: 'ocupado' });

    expect(session.withTransaction).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ session });
    expect(device.lastReportedAt?.getTime()).toBeGreaterThan(new Date('2026-12-30T00:00:00.000Z').getTime());
    expect(createEvent).not.toHaveBeenCalled();
  });

  it.each([
    ['deshabilitado', { isEnabled: false, associationActive: true, spaceId: new Types.ObjectId() }],
    ['sin asociación', { isEnabled: true, associationActive: false }],
  ])('rechaza un dispositivo %s sin mutarlo', async (_reason, fields) => {
    const session = mockTransaction();
    const device = new IotDeviceModel({
      deviceCode: 'ESP32-RECHAZADO',
      lastOccupancy: 'desconocido',
      ...fields,
    });
    mockDeviceQuery(device);
    const save = jest.spyOn(device, 'save');
    const createEvent = jest.spyOn(OccupancyEventModel, 'create');

    await expect(processOccupancyReading(String(device._id), { state: 'ocupado' })).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED',
    });

    expect(session.withTransaction).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
    expect(createEvent).not.toHaveBeenCalled();
    expect(device.lastOccupancy).toBe('desconocido');
  });
});
