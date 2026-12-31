import { Router } from 'express';
import {
  listDevicesHandler,
  registerDeviceHandler,
  revokeDeviceCredentialHandler,
  rotateDeviceCredentialHandler,
  setDeviceAssociationHandler,
} from '../controllers/iot-devices.controller';
import { authenticateJwt } from '../middleware/authenticate-jwt';
import { authorizeRole } from '../middleware/authorize-role';

const iotRouter = Router();
const administratorsOnly = [authenticateJwt, authorizeRole('administrador')];

iotRouter.post('/devices', ...administratorsOnly, registerDeviceHandler);
iotRouter.get('/devices', ...administratorsOnly, listDevicesHandler);
iotRouter.patch('/devices/:deviceId/association', ...administratorsOnly, setDeviceAssociationHandler);
iotRouter.post('/devices/:deviceId/credential/rotate', ...administratorsOnly, rotateDeviceCredentialHandler);
iotRouter.delete('/devices/:deviceId/credential', ...administratorsOnly, revokeDeviceCredentialHandler);

export default iotRouter;
