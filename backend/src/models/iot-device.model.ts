import { Schema, model, type HydratedDocument, type Types } from 'mongoose';

export const IOT_OCCUPANCY_STATES = ['ocupado', 'desocupado', 'desconocido'] as const;
export type IotOccupancyState = (typeof IOT_OCCUPANCY_STATES)[number];

export interface IIotDevice {
  deviceCode: string;
  spaceId?: Types.ObjectId;
  associationActive: boolean;
  credentialHash: string | null;
  credentialRotatedAt: Date;
  credentialRevokedAt: Date | null;
  isEnabled: boolean;
  lastOccupancy: IotOccupancyState;
  lastReportedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const iotDeviceSchema = new Schema<IIotDevice>(
  {
    deviceCode: {
      type: String,
      required: [true, 'El código del dispositivo es obligatorio'],
      trim: true,
      uppercase: true,
    },
    spaceId: { type: Schema.Types.ObjectId, ref: 'Espacio' },
    associationActive: { type: Boolean, default: false },
    credentialHash: { type: String, default: null, select: false },
    credentialRotatedAt: { type: Date, default: Date.now, required: true },
    credentialRevokedAt: { type: Date, default: null },
    isEnabled: { type: Boolean, default: true },
    lastOccupancy: {
      type: String,
      enum: { values: IOT_OCCUPANCY_STATES, message: 'El estado de ocupación no es válido' },
      default: 'desconocido',
    },
    lastReportedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    collection: 'dispositivos_iot',
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        ret['id'] = String(ret['_id']);
        delete ret['_id'];
        delete ret['__v'];
        delete ret['credentialHash'];
        return ret;
      },
    },
  },
);

iotDeviceSchema.index({ deviceCode: 1 }, { unique: true });
iotDeviceSchema.index(
  { spaceId: 1 },
  {
    unique: true,
    partialFilterExpression: { associationActive: true, spaceId: { $exists: true } },
  },
);

export type IotDeviceDocument = HydratedDocument<IIotDevice>;
export const IotDeviceModel = model<IIotDevice>('DispositivoIoT', iotDeviceSchema);
