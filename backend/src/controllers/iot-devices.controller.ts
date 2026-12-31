import type { Request, Response } from 'express';
import {
  listDevices,
  parseAssociationInput,
  registerDevice,
  revokeDeviceCredential,
  rotateDeviceCredential,
  setDeviceAssociation,
} from '../services/iot/iot-device.service';

/** POST /api/iot/devices → registra un dispositivo y emite su credencial una sola vez. */
export async function registerDeviceHandler(req: Request, res: Response): Promise<void> {
  const result = await registerDevice(req.body);
  res.status(201).json({ ...result.device, credential: result.credential });
}

/** GET /api/iot/devices → lista únicamente datos no secretos de los dispositivos. */
export async function listDevicesHandler(_req: Request, res: Response): Promise<void> {
  res.status(200).json(await listDevices());
}

/** PATCH /api/iot/devices/:deviceId/association → asocia o desasocia el dispositivo. */
export async function setDeviceAssociationHandler(req: Request, res: Response): Promise<void> {
  const spaceId = parseAssociationInput(req.body);
  res.status(200).json(await setDeviceAssociation(String(req.params['deviceId']), spaceId));
}

/** POST /api/iot/devices/:deviceId/credential/rotate → rota y devuelve la credencial nueva. */
export async function rotateDeviceCredentialHandler(req: Request, res: Response): Promise<void> {
  res.status(201).json(await rotateDeviceCredential(String(req.params['deviceId'])));
}

/** DELETE /api/iot/devices/:deviceId/credential → revoca la credencial. */
export async function revokeDeviceCredentialHandler(req: Request, res: Response): Promise<void> {
  await revokeDeviceCredential(String(req.params['deviceId']));
  res.status(204).send();
}
