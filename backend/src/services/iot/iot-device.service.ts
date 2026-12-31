import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Types } from 'mongoose';
import { IotDeviceModel, type IotDeviceDocument, type IotOccupancyState } from '../../models/iot-device.model';
import { SpaceModel } from '../../models/space.model';
import { HttpError } from '../../utils/http-error';

export type DeviceCommunication =
  | 'sin_dispositivo'
  | 'sin_lectura'
  | 'conectado'
  | 'sin_comunicacion_reciente'
  | 'deshabilitado';

export interface IotDeviceView {
  id: string;
  deviceCode: string;
  spaceId: string | null;
  associationActive: boolean;
  isEnabled: boolean;
  lastOccupancy: IotOccupancyState;
  lastReportedAt: string | null;
  communication: DeviceCommunication;
}

export interface RegisteredDevice {
  device: IotDeviceView;
  credential: string;
}

export interface RotatedDeviceCredential {
  deviceId: string;
  credential: string;
}

const MAX_DEVICE_CODE_LENGTH = 100;
const REPORT_TIMEOUT_MS = 30_000;
const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;

function requireObject(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw HttpError.badRequest('Debes enviar los datos del dispositivo');
  }
  return value as Record<string, unknown>;
}

function requireDeviceId(value: string): string {
  if (!OBJECT_ID_PATTERN.test(value)) {
    throw HttpError.notFound('El dispositivo no existe');
  }
  return value;
}

function requireSpaceId(value: unknown): string {
  if (typeof value !== 'string' || !OBJECT_ID_PATTERN.test(value)) {
    throw HttpError.badRequest('El identificador del espacio no es válido');
  }
  return value;
}

function hashCredential(credential: string): string {
  return createHash('sha256').update(credential).digest('hex');
}

function generateCredential(): string {
  return randomBytes(32).toString('base64url');
}

function communicationFor(device: IotDeviceDocument, now: number): DeviceCommunication {
  if (!device.isEnabled) return 'deshabilitado';
  if (!device.associationActive || !device.spaceId) return 'sin_dispositivo';
  if (!device.lastReportedAt) return 'sin_lectura';
  return now - device.lastReportedAt.getTime() < REPORT_TIMEOUT_MS
    ? 'conectado'
    : 'sin_comunicacion_reciente';
}

function toDeviceView(device: IotDeviceDocument, now = Date.now()): IotDeviceView {
  const communication = communicationFor(device, now);
  return {
    id: String(device._id),
    deviceCode: device.deviceCode,
    spaceId: device.spaceId ? String(device.spaceId) : null,
    associationActive: device.associationActive,
    isEnabled: device.isEnabled,
    lastOccupancy: communication === 'conectado' ? device.lastOccupancy : 'desconocido',
    lastReportedAt: device.lastReportedAt?.toISOString() ?? null,
    communication,
  };
}

async function findDevice(deviceId: string, includeCredential = false): Promise<IotDeviceDocument> {
  requireDeviceId(deviceId);
  let query = IotDeviceModel.findById(deviceId);
  if (includeCredential) query = query.select('+credentialHash');
  const device = await query;
  if (!device) {
    throw HttpError.notFound('El dispositivo no existe');
  }
  return device;
}

async function requireActiveSpace(spaceId: string) {
  const space = await SpaceModel.findById(requireSpaceId(spaceId));
  if (!space) {
    throw HttpError.notFound('El espacio no existe');
  }
  if (!space.isActive) {
    throw HttpError.conflict('No se puede asociar un dispositivo a un espacio desactivado');
  }
  return space;
}

