# Plan de Implementación: Monitoreo IoT de Ocupación de Espacios

**Branch**: `feature/iot-ocupacion-espacios` | **Date**: 2026-12-29 | **Spec**: [spec.md](./spec.md)

**Input**: Especificación funcional de `specs/002-iot-ocupacion-espacios/spec.md`

## Summary

Integrar el monitoreo de ocupación física sin alterar las reglas ni el contrato de reservas existente. El backend Express recibirá reportes HTTPS autenticados de un ESP32 con sensor mmWave HLK-LD2410; MongoDB conservará la última lectura y un historial de transiciones. La aplicación Angular presentará por separado las reservas y la ocupación, y ofrecerá al administrador registro, asociación y monitoreo de dispositivos.

Las decisiones aprobadas fijan un dispositivo activo por espacio, reportes cada 10 segundos, estado de comunicación vencido a los 30 segundos, credenciales secretas individuales y HTTPS directo en Node. Las escrituras de una transición y su evento histórico usarán transacciones MongoDB; local y CI deberán ejecutar MongoDB como replica set.

## Technical Context

**Language/Version**: TypeScript 6.x y Node.js 24 para el backend; Angular 22 para la aplicación web; Arduino-ESP32 para el firmware del ESP32.

**Primary Dependencies**: Express 5, Mongoose 9, RxJS y las dependencias Angular existentes. Para HTTPS y credenciales se usarán los módulos integrados `node:https` y `node:crypto`. En el ESP32 se usará el cliente HTTPS del framework Arduino-ESP32 y UART para el LD2410. No se propone agregar dependencias npm.

**Storage**: MongoDB 7 con replica set en entornos local y CI para soportar transacciones. Se conservarán los modelos y colecciones actuales de espacios, usuarios y reservas.

**Testing**: Jest y Supertest para pruebas backend unitarias, de contrato e integración; integración con MongoDB real mediante `MONGODB_TEST_URI`; Vitest mediante `npm run test:ci` del frontend. La validación física se realizará con ESP32 y LD2410.

**Target Platform**: Backend Node.js y aplicación web Angular; un ESP32 con Wi-Fi y sensor HLK-LD2410 en la red de demostración. El ESP32 validará la CA del servidor; el backend cargará certificado y clave externos.

**Project Type**: Aplicación web Angular + API REST Express/Mongoose, ampliada con firmware de dispositivo embebido bajo `iot/`.

**Performance Goals**: El dispositivo reporta al menos cada 10 segundos. A los 30 segundos sin un reporte válido, el dispositivo se marca sin comunicación reciente y la ocupación se expone como desconocida. No se define un SLA adicional de latencia o concurrencia para el prototipo.

**Constraints**:
- Máximo un dispositivo con asociación activa por espacio; la unicidad se protegerá también en MongoDB.
- El estado de ocupación se mantiene separado de la disponibilidad por reservas. La falta de comunicación no significa desocupación.
- Las credenciales de dispositivo son únicas, revocables y nunca se devuelven en listados ni se escriben en logs.
- HTTPS no tendrá fallback a HTTP para el backend. Certificado y clave se proporcionan fuera del repositorio; el ESP32 no desactiva la validación del certificado.
- El contrato existente `GET /api/spaces/availability` y las reglas del primer parcial se conservan. La ocupación se consultará mediante un endpoint nuevo.
- Las transiciones de ocupación y su historial se guardan atómicamente. La configuración actual de MongoDB local y CI es standalone y deberá pasar a replica set.
- En la demostración se contempla un ESP32/LD2410 físico; el diseño soporta registrar dispositivos adicionales, uno por espacio.

**Scale/Scope**: Prototipo académico funcional; una unidad física de demostración, con capacidad lógica para asociar otros dispositivos a distintos espacios. No se plantea alta disponibilidad ni despliegue multi-instancia en esta fase.

## Constitution Check

| Gate | Estado | Evidencia |
|---|---|---|
| Especificación antes del código | PASS | La especificación existe en [spec.md](./spec.md); este plan no implementa código. |
| Stack de la aplicación | PASS | Angular, Node.js/Express, TypeScript y MongoDB/Mongoose se mantienen. |
| Pruebas y TDD | PASS | Se planifican pruebas Jest/Supertest y Vitest antes de los cambios funcionales; se incluyen regresiones de reservas. |
| Rama y revisión | PASS | Se conserva `feature/iot-ocupacion-espacios`; no se crean ramas, commits ni push. |
| Documentación en español | PASS | Los artefactos de planificación y contratos se redactan en español. |

