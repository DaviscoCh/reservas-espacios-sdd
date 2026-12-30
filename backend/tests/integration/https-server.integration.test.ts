import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { get as getHttp } from "node:http";
import { get as getHttps, type Server } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApiHttpsServer } from "../../src/server";

describe("transporte HTTPS de la API", () => {
  let directory: string;
  let server: Server;
  let port: number;
  let trustedCa: Buffer;
  let untrustedCa: Buffer;

  beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), "iot-https-test-"));
    const openssl = process.env["OPENSSL_BIN"] ?? "openssl";
    const caKey = join(directory, "test-ca.key");
    const caCertificate = join(directory, "test-ca.pem");
    const untrustedCaKey = join(directory, "untrusted-ca.key");
    const untrustedCaCertificate = join(directory, "untrusted-ca.pem");
    const serverKey = join(directory, "server.key");
    const serverRequest = join(directory, "server.csr");
    const serverCertificate = join(directory, "server.pem");
    const extensions = join(directory, "server-extensions.cnf");

    const runOpenSsl = (args: string[]): void => {
      execFileSync(openssl, args, { stdio: "ignore" });
    };

    runOpenSsl([
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      caKey,
      "-out",
      caCertificate,
      "-days",
      "1",
      "-subj",
      "/CN=IoT Integration Test CA",
      "-addext",
      "basicConstraints=critical,CA:TRUE",
      "-addext",
      "keyUsage=critical,keyCertSign,cRLSign",
    ]);
    runOpenSsl([
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      untrustedCaKey,
      "-out",
      untrustedCaCertificate,
      "-days",
      "1",
      "-subj",
      "/CN=Untrusted IoT Integration Test CA",
      "-addext",
      "basicConstraints=critical,CA:TRUE",
      "-addext",
      "keyUsage=critical,keyCertSign,cRLSign",
    ]);
    runOpenSsl([
      "req",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      serverKey,
      "-out",
      serverRequest,
      "-subj",
      "/CN=localhost",
    ]);
    writeFileSync(
      extensions,
      "subjectAltName=DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\nkeyUsage=digitalSignature,keyEncipherment\n",
    );
    runOpenSsl([
      "x509",
      "-req",
      "-in",
      serverRequest,
      "-CA",
      caCertificate,
      "-CAkey",
      caKey,
      "-CAcreateserial",
      "-out",
      serverCertificate,
      "-days",
      "1",
      "-sha256",
      "-extfile",
      extensions,
    ]);

    trustedCa = readFileSync(caCertificate);
    untrustedCa = readFileSync(untrustedCaCertificate);
    server = createApiHttpsServer(serverCertificate, serverKey);
    await new Promise<void>((resolve, reject) => {
      server.listen(0, "127.0.0.1", () => resolve());
      server.once("error", reject);
    });

    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("No se pudo obtener el puerto HTTPS de prueba");
    }
    port = address.port;
  }, 30000);

  afterAll(async () => {
    if (server?.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
    if (directory) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("acepta un certificado confiable cuyo SAN coincide con el servidor", async () => {
    await expect(requestHealth(trustedCa, "localhost")).resolves.toBe(200);
  });

  it("rechaza un certificado firmado por una CA no confiable", async () => {
    await expect(requestHealth(untrustedCa, "localhost")).rejects.toMatchObject(
      {
        code: expect.any(String),
      },
    );
  });

  it("rechaza un nombre de servidor que no coincide con el SAN", async () => {
    await expect(
      requestHealth(trustedCa, "untrusted.example"),
    ).rejects.toMatchObject({
      code: "ERR_TLS_CERT_ALTNAME_INVALID",
    });
  });

  it("no acepta solicitudes HTTP sin TLS", async () => {
    await expect(requestPlainHttp()).rejects.toMatchObject({
      code: expect.any(String),
    });
  });

  function requestHealth(ca: Buffer, servername: string): Promise<number> {
    return new Promise((resolve, reject) => {
      const request = getHttps(
        {
          hostname: "127.0.0.1",
          port,
          path: "/api/health",
          ca,
          servername,
          rejectUnauthorized: true,
        },
        (response) => {
          response.resume();
          response.once("end", () => resolve(response.statusCode ?? 0));
        },
      );
      request.once("error", reject);
    });
  }

  function requestPlainHttp(): Promise<number> {
    return new Promise((resolve, reject) => {
      const request = getHttp(
        `http://127.0.0.1:${port}/api/health`,
        (response) => {
          response.resume();
          response.once("end", () => resolve(response.statusCode ?? 0));
        },
      );
      request.once("error", reject);
    });
  }
});
