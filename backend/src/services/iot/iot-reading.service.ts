import mongoose from 'mongoose';
import { IotDeviceModel, IOT_OCCUPANCY_STATES, type IotOccupancyState } from '../../models/iot-device.model';
import { OccupancyEventModel } from '../../models/occupancy-event.model';
import { HttpError } from '../../utils/http-error';

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;

function isOccupancyState(value: unknown): value is IotOccupancyState {
  return IOT_OCCUPANCY_STATES.some((state) => state === value);
}

export function parseReadingState(input: unknown): IotOccupancyState {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw HttpError.badRequest('Debes enviar el estado de ocupación');
  }
  const state = (input as Record<string, unknown>)['state'];
  if (!isOccupancyState(state)) {
    throw HttpError.badRequest('El estado debe ser ocupado, desocupado o desconocido');
  }
  return state;
}

export interface AcceptedOccupancyReading {
  deviceId: string;
  receivedAt: Date;
}

export async function processOccupancyReading(
  deviceId: string,
  input: unknown,
): Promise<AcceptedOccupancyReading> {
  const state = parseReadingState(input);
  if (!OBJECT_ID_PATTERN.test(deviceId)) {
    throw HttpError.unauthorized();
  }

  const session = await mongoose.startSession();
  let receivedAt: Date | undefined;
  try {
    await session.withTransaction(async () => {
      const device = await IotDeviceModel.findById(deviceId).session(session);
      if (!device || !device.isEnabled || !device.associationActive || !device.spaceId) {
        throw HttpError.unauthorized('El dispositivo no está habilitado o no tiene una asociación activa');
      }

      const now = new Date();
      const transition = device.lastOccupancy !== state;
      device.lastReportedAt = now;
      if (transition) {
        device.lastOccupancy = state;
      }
      await device.save({ session });

      if (transition) {
        await OccupancyEventModel.create(
          [
            {
              deviceId: device._id,
              spaceId: device.spaceId,
              state,
              receivedAt: now,
            },
          ],
          { session },
        );
      }
      receivedAt = now;
    });
  } finally {
    await session.endSession();
  }

  if (!receivedAt) {
    throw new Error('La transacción no confirmó la lectura de ocupación');
  }
  return { deviceId, receivedAt };
}
