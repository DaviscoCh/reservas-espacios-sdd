import type { NextFunction, Request, Response } from 'express';
import { verifyDeviceCredential } from '../services/iot/iot-device.service';
import { HttpError } from '../utils/http-error';

/** Exige Authorization: Device <credencial> y nunca registra el secreto recibido. */
export async function authenticateIotDevice(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  const match = typeof header === 'string' ? /^Device\s+(.+)$/i.exec(header) : null;
  const credential = match?.[1]?.trim();
  if (!credential) {
    next(HttpError.unauthorized('Falta la credencial del dispositivo'));
    return;
  }

  try {
    await verifyDeviceCredential(String(req.params['deviceId']), credential);
    next();
  } catch (error: unknown) {
    next(error);
  }
}