**Revisión posterior al diseño**: PASS. La frontera IoT añade firmware solamente en el dispositivo físico; no sustituye el stack de la aplicación. Los reportes no escriben reservas ni cambian su disponibilidad.

## Project Structure

### Documentación de esta funcionalidad

```text
specs/002-iot-ocupacion-espacios/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── contracts/
    ├── iot-api.md
    └── occupancy-api.md
```

### Estructura de código existente y destino de implementación

```text
backend/
├── src/
│   ├── config/                 # Configuración actual; agregar rutas de certificado HTTPS
│   ├── controllers/            # Controladores existentes y nuevos controladores IoT/ocupación
│   ├── middleware/             # JWT/roles existentes y autenticación separada de dispositivos
│   ├── models/                 # Usuario, Espacio, Reserva; nuevos DispositivoIoT y EventoOcupacion
│   ├── routes/                 # Router /api existente; rutas IoT y ocupación
│   ├── services/
│   │   ├── auth/               # Autenticación existente, sin cambios de comportamiento
│   │   ├── reservations/       # Reglas existentes, sin cambios
│   │   ├── spaces/             # Disponibilidad existente y consulta de ocupación separada
│   │   └── iot/                # Credenciales, asociaciones, reportes e historial
│   ├── app.ts                  # Express reutilizable por Supertest
│   └── server.ts               # Servidor HTTPS Node con certificado/clave externos
└── tests/
    ├── unit/
    ├── contract/
    └── integration/
frontend/src/app/
├── core/                       # Sesión JWT, interceptor y guards existentes
└── features/
    ├── availability/           # Presentación independiente de reservas y ocupación
    └── iot/                    # Administración y monitoreo para el rol administrador
frontend/proxy.conf.json        # Proxy local a HTTPS con CA de desarrollo confiable
iot/esp32-ld2410/               # Firmware Arduino-ESP32 de la demostración física
```

**Structure Decision**: Se conserva la estructura real del monorepo: `backend/src` y `backend/tests` para la API, `frontend/src/app` para Angular y una frontera `iot/esp32-ld2410` para el firmware. La API mantiene el middleware JWT y autorización por rol para usuarios; el dispositivo usa una ruta y autenticador propios. No se cambia el modelo de Reserva ni la respuesta de disponibilidad del primer parcial.

## Estrategia de pruebas

Las pruebas de reglas críticas se escribirán primero y se ejecutarán contra el código sin cambios para comprobar que fallan por la funcionalidad ausente.

- **Unitarias backend (`backend/tests/unit`)**: validar estados aceptados, credencial ausente/incorrecta/revocada, creación/rotación de secretos, transición frente a reporte repetido y límites exactos de frescura (`<30 s` conectado, `>=30 s` desconocido).
- **Contrato API (`backend/tests/contract`)**: probar acceso sin JWT, roles `solicitante`/`administrador`, credencial `Device` inválida, cargas malformadas, respuestas de registro/rotación sin secretos en listados y conflictos de asociación.
- **Integración MongoDB (`backend/tests/integration`)**: con replica set real, verificar índice único parcial ante asociaciones concurrentes; transacción de estado+evento y rollback; timeout sin evento de ocupación; recuperación al siguiente reporte; rotación/revocación de credenciales.
- **Seguridad TLS**: probar cliente con CA/nombre válido y confirmar rechazo con CA o identidad incorrecta; verificar que claves y credenciales no se registran ni se exponen por endpoints administrativos.
- **Frontend (Vitest)**: verificar los cuatro estados combinados, ocupación desconocida al fallar/expirar la consulta IoT sin ocultar disponibilidad, guardas administrativas y cancelación de polling al salir de la vista.
- **Regresión**: ejecutar íntegros los tests actuales de reservas, autenticación, permisos y disponibilidad; conservar el contrato de `GET /api/spaces/availability`.
- **Prueba física de aceptación**: ESP32/LD2410 reportando cada 10 segundos; desconexión superior a 30 segundos se muestra como desconocida; al restaurar Wi-Fi vuelve a estado vigente sin reproducir lecturas antiguas.

## Complexity Tracking

| Excepción | Por qué es necesaria | Alternativa más simple rechazada |
|---|---|---|
| Firmware Arduino-ESP32 fuera del stack web | El ESP32 físico requiere firmware embebido para leer el LD2410 y emitir HTTPS; el backend y frontend continúan en el stack constitucional. | Intentar ejecutar Node.js/Angular en la placa no es viable; no agregar firmware dejaría sin demostración el requisito IoT físico. |
| Replica set en MongoDB local/CI | Las transacciones garantizan que el último estado y cada transición histórica se confirmen juntos. | Escrituras separadas pueden dejar estado e historial discordantes ante un fallo intermedio. |

