import { Schema, model, type HydratedDocument, type Types } from 'mongoose';
import { IOT_OCCUPANCY_STATES, type IotOccupancyState } from './iot-device.model';

export interface IOccupancyEvent {
  deviceId: Types.ObjectId;
  spaceId: Types.ObjectId;
  state: IotOccupancyState;
  receivedAt: Date;
  createdAt: Date;
}

const occupancyEventSchema = new Schema<IOccupancyEvent>(
  {
    deviceId: { type: Schema.Types.ObjectId, ref: 'DispositivoIoT', required: true },
    spaceId: { type: Schema.Types.ObjectId, ref: 'Espacio', required: true, immutable: true },
    state: {
      type: String,
      enum: { values: IOT_OCCUPANCY_STATES, message: 'El estado de ocupación no es válido' },
      required: true,
    },
    receivedAt: { type: Date, default: Date.now, required: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'eventos_ocupacion',
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        ret['id'] = String(ret['_id']);
        delete ret['_id'];
        delete ret['__v'];
        return ret;
      },
    },
  },
);

occupancyEventSchema.index({ spaceId: 1, receivedAt: -1 });
occupancyEventSchema.index({ deviceId: 1, receivedAt: -1 });

export type OccupancyEventDocument = HydratedDocument<IOccupancyEvent>;
export const OccupancyEventModel = model<IOccupancyEvent>('EventoOcupacion', occupancyEventSchema);
