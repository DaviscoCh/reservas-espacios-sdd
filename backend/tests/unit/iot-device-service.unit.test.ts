import * as crypto from 'node:crypto';
import { Types } from 'mongoose';
import { IotDeviceModel } from '../../src/models/iot-device.model';
import { SpaceModel } from '../../src/models/space.model';
import {
  registerDevice,
  revokeDeviceCredential,
  rotateDeviceCredential,
  verifyDeviceCredential,
} from '../../src/services/iot/iot-device.service';

jest.mock('node:crypto', () => {
  const actual = jest.requireActual<typeof import('node:crypto')>('node:crypto');
  return {
    ...actual,
    randomBytes: jest.fn(actual.randomBytes),
    timingSafeEqual: jest.fn(actual.timingSafeEqual),
  };
});

function mockDeviceLookup(device: InstanceType<typeof IotDeviceModel>) {
  const select = jest.fn().mockResolvedValue(device);
  jest.spyOn(IotDeviceModel, 'findById').mockReturnValue({ select } as never);
  return select;
}

afterEach(() => {
  jest.mocked(crypto.randomBytes).mockClear();
  jest.mocked(crypto.timingSafeEqual).mockClear();
  jest.restoreAllMocks();
});

describe('servicio de dispositivos IoT', () => {
  it('genera una credencial aleatoria y persiste solo su hash SHA-256', async () => {
    const spaceId = new Types.ObjectId();
    jest.spyOn(SpaceModel, 'findById').mockResolvedValue({ _id: spaceId, isActive: true } as never);
    const device = new IotDeviceModel({
      deviceCode: 'ESP32-SALA-01',
      spaceId,
      associationActive: true,
      credentialHash: 'placeholder',
    });
    const create = jest.spyOn(IotDeviceModel, 'create').mockResolvedValue(device as never);

    const result = await registerDevice({ deviceCode: 'ESP32-SALA-01', spaceId: String(spaceId) });

    const persisted = create.mock.calls[0]?.[0] as { credentialHash: string };
    expect(result.credential).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(result.credential.length).toBeGreaterThanOrEqual(32);
    expect(crypto.randomBytes).toHaveBeenCalledWith(32);
    expect(persisted.credentialHash).toBe(
      crypto.createHash('sha256').update(result.credential).digest('hex'),
    );
    expect(persisted.credentialHash).not.toBe(result.credential);
    expect(result.device).not.toHaveProperty('credentialHash');
  });

  it('verifica credenciales usando comparación de tiempo constante y rechaza una incorrecta', async () => {
    const credential = 'credencial-secreta-de-prueba';
    const device = new IotDeviceModel({
      deviceCode: 'ESP32-VALIDO',
      spaceId: new Types.ObjectId(),
      associationActive: true,
      credentialHash: crypto.createHash('sha256').update(credential).digest('hex'),
      isEnabled: true,
    });
    const select = mockDeviceLookup(device);
    const compare = jest.mocked(crypto.timingSafeEqual);

    await expect(verifyDeviceCredential(String(device._id), credential)).resolves.toBe(device);
    expect(select).toHaveBeenCalledWith('+credentialHash');
    expect(compare).toHaveBeenCalledTimes(1);

    await expect(verifyDeviceCredential(String(device._id), 'credencial-incorrecta')).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED',
    });
    expect(compare).toHaveBeenCalledTimes(2);
  });

  it('rota la credencial invalidando el valor anterior y solo devuelve la nueva una vez', async () => {
    const oldCredential = 'credencial-antigua';
    const oldHash = crypto.createHash('sha256').update(oldCredential).digest('hex');
    const device = new IotDeviceModel({
      deviceCode: 'ESP32-ROTACION',
      spaceId: new Types.ObjectId(),
      associationActive: true,
      credentialHash: oldHash,
      credentialRevokedAt: new Date('2026-01-01T00:00:00.000Z'),
      isEnabled: false,
    });
    mockDeviceLookup(device);
    jest.spyOn(device, 'save').mockResolvedValue(device);

    const result = await rotateDeviceCredential(String(device._id));

    expect(result).toMatchObject({ deviceId: String(device._id), credential: expect.any(String) });
    expect(result.credential).not.toBe(oldCredential);
    expect(device.credentialHash).toBe(
      crypto.createHash('sha256').update(result.credential).digest('hex'),
    );
    expect(device.credentialHash).not.toBe(oldHash);
    expect(device.credentialRevokedAt).toBeNull();
    expect(device.isEnabled).toBe(true);
    expect(device.credentialRotatedAt).toBeInstanceOf(Date);
    expect(result).not.toHaveProperty('credentialHash');
    await expect(verifyDeviceCredential(String(device._id), oldCredential)).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED',
    });
    await expect(verifyDeviceCredential(String(device._id), result.credential)).resolves.toBe(device);
  });

  it('revoca la credencial limpiando el hash y deshabilitando el dispositivo', async () => {
    const device = new IotDeviceModel({
      deviceCode: 'ESP32-REVOCAR',
      spaceId: new Types.ObjectId(),
      associationActive: true,
      credentialHash: 'hash-anterior',
    });
    mockDeviceLookup(device);
    const save = jest.spyOn(device, 'save').mockResolvedValue(device);

    await expect(revokeDeviceCredential(String(device._id))).resolves.toBeUndefined();

    expect(save).toHaveBeenCalledTimes(1);
    expect(device.credentialHash).toBeNull();
    expect(device.credentialRevokedAt).toBeInstanceOf(Date);
    expect(device.isEnabled).toBe(false);
    await expect(verifyDeviceCredential(String(device._id), 'hash-anterior')).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED',
    });
  });
});