export async function registerDevice(input: unknown): Promise<RegisteredDevice> {
  const data = requireObject(input);
  if (typeof data['deviceCode'] !== 'string') {
    throw HttpError.badRequest('El código del dispositivo es obligatorio');
  }
  const deviceCode = data['deviceCode'].trim().toUpperCase();
  if (deviceCode === '' || deviceCode.length > MAX_DEVICE_CODE_LENGTH) {
    throw HttpError.badRequest(`El código del dispositivo debe tener entre 1 y ${MAX_DEVICE_CODE_LENGTH} caracteres`);
  }
  const space = await requireActiveSpace(requireSpaceId(data['spaceId']));
  const credential = generateCredential();
  const device = await IotDeviceModel.create({
    deviceCode,
    spaceId: space._id,
    associationActive: true,
    credentialHash: hashCredential(credential),
    credentialRotatedAt: new Date(),
  });

  return { device: toDeviceView(device), credential };
}

export async function listDevices(): Promise<IotDeviceView[]> {
  const devices = await IotDeviceModel.find({}).sort({ deviceCode: 1 });
  const now = Date.now();
  return devices.map((device) => toDeviceView(device, now));
}

export function parseAssociationInput(input: unknown): string | null {
  const data = requireObject(input);
  if (!Object.prototype.hasOwnProperty.call(data, 'spaceId')) {
    throw HttpError.badRequest('Indica el espacio al que asociar el dispositivo o null para desasociarlo');
  }
  if (data['spaceId'] === null) return null;
  if (typeof data['spaceId'] !== 'string') {
    throw HttpError.badRequest('El identificador del espacio no es válido');
  }
  return requireSpaceId(data['spaceId']);
}

export async function setDeviceAssociation(deviceId: string, spaceId: string | null): Promise<IotDeviceView> {
  const device = await findDevice(deviceId);
  let nextSpaceId: Types.ObjectId | undefined;

  if (spaceId !== null) {
    const space = await requireActiveSpace(spaceId);
    const nextId = String(space._id);
    if (String(device.spaceId ?? '') !== nextId || !device.associationActive) {
      const existing = await IotDeviceModel.exists({
        spaceId: space._id,
        associationActive: true,
        _id: { $ne: device._id },
      });
      if (existing) {
        throw HttpError.conflict('El espacio ya tiene un dispositivo asociado');
      }
    }
    nextSpaceId = space._id;
  }

  const changed = String(device.spaceId ?? '') !== String(nextSpaceId ?? '') ||
    device.associationActive !== (nextSpaceId !== undefined);
  if (changed) {
    if (nextSpaceId) {
      device.spaceId = nextSpaceId;
    } else {
      device.set('spaceId', undefined);
    }
    device.associationActive = nextSpaceId !== undefined;
    device.lastOccupancy = 'desconocido';
    device.lastReportedAt = null;
    await device.save();
  }
  return toDeviceView(device);
}

export async function rotateDeviceCredential(deviceId: string): Promise<RotatedDeviceCredential> {
  const device = await findDevice(deviceId, true);
  const credential = generateCredential();
  device.credentialHash = hashCredential(credential);
  device.credentialRotatedAt = new Date();
  device.credentialRevokedAt = null;
  device.isEnabled = true;
  await device.save();
  return { deviceId: String(device._id), credential };
}

export async function revokeDeviceCredential(deviceId: string): Promise<void> {
  const device = await findDevice(deviceId, true);
  device.credentialHash = null;
  device.credentialRevokedAt = new Date();
  device.isEnabled = false;
  await device.save();
}

export async function verifyDeviceCredential(deviceId: string, credential: string): Promise<IotDeviceDocument> {
  if (!OBJECT_ID_PATTERN.test(deviceId) || typeof credential !== 'string' || credential.length === 0) {
    throw HttpError.unauthorized();
  }
  const device = await IotDeviceModel.findById(deviceId).select('+credentialHash');
  if (!device || !device.isEnabled || !device.associationActive || !device.spaceId || !device.credentialHash) {
    throw HttpError.unauthorized();
  }

  const expected = Buffer.from(device.credentialHash, 'hex');
  const candidate = Buffer.from(hashCredential(credential), 'hex');
  if (expected.length !== candidate.length || !timingSafeEqual(expected, candidate)) {
    throw HttpError.unauthorized();
  }
  return device;
}
