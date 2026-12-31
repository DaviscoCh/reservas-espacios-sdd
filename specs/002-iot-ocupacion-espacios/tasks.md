---
description: "Tareas de implementación para el monitoreo IoT de ocupación"
---

# Tasks: Monitoreo IoT de Ocupación de Espacios

**Input**: Artefactos de diseño en `specs/002-iot-ocupacion-espacios/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: Incluidos antes de la implementación conforme a la Constitución, el enfoque TDD del plan y los escenarios de prueba explícitos de la especificación.

**Organización**: Las tareas están agrupadas por historia de usuario. US2 y US3 se adelantan dentro de P1 por ser dependencias técnicas de la consulta combinada US1.

## Phase 1: Setup (Preparación de pruebas e infraestructura)

**Purpose**: Escribir primero las verificaciones de los prerrequisitos técnicos compartidos.

- [x] T001 [P] Agregar una prueba de integración de HTTPS que acepte CA y SAN confiables y rechace CA o identidad incorrectas en `backend/tests/integration/https-server.integration.test.ts`.
- [x] T002 [P] Agregar una prueba de integración que verifique transacciones multi-documento con el replica set configurado en `backend/tests/integration/database.integration.test.ts`.

---

## Phase 2: Foundational (Infraestructura compartida)

**Purpose**: Configurar transporte seguro, MongoDB transaccional y modelos comunes antes de las historias.

- [x] T003 Configurar MongoDB 7 como replica set `rs0` para CI en `.github/workflows/pull-request.yml` (iniciar con `--replSet rs0` y ejecutar `rs.initiate()` antes de las pruebas), preparar la URI con `replicaSet=rs0` en `backend/tests/helpers/database.ts` y documentar el inicio local en `specs/002-iot-ocupacion-espacios/quickstart.md`.
- [x] T004 Añadir lectura y validación de `HTTPS_CERT_PATH` y `HTTPS_KEY_PATH` como rutas externas obligatorias para el servidor en `backend/src/config/env.ts`.
- [x] T005 Sustituir `app.listen` por un servidor `node:https` que cargue el certificado y la clave configurados, falle explícitamente si faltan y no ofrezca fallback HTTP en `backend/src/server.ts`.
- [x] T006 Cambiar el destino del proxy de desarrollo a HTTPS y mantener la validación del certificado (`secure: true`) en `frontend/proxy.conf.json`; documentar la CA de desarrollo confiable en `specs/002-iot-ocupacion-espacios/quickstart.md`.
- [x] T007 [P] Crear pruebas unitarias para validaciones, valores iniciales e índices de `DispositivoIoT` y `EventoOcupacion` en `backend/tests/unit/iot-models.unit.test.ts`.
- [x] T008 Implementar `DispositivoIoT` y `EventoOcupacion` en `backend/src/models/iot-device.model.ts` y `backend/src/models/occupancy-event.model.ts`, respetando literalmente estas restricciones de `data-model.md`: `deviceCode` es “Obligatorio, normalizado y único”; `spaceId` es “ObjectId opcional”; `associationActive` indica que “solo puede existir una por espacio”; `credentialHash` es “Texto o nulo”; `credentialRevokedAt` es “Fecha o nulo”; `lastOccupancy` admite `ocupado`, `desocupado` o `desconocido`; `lastReportedAt` es “Fecha completa o nulo”; `receivedAt` es hora UTC asignada por el backend e `EventoOcupacion.spaceId` es inmutable. Declarar el índice parcial único por `spaceId` para asociaciones activas.

**Checkpoint**: TLS, replica set y modelos compartidos disponibles; las historias pueden comenzar.

---

## Phase 3: User Story 2 - Registrar y asociar dispositivos IoT (Priority: P1)

**Goal**: El administrador registra dispositivos, obtiene una credencial de una sola exhibición y gestiona la asociación única por espacio.

**Independent Test**: Con un administrador autenticado, registrar un dispositivo en un espacio existente, comprobar que la credencial no vuelve a aparecer en listados, rechazar identificador/asociación duplicados y confirmar que un solicitante no puede administrar dispositivos.

### Tests for User Story 2

- [x] T009 [P] [US2] Crear pruebas de contrato para `POST /api/iot/devices`, `GET /api/iot/devices`, `PATCH /api/iot/devices/:deviceId/association`, rotación y revocación de credenciales, incluidos los permisos y errores definidos en `backend/tests/contract/iot-devices.contract.test.ts`.
- [x] T010 [P] [US2] Crear pruebas de integración para alta, asociación, desasociación, sustitución, índice único concurrente e integridad de reservas en `backend/tests/integration/iot-devices.integration.test.ts`.
- [x] T011 [P] [US2] Probar generación criptográfica, almacenamiento solo del hash, emisión de secreto una sola vez, comparación de tiempo constante, rotación que invalida el anterior y revocación que limpia el hash y deshabilita el dispositivo en `backend/tests/unit/iot-device-service.unit.test.ts`.
- [x] T012 [P] [US2] Crear pruebas del panel de administración para registro, asociación, presentación única de la credencial, rotación, revocación y errores en `frontend/src/app/features/iot/iot-admin-page.component.spec.ts`.

### Implementation for User Story 2

- [x] T013 [US2] Implementar registro, asociación/desasociación, generación/verificación de credenciales, rotación y revocación en `backend/src/services/iot/iot-device.service.ts`; respetar el índice único parcial y conservar los eventos previos al sustituir una asociación.
- [x] T014 [US2] Implementar controlador y rutas administrativas para registro, listado, asociación y ciclo de vida de credenciales en `backend/src/controllers/iot-devices.controller.ts`, `backend/src/routes/iot.routes.ts` y `backend/src/routes/index.ts`, reutilizando JWT y rol `administrador`.
- [x] T015 [US2] Implementar el cliente API y la pantalla de gestión de dispositivos en `frontend/src/app/features/iot/iot-api.service.ts`, `frontend/src/app/features/iot/iot-admin-page.component.ts`, `frontend/src/app/features/iot/iot-admin-page.component.html` y `frontend/src/app/features/iot/iot-admin-page.component.css`; no persistir ni volver a mostrar el secreto emitido.
- [x] T016 [US2] Registrar la pantalla de gestión bajo una ruta protegida por el rol `administrador` en `frontend/src/app/app.routes.ts`.

**Checkpoint**: El administrador puede aprovisionar y sustituir dispositivos sin alterar espacios ni reservas.

---

## Phase 4: User Story 3 - Recibir y conservar lecturas autenticadas (Priority: P1)

**Goal**: Aceptar reportes válidos de dispositivos aprovisionados, autenticar cada solicitud y guardar transiciones con historial atómico.

**Independent Test**: Enviar reportes válidos, repetidos, malformados, no autenticados y revocados; solo las lecturas válidas actualizan la última recepción y únicamente las transiciones crean eventos.

### Tests for User Story 3

- [ ] T017 [P] [US3] Crear pruebas unitarias para autenticación `Authorization: Device`, estados permitidos, asociación activa, dispositivo habilitado y deduplicación de transiciones en `backend/tests/unit/iot-reading-service.unit.test.ts`.
- [ ] T018 [P] [US3] Crear pruebas de contrato de `POST /api/iot/devices/:deviceId/readings` para credencial válida/ausente/incorrecta/revocada, payload inválido, dispositivo desconocido o desasociado y respuesta con hora UTC del backend en `backend/tests/contract/iot-readings.contract.test.ts`.
- [ ] T019 [P] [US3] Crear pruebas de integración con replica set para atomicidad estado-evento, rollback, heartbeat del mismo estado sin evento duplicado, rechazo sin mutaciones y recuperación con el siguiente reporte válido en `backend/tests/integration/iot-readings.integration.test.ts`.

### Implementation for User Story 3

- [ ] T020 [US3] Implementar autenticación IoT separada de JWT y validación de reportes en `backend/src/middleware/authenticate-iot-device.ts` y `backend/src/services/iot/iot-reading.service.ts`; nunca registrar secretos y actualizar estado más evento dentro de una transacción.
- [ ] T021 [US3] Implementar el controlador de reportes y montar la ruta de lecturas bajo `/api/iot` en `backend/src/controllers/iot-readings.controller.ts` y `backend/src/routes/iot.routes.ts`; un reporte repetido solo debe actualizar `lastReportedAt`.
- [ ] T022 [P] [US3] Confirmar la variante física de ESP32, el pinout UART y los niveles eléctricos compatibles con el LD2410 antes del cableado, y documentar el mapeo validado y advertencias en `iot/esp32-ld2410/README.md`.
- [ ] T023 [US3] Implementar en `iot/esp32-ld2410/esp32-ld2410.ino` la lectura UART del LD2410 y la conversión validada de presencia a `ocupado`/`desocupado`/`desconocido`, sin inventar un estado ante datos inválidos del sensor.
- [ ] T024 [US3] Implementar en `iot/esp32-ld2410/esp32-ld2410.ino` el envío HTTPS validando la CA, la credencial `Device` configurada manualmente, el reporte periódico cada 10 segundos y la reconexión Wi-Fi que transmite el estado actual sin reproducir lecturas antiguas; añadir plantilla sin secretos en `iot/esp32-ld2410/device_config.example.h` e ignorar la configuración real en `.gitignore`.
- [ ] T025 [US3] Ejecutar y documentar la aceptación física ESP32/LD2410 —reporte periódico, rechazo TLS con CA no confiable, desconexión superior a 30 segundos y recuperación— en `specs/002-iot-ocupacion-espacios/quickstart.md`.

**Checkpoint**: El dispositivo físico reporta por HTTPS; las lecturas inválidas no cambian el estado ni el historial.

---

## Phase 5: User Story 1 - Consultar ocupación y disponibilidad combinadas (Priority: P1)

**Goal**: El solicitante consulta por separado ocupación física y reserva vigente, y distingue las cuatro combinaciones sin mostrar desocupación inferida.

**Independent Test**: Con reservas y lecturas de prueba, verificar `reservado y ocupado`, `reservado y no ocupado`, `ocupado sin reserva` y `libre`; sin dispositivo o con lectura vencida, mantener la reserva y mostrar ocupación desconocida.

### Tests for User Story 1

- [ ] T026 [P] [US1] Crear pruebas unitarias de la consulta de ocupación, las cuatro combinaciones de reserva/ocupación y el límite exacto de vigencia (`<30 s` vigente; `>=30 s` desconocida) en `backend/tests/unit/occupancy-service.unit.test.ts`.
- [ ] T027 [P] [US1] Crear pruebas de contrato de `GET /api/spaces/occupancy` para roles, reserva evaluada en `asOf`, ausencia de dispositivo, lectura vencida y error explícito en `backend/tests/contract/spaces-occupancy.contract.test.ts`.
- [ ] T028 [P] [US1] Crear pruebas de integración para combinar espacios, reservas y dispositivos y confirmar que la falta de comunicación no inserta eventos ni modifica reservas en `backend/tests/integration/spaces-occupancy.integration.test.ts`.
- [ ] T029 [P] [US1] Extender las pruebas de disponibilidad Angular para los cuatro estados, ocupación desconocida y fallo de consulta IoT sin ocultar reservas en `frontend/src/app/features/availability/availability-page.component.spec.ts`.

### Implementation for User Story 1

- [ ] T030 [US1] Implementar `occupancy.service.ts` en `backend/src/services/spaces/occupancy.service.ts` para calcular reserva vigente al instante de consulta, estado físico y comunicación independientemente; a los 30 segundos o más devolver desconocido y no generar eventos.
- [ ] T031 [US1] Implementar controlador y ruta `GET /api/spaces/occupancy` en `backend/src/controllers/spaces-occupancy.controller.ts` y `backend/src/routes/spaces.routes.ts`; conservar sin cambios `GET /api/spaces/availability`.
- [ ] T032 [US1] Implementar el cliente separado para ocupación en `frontend/src/app/features/availability/occupancy-api.service.ts`; un error IoT no debe reemplazar ni ocultar los datos del cliente de disponibilidad existente en `frontend/src/app/features/availability/availability-api.service.ts`.
- [ ] T033 [US1] Actualizar `frontend/src/app/features/availability/availability-page.component.ts`, `frontend/src/app/features/availability/availability-page.component.html` y `frontend/src/app/features/availability/availability-page.component.css` para presentar reserva y ocupación por separado y nunca llamar “libre” a una ocupación desconocida.

**Checkpoint**: La consulta de solicitante distingue las cuatro combinaciones y no cambia el contrato de disponibilidad del primer parcial.

---

## Phase 6: User Story 4 - Monitorear espacios y dispositivos (Priority: P2)

**Goal**: El administrador consulta comunicación, última lectura e historial paginado para diagnosticar dispositivos y cambios.

**Independent Test**: Verificar estados conectado, sin lectura, sin comunicación reciente y deshabilitado; consultar historial ordenado y paginado; denegar el acceso administrativo a solicitantes.

### Tests for User Story 4

- [ ] T034 [P] [US4] Crear pruebas de contrato para el acceso administrativo a `GET /api/iot/spaces/:spaceId/history`, validación de espacio y paginación con `limit` de 1 a 100 (50 por defecto) y cursor `before` ISO-8601 UTC exclusivo en `backend/tests/contract/iot-monitoring.contract.test.ts`.
- [ ] T035 [P] [US4] Crear una prueba de integración explícita que consulte el historial del espacio después de asociar sucesivamente dos dispositivos y verifique que se devuelven los eventos de ambos, y que las reservas y eventos históricos permanecen después de desactivar el espacio y el dispositivo, en `backend/tests/integration/iot-monitoring.integration.test.ts`.
- [ ] T036 [P] [US4] Crear pruebas del panel para estado de comunicación, ocupación desconocida al vencer, historial paginado y cancelación del polling al abandonar la vista en `frontend/src/app/features/iot/iot-monitoring-page.component.spec.ts`.

### Implementation for User Story 4

- [ ] T037 [US4] Implementar consultas administrativas de estado y eventos por dispositivo y por espacio en `backend/src/services/iot/iot-monitoring.service.ts`, `backend/src/controllers/iot-monitoring.controller.ts` y `backend/src/routes/iot.routes.ts`; la consulta por espacio debe filtrar por el `spaceId` inmutable de los eventos e incluir dispositivos anteriores. Aceptar `limit` de 1 a 100 (50 por defecto) y `before` como cursor ISO-8601 UTC exclusivo, presentar cada página en orden cronológico y no crear eventos por falta de reportes.
- [ ] T038 [US4] Implementar panel Angular protegido para monitoreo e historial en `frontend/src/app/features/iot/iot-monitoring-page.component.ts`, `frontend/src/app/features/iot/iot-monitoring-page.component.html` y `frontend/src/app/features/iot/iot-monitoring-page.component.css`; actualizar la ruta administrativa en `frontend/src/app/app.routes.ts` y cancelar el polling RxJS de 10 segundos al salir.

**Checkpoint**: Solo administradores acceden al monitoreo; los solicitantes conservan su consulta de ocupación.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Validar la demostración completa, seguridad de comunicaciones y regresión del primer parcial.

- [ ] T039 Completar en `specs/002-iot-ocupacion-espacios/quickstart.md` la secuencia reproducible de aprovisionamiento, consulta, credencial revocada, desconexión, recuperación y verificación de que no se alteran reservas; incluir una prueba de usabilidad que mida que al menos el 95% de solicitantes distingue reserva y ocupación en menos de 60 segundos.
- [ ] T040 Ejecutar la regresión del primer parcial con `npm run test` y verificar los contratos y reglas de `backend/tests/contract/spaces-availability.contract.test.ts`, `backend/tests/contract/reservations-create.contract.test.ts`, `backend/tests/unit/reservations-overlap.unit.test.ts`, `backend/tests/integration/reservations-cancel-release.integration.test.ts` y `backend/tests/integration/auth-roles.integration.test.ts`.
- [ ] T041 Ejecutar `npm run build` y `npm run test` desde la raíz con MongoDB replica set configurado; verificar además las pruebas de TLS, las rutas protegidas y que ningún secreto aparezca en respuestas de listado, historial o logs, según `backend/tests/integration/https-server.integration.test.ts` y `backend/tests/contract/iot-devices.contract.test.ts`.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: Sin dependencias. T001 y T002 pueden prepararse en paralelo; son pruebas previas a configurar HTTPS y transacciones.
- **Foundational (Phase 2)**: Depende de Setup; debe completar replica set, HTTPS y modelos antes de las historias.
- **US2 (Phase 3, P1)**: Depende de Foundational; provee el registro, las asociaciones y las credenciales requeridas por el dispositivo.
- **US3 (Phase 4, P1)**: Depende de Foundational y del aprovisionamiento de US2. La validación del pinout físico precede al cableado y la prueba de hardware.
- **US1 (Phase 5, P1)**: Depende de US2 y US3 para demostrar estados con lecturas físicas y reservas; su servicio también se puede probar con fixtures aislados.
- **US4 (Phase 6, P2)**: Depende de US2 y US3 para mostrar dispositivos y eventos, incluida la consulta por espacio de transiciones de dispositivos sustituidos. Tras esas dependencias puede desarrollarse en paralelo con US1 si hay capacidad.
- **Polish (Phase 7)**: Depende de las historias que integran la demostración y la consulta de extremo a extremo.

### User Story Dependencies

- **US2 (P1)**: Comienza después de Foundational; no depende de otra historia.
- **US3 (P1)**: Comienza después de Foundational; la demostración completa requiere un dispositivo registrado y credencial emitida por US2.
- **US1 (P1)**: Requiere la asociación de US2 y lecturas válidas de US3 para verificar las cuatro combinaciones con datos reales.
- **US4 (P2)**: Requiere datos de dispositivos/lecturas de US2 y US3; consulta eventos por el `spaceId` histórico e inmutable para incluir dispositivos sustituidos. Puede implementarse en paralelo con US1 una vez disponible ese flujo.

### Parallel Opportunities

- **Setup**: T001 y T002 prueban subsistemas separados.
- **US2**: T009–T012 son pruebas independientes en archivos distintos; implementación backend y Angular puede repartirse una vez fijado el contrato.
- **US3**: T017–T019 son pruebas unitarias, de contrato e integración independientes; firmware puede avanzar en paralelo con el backend después de confirmar hardware.
- **US1**: T026–T029 son pruebas de capas separadas; backend y frontend pueden implementarse en paralelo una vez definidos los contratos.
- **US4**: T034–T036 permiten trabajo paralelo en pruebas de contrato, integración de backend y frontend; requieren que US2/US3 establezcan los datos.

### Parallel Examples

```text
US2: T009 (contratos API) || T010 (asociación MongoDB) || T011 (credenciales) || T012 (panel)
US3: T017 (reglas unidad) || T018 (contrato de reporte) || T019 (atomicidad)
US1: T026 (servicio) || T027 (contrato HTTP) || T028 (integración) || T029 (vista Angular)
US4: T034 (contrato) || T035 (historial/retención e integración) || T036 (panel Angular)
```

## Implementation Strategy

### MVP vertical

US1 no puede demostrarse completamente sin dispositivos asociados ni lecturas, por lo que el MVP mínimo es el incremento dependiente **US2 + US3 + US1**: aprovisionar un dispositivo, recibir lecturas seguras del ESP32/LD2410 y consultar ocupación junto con reservas sin alterar el contrato existente. US4 es el siguiente incremento P2 para el monitoreo administrativo detallado.

### Entrega incremental

1. Completar Setup y Foundational, incluidos TLS y MongoDB replica set.
2. Completar US2 y verificar altas, asociación única, roles y credenciales.
3. Completar US3 y validar reportes autenticados, transacciones y dispositivo físico.
4. Completar US1 y verificar las cuatro combinaciones, desconocido por timeout y regresión de disponibilidad.
5. Completar US4 y validar panel/historial/paginación.
6. Completar Polish, pruebas completas y regresión de las funcionalidades del primer parcial.

## Notes

- Todas las tareas permanecen sin marcar; este documento planifica, no ejecuta la implementación.
- `[P]` indica tareas que pueden realizarse en paralelo en archivos/capas separadas, una vez satisfechas sus dependencias.
- Las pruebas automatizadas de backend y frontend siguen el enfoque test-first; la verificación física del sensor requiere el hardware y confirmar su variante/pinout antes del cableado.
- No se agregan dependencias npm al plan; HTTPS y criptografía reutilizan módulos integrados de Node.js.
- No se incluyen tareas de commits, push ni modificación de `specs/001-space-reservations/spec.md`.
