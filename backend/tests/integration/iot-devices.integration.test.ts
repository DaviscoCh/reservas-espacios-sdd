import { Types } from 'mongoose';
import request from 'supertest';
import app from '../../src/app';
import { IotDeviceModel } from '../../src/models/iot-device.model';
import { OccupancyEventModel } from '../../src/models/occupancy-event.model';
import { ReservationModel } from '../../src/models/reservation.model';
import { SpaceModel } from '../../src/models/space.model';
import { closeTestDatabase, connectTestDatabase, describeWithDatabase } from '../helpers/database';
import { bearer, tokenFor } from '../helpers/tokens';

const admin = bearer(tokenFor('administrador'));
const requester = bearer(tokenFor('solicitante'));

describeWithDatabase('integración de administración IoT y MongoDB', () => {
  beforeAll(async () => {
    await connectTestDatabase('iot-devices-integration');
    await Promise.all([
      IotDeviceModel.init(),
      OccupancyEventModel.init(),
      ReservationModel.init(),
      SpaceModel.init(),
    ]);
  }, 30000);

  afterAll(async () => {
    await closeTestDatabase();
  }, 30000);

  beforeEach(async () => {
    await Promise.all([
      IotDeviceModel.deleteMany({}),
      OccupancyEventModel.deleteMany({}),
      ReservationModel.deleteMany({}),
      SpaceModel.deleteMany({}),
    ]);
  });

  async function createSpace(name: string) {
    return SpaceModel.create({ name, type: 'sala', capacity: 20, location: 'Edificio A' });
  }

  async function registerDevice(deviceCode: string, spaceId: Types.ObjectId) {
    const response = await request(app)
      .post('/api/iot/devices')
      .set('Authorization', admin)
      .send({ deviceCode, spaceId: String(spaceId) });
    expect(response.status).toBe(201);
    return response.body as { id: string; credential: string };
  }

  async function associate(deviceId: string, spaceId: string | null) {
    return request(app)
      .patch(`/api/iot/devices/${deviceId}/association`)
      .set('Authorization', admin)
      .send({ spaceId });
  }

  it('reemplaza la asociación conservando los eventos históricos y las reservas', async () => {
    const originalSpace = await createSpace('Sala Original');
    const replacementSpace = await createSpace('Sala Reemplazo');
    const oldDevice = await registerDevice('ESP32-ORIGINAL', originalSpace._id);
    const replacementDevice = await registerDevice('ESP32-REEMPLAZO', replacementSpace._id);
    const reservation = await ReservationModel.create({
      userId: new Types.ObjectId(),
      spaceId: originalSpace._id,
      localDate: '2030-01-15',
      startAt: new Date('2030-01-15T13:00:00.000Z'),
      endAt: new Date('2030-01-15T14:00:00.000Z'),
    });
    const event = await OccupancyEventModel.create({
      deviceId: new Types.ObjectId(oldDevice.id),
      spaceId: originalSpace._id,
      state: 'ocupado',
    });

    expect((await associate(oldDevice.id, null)).status).toBe(200);
    const replacement = await associate(replacementDevice.id, String(originalSpace._id));
    expect(replacement.status).toBe(200);

    const oldSaved = await IotDeviceModel.findById(oldDevice.id);
    const newSaved = await IotDeviceModel.findById(replacementDevice.id);
    const savedEvent = await OccupancyEventModel.findById(event._id);
    const savedReservation = await ReservationModel.findById(reservation._id);

    expect(oldSaved).toMatchObject({ associationActive: false, spaceId: undefined });
    expect(newSaved).toMatchObject({ associationActive: true, spaceId: originalSpace._id });
    expect(savedEvent?.spaceId.equals(originalSpace._id)).toBe(true);
    expect(savedEvent?.deviceId.equals(new Types.ObjectId(oldDevice.id))).toBe(true);
    expect(savedReservation).toMatchObject({
      spaceId: originalSpace._id,
      status: 'activa',
      startAt: reservation.startAt,
      endAt: reservation.endAt,
    });
    expect(await ReservationModel.countDocuments()).toBe(1);
  });

  it('el índice parcial impide asociar concurrentemente dos dispositivos al mismo espacio', async () => {
    const sourceA = await createSpace('Sala A');
    const sourceB = await createSpace('Sala B');
    const target = await createSpace('Sala Destino');
    const deviceA = await registerDevice('ESP32-CONC-A', sourceA._id);
    const deviceB = await registerDevice('ESP32-CONC-B', sourceB._id);

    const responses = await Promise.all([
      associate(deviceA.id, String(target._id)),
      associate(deviceB.id, String(target._id)),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(await IotDeviceModel.countDocuments({ spaceId: target._id, associationActive: true })).toBe(1);
    expect(await IotDeviceModel.countDocuments({ associationActive: true })).toBe(2);
  });

  it('el solicitante no puede alterar asociaciones y la base permanece intacta', async () => {
    const space = await createSpace('Sala Protegida');
    const device = await registerDevice('ESP32-PROTEGIDA', space._id);

    const response = await request(app)
      .patch(`/api/iot/devices/${device.id}/association`)
      .set('Authorization', requester)
      .send({ spaceId: null });

    expect(response.status).toBe(403);
    expect(await IotDeviceModel.countDocuments({ spaceId: space._id, associationActive: true })).toBe(1);
  });
});
