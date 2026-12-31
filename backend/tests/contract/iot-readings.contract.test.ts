import { Types } from 'mongoose';
import request from 'supertest';
import app from '../../src/app';
import { IotDeviceModel } from '../../src/models/iot-device.model';
import { OccupancyEventModel } from '../../src/models/occupancy-event.model';
import { SpaceModel } from '../../src/models/space.model';
import { closeTestDatabase, connectTestDatabase, describeWithDatabase } from '../helpers/database';
import { bearer, tokenFor } from '../helpers/tokens';

const admin = bearer(tokenFor('administrador'));
const deviceUrl = (deviceId: string) => `/api/iot/devices/${deviceId}/readings`;
const report = (deviceId: string, authorization: string, body: unknown) =>
  request(app).post(deviceUrl(deviceId)).set('Authorization', authorization).send(body as object);

describeWithDatabase('Contrato de reportes IoT (MongoDB real)', () => {
  beforeAll(async () => {
    await connectTestDatabase('iot-readings-contract');
    await Promise.all([IotDeviceModel.init(), OccupancyEventModel.init(), SpaceModel.init()]);
  }, 30000);

  afterAll(async () => {
    await closeTestDatabase();
  }, 30000);

  beforeEach(async () => {
    await Promise.all([IotDeviceModel.deleteMany({}), OccupancyEventModel.deleteMany({}), SpaceModel.deleteMany({})]);
  });

  async function registerDevice(deviceCode = 'ESP32-READING') {
    const space = await SpaceModel.create({
      name: 'Sala Lecturas',
      type: 'sala',
      capacity: 12,
      location: 'Edificio A',
    });
    const response = await request(app)
      .post('/api/iot/devices')
      .set('Authorization', admin)
      .send({ deviceCode, spaceId: String(space._id) });
    expect(response.status).toBe(201);
    return { id: response.body.id as string, credential: response.body.credential as string, spaceId: space._id };
  }

  it('acepta una lectura y responde con la hora UTC asignada por el servidor', async () => {
    const device = await registerDevice();
    const response = await report(device.id, `Device ${device.credential}`, {
      state: 'ocupado',
      receivedAt: '2000-01-01T00:00:00.000Z',
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      accepted: true,
      deviceId: device.id,
      receivedAt: expect.stringMatching(/Z$/),
    });
    expect(Number.isNaN(Date.parse(response.body.receivedAt))).toBe(false);
    expect(response.body.receivedAt).not.toBe('2000-01-01T00:00:00.000Z');
  });

  it('rechaza credenciales ausentes, de usuario, incorrectas y dispositivos desconocidos', async () => {
    const device = await registerDevice();
    const missing = await report(device.id, '', { state: 'ocupado' });
    const bearerToken = await report(device.id, admin, { state: 'ocupado' });
    const incorrect = await report(device.id, 'Device credencial-incorrecta', { state: 'ocupado' });
    const unknown = await report(String(new Types.ObjectId()), 'Device desconocida', { state: 'ocupado' });

    expect([missing.status, bearerToken.status, incorrect.status, unknown.status]).toEqual([401, 401, 401, 401]);
    expect(await IotDeviceModel.findById(device.id).select('+credentialHash')).toMatchObject({
      lastOccupancy: 'desconocido',
      lastReportedAt: null,
    });
    expect(await OccupancyEventModel.countDocuments()).toBe(0);
  });

  it.each([{}, { state: null }, { state: 'presencia' }, { state: 'libre' }, { state: 1 }])(
    'rechaza un cuerpo inválido sin modificar el dispositivo ni el historial (%j)',
    async (body) => {
      const device = await registerDevice('ESP32-INVALID');
      const response = await report(device.id, `Device ${device.credential}`, body);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR', message: expect.any(String) });
      const saved = await IotDeviceModel.findById(device.id);
      expect(saved).toMatchObject({ lastOccupancy: 'desconocido', lastReportedAt: null });
      expect(await OccupancyEventModel.countDocuments()).toBe(0);
    },
  );

  it('rechaza dispositivos desasociados y credenciales revocadas sin guardar lecturas', async () => {
    const disassociated = await registerDevice('ESP32-DISASSOCIATED');
    await request(app)
      .patch(`/api/iot/devices/${disassociated.id}/association`)
      .set('Authorization', admin)
      .send({ spaceId: null });
    const detachedReport = await report(
      disassociated.id,
      `Device ${disassociated.credential}`,
      { state: 'ocupado' },
    );

    const revoked = await registerDevice('ESP32-REVOKED');
    await request(app)
      .delete(`/api/iot/devices/${revoked.id}/credential`)
      .set('Authorization', admin);
    const revokedReport = await report(revoked.id, `Device ${revoked.credential}`, { state: 'ocupado' });

    expect([detachedReport.status, revokedReport.status]).toEqual([401, 401]);
    expect(await IotDeviceModel.countDocuments({ lastReportedAt: { $ne: null } })).toBe(0);
    expect(await OccupancyEventModel.countDocuments()).toBe(0);
  });
});
