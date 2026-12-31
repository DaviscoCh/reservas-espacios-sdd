import { Types } from 'mongoose';
import request from 'supertest';
import app from '../../src/app';
import { IotDeviceModel } from '../../src/models/iot-device.model';
import { SpaceModel } from '../../src/models/space.model';
import { closeTestDatabase, connectTestDatabase, describeWithDatabase } from '../helpers/database';
import { bearer, tokenFor } from '../helpers/tokens';

const admin = tokenFor('administrador');
const requester = tokenFor('solicitante');
const deviceUrl = '/api/iot/devices';

const postDevice = (token: string, body: unknown) =>
  request(app).post(deviceUrl).set('Authorization', bearer(token)).send(body as object);
const patchAssociation = (token: string, id: string, spaceId: string | null) =>
  request(app)
    .patch(`${deviceUrl}/${id}/association`)
    .set('Authorization', bearer(token))
    .send({ spaceId });

describe('Contrato IoT: autenticación y autorización administrativa', () => {
  it('requiere JWT y rol administrador para cada operación administrativa', async () => {
    const id = String(new Types.ObjectId());
    const requests = [
      request(app).post(deviceUrl).send({ deviceCode: 'ESP32-01', spaceId: id }),
      request(app).get(deviceUrl),
      request(app).patch(`${deviceUrl}/${id}/association`).send({ spaceId: null }),
      request(app).post(`${deviceUrl}/${id}/credential/rotate`),
      request(app).delete(`${deviceUrl}/${id}/credential`),
    ];
    const unauthenticated = await Promise.all(requests);
    expect(unauthenticated.map((response) => response.status)).toEqual([401, 401, 401, 401, 401]);
    expect(
      (await request(app).get(deviceUrl).set('Authorization', 'Device credencial-de-dispositivo')).status,
    ).toBe(401);

    const forbidden = await Promise.all([
      postDevice(requester, { deviceCode: 'ESP32-01', spaceId: id }),
      request(app).get(deviceUrl).set('Authorization', bearer(requester)),
      patchAssociation(requester, id, null),
      request(app).post(`${deviceUrl}/${id}/credential/rotate`).set('Authorization', bearer(requester)),
      request(app).delete(`${deviceUrl}/${id}/credential`).set('Authorization', bearer(requester)),
    ]);
    expect(forbidden.map((response) => response.status)).toEqual([403, 403, 403, 403, 403]);
    expect(forbidden[0]?.body).toEqual({ code: 'FORBIDDEN', message: expect.any(String) });
  });
});

describeWithDatabase('Contrato IoT: dispositivos registrados en MongoDB', () => {
  beforeAll(async () => {
    await connectTestDatabase('iot-devices-contract');
    await Promise.all([IotDeviceModel.init(), SpaceModel.init()]);
  }, 30000);

  afterAll(async () => {
    await closeTestDatabase();
  }, 30000);

  beforeEach(async () => {
    await Promise.all([IotDeviceModel.deleteMany({}), SpaceModel.deleteMany({})]);
  });

  async function createSpace(name = 'Sala Norte') {
    return SpaceModel.create({ name, type: 'sala', capacity: 20, location: 'Edificio A' });
  }

  it('registra un dispositivo y entrega una credencial que no aparece en listados', async () => {
    const space = await createSpace();
    const created = await postDevice(admin, { deviceCode: ' esp32-sala-01 ', spaceId: String(space._id) });

    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      id: expect.any(String),
      deviceCode: 'ESP32-SALA-01',
      spaceId: String(space._id),
      associationActive: true,
      isEnabled: true,
      credential: expect.any(String),
    });

    const listed = await request(app).get(deviceUrl).set('Authorization', bearer(admin));
    expect(listed.status).toBe(200);
    expect(listed.body).toHaveLength(1);
    expect(listed.body[0]).not.toHaveProperty('credential');
    expect(listed.body[0]).not.toHaveProperty('credentialHash');
    expect(JSON.stringify(listed.body)).not.toContain(created.body.credential);
  });

  it('rechaza datos incompletos, espacios inexistentes y códigos o asociaciones duplicados', async () => {
    const space = await createSpace();
    const secondSpace = await createSpace('Sala Sur');
    const missingCode = await postDevice(admin, { spaceId: String(space._id) });
    const badSpaceId = await postDevice(admin, { deviceCode: 'ESP32-02', spaceId: 'mal-id' });
    expect([missingCode.status, badSpaceId.status]).toEqual([400, 400]);

    const unknownSpace = await postDevice(admin, {
      deviceCode: 'ESP32-03',
      spaceId: String(new Types.ObjectId()),
    });
    expect(unknownSpace.status).toBe(404);

    expect((await postDevice(admin, { deviceCode: 'ESP32-01', spaceId: String(space._id) })).status).toBe(201);
    const duplicateCode = await postDevice(admin, { deviceCode: ' esp32-01 ', spaceId: String(secondSpace._id) });
    expect(duplicateCode.status).toBe(409);

    const duplicateAssociation = await postDevice(admin, { deviceCode: 'ESP32-04', spaceId: String(space._id) });
    expect(duplicateAssociation.status).toBe(409);
  });

  it('permite asociar y desasociar, y valida el identificador y el espacio de destino', async () => {
    const firstSpace = await createSpace('Sala Norte');
    const secondSpace = await createSpace('Sala Sur');
    const created = await postDevice(admin, { deviceCode: 'ESP32-05', spaceId: String(firstSpace._id) });

    const reassigned = await patchAssociation(admin, created.body.id, String(secondSpace._id));
    expect(reassigned.status).toBe(200);
    expect(reassigned.body).toMatchObject({ spaceId: String(secondSpace._id), associationActive: true });

    const disassociated = await patchAssociation(admin, created.body.id, null);
    expect(disassociated.status).toBe(200);
    expect(disassociated.body).toMatchObject({ spaceId: null, associationActive: false });

    const invalidSpace = await patchAssociation(admin, created.body.id, 'incorrecto');
    expect(invalidSpace.status).toBe(400);
    const missingDevice = await patchAssociation(admin, String(new Types.ObjectId()), null);
    expect(missingDevice.status).toBe(404);
  });

  it('rota la credencial una sola vez y revoca el acceso sin devolver secretos', async () => {
    const space = await createSpace();
    const created = await postDevice(admin, { deviceCode: 'ESP32-06', spaceId: String(space._id) });

    const rotated = await request(app)
      .post(`${deviceUrl}/${created.body.id}/credential/rotate`)
      .set('Authorization', bearer(admin));
    expect(rotated.status).toBe(201);
    expect(rotated.body).toMatchObject({ deviceId: created.body.id, credential: expect.any(String) });
    expect(rotated.body.credential).not.toBe(created.body.credential);

    const revoked = await request(app)
      .delete(`${deviceUrl}/${created.body.id}/credential`)
      .set('Authorization', bearer(admin));
    expect(revoked.status).toBe(204);
    expect(revoked.text).toBe('');

    const listed = await request(app).get(deviceUrl).set('Authorization', bearer(admin));
    expect(listed.body[0]).not.toHaveProperty('credential');
    expect(listed.body[0]).not.toHaveProperty('credentialHash');
  });
});
