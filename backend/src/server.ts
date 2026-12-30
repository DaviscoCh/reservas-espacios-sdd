import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import app from './app';
import { connectDatabase } from './config/database';
import { getConfig, getHttpsConfig } from './config/env';

export function createApiHttpsServer(certPath: string, keyPath: string) {
  return createServer(
    {
      cert: readFileSync(certPath),
      key: readFileSync(keyPath),
    },
    app,
  );
}

async function main(): Promise<void> {
  const config = getConfig();
  const httpsConfig = getHttpsConfig();
  const server = createApiHttpsServer(httpsConfig.certPath, httpsConfig.keyPath);

  await connectDatabase(config.mongodbUri);
  console.log('Conexión a MongoDB establecida');

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, () => {
      server.off('error', reject);
      resolve();
    });
  });
  console.log(`API de reservas escuchando en https://localhost:${config.port}/api`);
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error('No se pudo iniciar el servidor:', error);
    process.exit(1);
  });
}
