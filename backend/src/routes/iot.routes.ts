import { Router } from 'express';
import {
  listDevicesHandler,
  registerDeviceHandler,
  revokeDeviceCredentialHandler,
  rotateDeviceCredentialHandler,
  setDeviceAssociationHandler,
} from '../controllers/iot-devices.controller';
import { receiveIotReadingHandler } from '../controllers/iot-readings.controller';
import { authenticateIotDevice } from '../middleware/authenticate-iot-device';
import { authenticateJwt } from '../middleware/authenticate-jwt';
import { authorizeRole } from '../middleware/authorize-role';

const iotRouter = Router();
const administratorsOnly = [authenticateJwt, authorizeRole('administrador')];

iotRouter.post('/devices', ...administratorsOnly, registerDeviceHandler);
iotRouter.get('/devices', ...administratorsOnly, listDevicesHandler);
iotRouter.patch('/devices/:deviceId/association', ...administratorsOnly, setDeviceAssociationHandler);
iotRouter.post('/devices/:deviceId/credential/rotate', ...administratorsOnly, rotateDeviceCredentialHandler);
iotRouter.delete('/devices/:deviceId/credential', ...administratorsOnly, revokeDeviceCredentialHandler);
iotRouter.post('/devices/:deviceId/readings', authenticateIotDevice, receiveIotReadingHandler);

export default iotRouter;
