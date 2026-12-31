import request from 'supertest';
import { Types } from 'mongoose';
import app from '../../src/app';
import { IotDeviceModel } from '../../src/models/iot-device.model';
import { OccupancyEventModel } from '../../src/models/occupancy-event.model';
import { SpaceModel } from '../../src/models/space.model';
import { closeTestDatabase, connectTestDatabase, describeWithDatabase } from '../helpers/database';
import { bearer, tokenFor } from '../helpers/tokens';

const admin = bearer(tokenFor('administrador'));

describeWithDatabase('integración de reportes IoT con transacciones MongoDB', () => {
  beforeAll(async () => {
    await connectTestDatabase('iot-readings-integration');
    await Promise.all([IotDeviceModel.init(), OccupancyEventModel.init(), SpaceModel.init()]);
  }, 30000);

  afterAll(async () => {
    await closeTestDatabase();
  }, 30000);

  beforeEach(async () => {
    await Promise.all([IotDeviceModel.deleteMany({}), OccupancyEventModel.deleteMany({}), SpaceModel.deleteMany({})]);
  });

  async function registerDevice() {
    const space = await SpaceModel.create({
      name: 'Sala Transaccional',
      type: 'sala',
      capacity: 10,
      location: 'Edificio A',
    });
    const response = await request(app)
      .post('/api/iot/devices')
      .set('Authorization', admin)
      .send({ deviceCode: 'ESP32-TRANSACCION', spaceId: String(space._id) });
    expect(response.status).toBe(201);
    return { id: response.body.id as string, credential: response.body.credential as string, spaceId: space._id };
  }

  async function report(deviceId: string, credential: string, state: unknown) {
    return request(app)
      .post(`/api/iot/devices/${deviceId}/readings`)
      .set('Authorization', `Device ${credential}`)
      .send({ state });
  }

  it('guarda atómicamente el estado y su transición histórica', async () => {
    const device = await registerDevice();
    const response = await report(device.id, device.credential, 'ocupado');

    expect(response.status).toBe(200);
    const savedDevice = await IotDeviceModel.findById(device.id);
    const events = await OccupancyEventModel.find({ deviceId: new Types.ObjectId(device.id) });
    expect(savedDevice).toMatchObject({ lastOccupancy: 'ocupado' });
    expect(savedDevice?.lastReportedAt?.toISOString()).toBe(response.body.receivedAt);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      deviceId: new Types.ObjectId(device.id),
      spaceId: device.spaceId,
      state: 'ocupado',
    });
    expect(events[0]?.receivedAt.toISOString()).toBe(response.body.receivedAt);
  });

  it('actualiza heartbeats repetidos sin duplicar eventos de transición', async () => {
    const device = await registerDevice();
    const first = await report(device.id, device.credential, 'desocupado');
    const firstLastReportedAt = (await IotDeviceModel.findById(device.id))?.lastReportedAt?.getTime();
    const repeated = await report(device.id, device.credential, 'desocupado');

    expect(first.status).toBe(200);
    expect(repeated.status).toBe(200);
    expect((await IotDeviceModel.findById(device.id))?.lastReportedAt?.getTime()).toBeGreaterThanOrEqual(
      firstLastReportedAt ?? 0,
    );
    expect(await OccupancyEventModel.countDocuments({ deviceId: new Types.ObjectId(device.id) })).toBe(1);
  });

  it('revierte estado e historial juntos si falla la inserción del evento y permite recuperarse', async () => {
    const device = await registerDevice();
    const logError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const createEvent = jest
      .spyOn(OccupancyEventModel, 'create')
      .mockRejectedValueOnce(new Error('fallo de escritura de prueba'));

    const failed = await report(device.id, device.credential, 'ocupado');
    expect(failed.status).toBe(500);
    expect(logError).toHaveBeenCalled();
    expect(createEvent).toHaveBeenCalledTimes(1);
    expect(await IotDeviceModel.findById(device.id)).toMatchObject({
      lastOccupancy: 'desconocido',
      lastReportedAt: null,
    });
    expect(await OccupancyEventModel.countDocuments()).toBe(0);

    createEvent.mockRestore();
    logError.mockRestore();
    const recovered = await report(device.id, device.credential, 'ocupado');
    expect(recovered.status).toBe(200);
    expect((await IotDeviceModel.findById(device.id))?.lastOccupancy).toBe('ocupado');
    expect(await OccupancyEventModel.countDocuments()).toBe(1);
  });

  it('rechaza credenciales y estados inválidos sin modificar la última lectura válida', async () => {
    const device = await registerDevice();
    const first = await report(device.id, device.credential, 'ocupado');
    const lastReportedAt = (await IotDeviceModel.findById(device.id))?.lastReportedAt?.toISOString();
    const invalid = await report(device.id, device.credential, 'libre');
    const unauthenticated = await request(app)
      .post(`/api/iot/devices/${device.id}/readings`)
      .set('Authorization', 'Device incorrecta')
      .send({ state: 'desocupado' });

    expect(first.status).toBe(200);
    expect(invalid.status).toBe(400);
    expect(unauthenticated.status).toBe(401);
    expect((await IotDeviceModel.findById(device.id))?.lastReportedAt?.toISOString()).toBe(lastReportedAt);
    expect((await IotDeviceModel.findById(device.id))?.lastOccupancy).toBe('ocupado');
    expect(await OccupancyEventModel.countDocuments()).toBe(1);
  });
});
