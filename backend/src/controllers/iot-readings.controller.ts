import type { Request, Response } from 'express';
import { processOccupancyReading } from '../services/iot/iot-reading.service';

/** POST /api/iot/devices/:deviceId/readings → acepta una lectura autenticada. */
export async function receiveIotReadingHandler(req: Request, res: Response): Promise<void> {
  const result = await processOccupancyReading(String(req.params['deviceId']), req.body);
  res.status(200).json({
    accepted: true,
    deviceId: result.deviceId,
    receivedAt: result.receivedAt.toISOString(),
  });
}
