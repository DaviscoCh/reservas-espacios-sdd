import { getHttpsConfig } from '../../src/config/env';

describe('configuración HTTPS', () => {
  const originalCertPath = process.env['HTTPS_CERT_PATH'];
  const originalKeyPath = process.env['HTTPS_KEY_PATH'];

  afterEach(() => {
    if (originalCertPath === undefined) {
      delete process.env['HTTPS_CERT_PATH'];
    } else {
      process.env['HTTPS_CERT_PATH'] = originalCertPath;
    }
    if (originalKeyPath === undefined) {
      delete process.env['HTTPS_KEY_PATH'];
    } else {
      process.env['HTTPS_KEY_PATH'] = originalKeyPath;
    }
  });

  it('requiere rutas configuradas para el certificado y la clave', () => {
    delete process.env['HTTPS_CERT_PATH'];
    process.env['HTTPS_KEY_PATH'] = 'C:\\certificados\\api-key.pem';
    expect(() => getHttpsConfig()).toThrow('HTTPS_CERT_PATH');

    process.env['HTTPS_CERT_PATH'] = 'C:\\certificados\\api-cert.pem';
    delete process.env['HTTPS_KEY_PATH'];
    expect(() => getHttpsConfig()).toThrow('HTTPS_KEY_PATH');
  });

  it('devuelve las rutas externas configuradas sin valores por defecto', () => {
    process.env['HTTPS_CERT_PATH'] = 'C:\\certificados\\api-cert.pem';
    process.env['HTTPS_KEY_PATH'] = 'C:\\certificados\\api-key.pem';

    expect(getHttpsConfig()).toEqual({
      certPath: 'C:\\certificados\\api-cert.pem',
      keyPath: 'C:\\certificados\\api-key.pem',
    });
  });
});
