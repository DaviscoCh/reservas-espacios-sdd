# Feature Specification: Monitoreo IoT de Ocupación de Espacios

**Feature Branch**: `feature/iot-ocupacion-espacios`

**Created**: 2026-12-29

**Status**: Draft

**Input**: User description: "Integrar un sistema IoT para detectar y monitorear la ocupación física de los espacios reservables, permitiendo a administradores asociar dispositivos, recibir y consultar lecturas e historial, y a solicitantes conocer la ocupación física, sin alterar las reglas existentes de reservas, autenticación ni roles."

## Clarifications

### Session 2026-12-29

- Q: ¿Qué mecanismo debe autenticar las comunicaciones entre el dispositivo físico y el sistema? → A: Una credencial secreta única por dispositivo enviada en cada solicitud HTTPS, revocable individualmente.
- Q: ¿Cómo debería recibir el dispositivo físico su credencial inicial y cómo debería renovarse si se expone? → A: El administrador obtiene el secreto único al registrar el dispositivo, lo configura manualmente en el dispositivo físico y puede revocarlo o generar uno nuevo.
- Q: ¿Cuántos dispositivos activos deberían poder asociarse simultáneamente a un mismo espacio? → A: Un único dispositivo activo por espacio; para sustituirlo, se desactiva o reasocia el anterior.
- Q: ¿Cada cuánto debería reportar el dispositivo y cuánto tiempo sin recibir un reporte válido debe pasar para marcarlo como sin comunicación reciente? → A: El dispositivo reporta cada 10 segundos; tras 30 segundos sin reportes válidos, se considera sin comunicación reciente y la ocupación pasa a desconocida.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Consultar ocupación y disponibilidad combinadas (Priority: P1)

Como solicitante, quiero consultar la ocupación física y las reservas de un espacio por separado, para saber si está reservado, ocupado o disponible sin confundir una reserva con la presencia de personas.

**Why this priority**: Permite tomar decisiones informadas sin cambiar la disponibilidad que ya determinan las reservas.

**Independent Test**: Con espacios que tengan distintas combinaciones de reservas y lecturas físicas, un solicitante consulta el estado de cada uno y distingue correctamente ambos datos.

**Acceptance Scenarios**:

1. **Given** un espacio con una reserva cuyo horario incluye el momento de consulta y una lectura vigente que indica ocupación, **When** el solicitante consulta el espacio, **Then** el sistema lo identifica como reservado y ocupado.
2. **Given** un espacio con una reserva cuyo horario incluye el momento de consulta y una lectura vigente que indica ausencia de ocupación, **When** el solicitante consulta el espacio, **Then** el sistema lo identifica como reservado y no ocupado.
3. **Given** un espacio sin una reserva cuyo horario incluya el momento de consulta y con una lectura vigente que indica ocupación, **When** el solicitante consulta el espacio, **Then** el sistema lo identifica como ocupado sin reserva.
4. **Given** un espacio sin una reserva cuyo horario incluya el momento de consulta y con una lectura vigente que indica ausencia de ocupación, **When** el solicitante consulta el espacio, **Then** el sistema lo identifica como libre.
5. **Given** que el espacio no tiene una lectura vigente o no tiene un dispositivo asociado, **When** el solicitante consulta su estado, **Then** la ocupación se muestra como desconocida y no como ausencia de personas, mientras que la información de reservas se conserva.

---

### User Story 2 - Registrar y asociar dispositivos IoT (Priority: P1)

Como administrador, quiero registrar dispositivos IoT y asociarlos a espacios existentes, para habilitar la medición de ocupación en salas y canchas.

**Why this priority**: El monitoreo requiere dispositivos identificables y vinculados a los espacios que ya forman parte del catálogo.

**Independent Test**: Como administrador, registro un dispositivo válido, lo asocio a un espacio existente y compruebo que aparece asociado sin alterar los datos ni el estado de las reservas del espacio.

**Acceptance Scenarios**:

1. **Given** que el administrador está autenticado y existe un espacio, **When** registra un dispositivo con identificador válido y lo asocia al espacio, **Then** el dispositivo aparece asociado y disponible para comunicar lecturas.
2. **Given** que el administrador intenta registrar un identificador ya registrado, **When** confirma la operación, **Then** el sistema rechaza el duplicado y no modifica la asociación existente.
3. **Given** que un solicitante intenta registrar, asociar o modificar dispositivos, **When** realiza la operación, **Then** el sistema la rechaza sin cambiar dispositivos ni espacios.
4. **Given** que un administrador asocia un dispositivo a un espacio con reservas, **When** finaliza la asociación, **Then** las reservas existentes y las reglas de disponibilidad permanecen intactas.
5. **Given** que el administrador revoca la credencial de un dispositivo, **When** ese dispositivo intenta enviar una lectura, **Then** el sistema rechaza la comunicación sin afectar a otros dispositivos.
6. **Given** que el administrador registra un dispositivo, **When** el registro finaliza, **Then** el sistema le presenta una credencial secreta única para configurar manualmente el dispositivo físico.
7. **Given** que una credencial debe renovarse, **When** el administrador genera una nueva para el dispositivo, **Then** la credencial anterior deja de autenticar lecturas y los demás dispositivos siguen funcionando.
8. **Given** que un espacio ya tiene un dispositivo asociado activo, **When** el administrador intenta asociar otro dispositivo activo al mismo espacio, **Then** el sistema rechaza la asociación y conserva la asociación existente.
9. **Given** que el administrador desactiva o reasocia el dispositivo activo de un espacio, **When** asocia un dispositivo sustituto, **Then** el sustituto queda como único dispositivo activo del espacio y se conserva el historial anterior.

---

### User Story 3 - Recibir y conservar lecturas autenticadas (Priority: P1)

Como administrador, quiero que el sistema valide las comunicaciones de los dispositivos y guarde sus lecturas, para confiar en el estado de ocupación y conocer cuándo fue informado.

**Why this priority**: Los estados mostrados a solicitantes y administradores dependen de lecturas confiables y con fecha y hora trazables.

**Independent Test**: Se envían lecturas válidas, repetidas, malformadas y no autenticadas; se verifica que solo las válidas y autenticadas puedan actualizar el estado o el historial.

**Acceptance Scenarios**:

1. **Given** un dispositivo registrado y autenticado que envía una lectura válida, **When** el sistema la recibe, **Then** guarda el estado de ocupación y la fecha y hora de la lectura, y actualiza la última lectura válida del dispositivo.
2. **Given** una lectura autenticada cuyo estado difiere del estado vigente, **When** el sistema la acepta, **Then** agrega al historial el cambio con el espacio, dispositivo, estado y fecha y hora correspondientes.
3. **Given** una comunicación no autenticada, un dispositivo desconocido o una lectura inválida, **When** el sistema la recibe, **Then** la rechaza sin cambiar el estado vigente ni registrar un cambio de ocupación.
4. **Given** una lectura nueva con el mismo estado que la lectura vigente, **When** el sistema la acepta, **Then** actualiza la fecha y hora de la última lectura válida sin duplicar un evento de cambio de ocupación.

---

### User Story 4 - Monitorear espacios y dispositivos (Priority: P2)

Como administrador, quiero revisar el estado de ocupación de los espacios, la última comunicación y el historial de cambios, para detectar fallas de dispositivos y discrepancias con las reservas.

**Why this priority**: La supervisión ayuda a identificar problemas operativos sin atribuir a una lectura antigua un estado físico actual.

**Independent Test**: Se consultan espacios con dispositivos comunicándose, sin comunicación reciente y con cambios previos; se verifican el estado, la última lectura y el historial presentados.

**Acceptance Scenarios**:

1. **Given** un dispositivo que ha enviado un reporte válido en los últimos 30 segundos, **When** el administrador consulta el monitoreo, **Then** ve su estado de comunicación, la última lectura y el estado de ocupación reportado.
2. **Given** un dispositivo que no ha enviado un reporte válido durante 30 segundos o más, **When** el administrador consulta el monitoreo, **Then** el dispositivo aparece como desconectado o sin comunicación reciente y la ocupación aparece como desconocida, sin inferir que el espacio está vacío.
3. **Given** cambios de ocupación anteriores, **When** el administrador consulta el historial de un espacio, **Then** cada cambio se presenta en orden cronológico con su fecha y hora y dispositivo de origen.
4. **Given** un solicitante que intenta consultar el monitoreo administrativo o el historial restringido, **When** accede a esa función, **Then** el sistema deniega la operación según los roles existentes.

### Edge Cases

- Un dispositivo no asociado a un espacio no puede actualizar el estado de ocupación de ningún espacio.
- Si no hay una lectura previa, la ocupación se presenta como desconocida hasta recibir la primera lectura válida.
- Si no se recibe un reporte válido durante 30 segundos o más, el dispositivo aparece sin comunicación reciente y la ocupación pasa a desconocida; esto no se interpreta como espacio desocupado ni agrega por sí mismo un cambio físico al historial.
- Una lectura autenticada con un formato, identificador o valor de ocupación no permitido se rechaza y no sobrescribe la última lectura válida.
- Una lectura enviada con la credencial revocada de un dispositivo se rechaza y no modifica el estado ni el historial.
- Una lectura duplicada o repetida con el mismo estado no crea cambios de ocupación duplicados.
- El sistema rechaza una segunda asociación activa al mismo espacio hasta que la asociación anterior se desactive o reasocie.
- El momento de referencia para determinar si el espacio está reservado es el instante de la consulta; las reservas futuras o pasadas no cuentan como reservas vigentes en ese instante.
- Si el dispositivo informa un cambio mientras el espacio tiene o no tiene reserva activa, se actualiza únicamente la ocupación física; las reservas no se crean, cancelan ni modifican.
- Al desactivar un espacio conforme a las reglas existentes, su historial y reservas conservan la integridad; el dispositivo no puede convertirlo en reservable ni cambiar reglas de reservas.
- Los errores al registrar, asociar o consultar dispositivos deben ser comprensibles y no dejar asociaciones parciales.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: El sistema MUST permitir al administrador registrar dispositivos IoT con un identificador único, generar una credencial secreta única para cada dispositivo y asociarlos a espacios existentes.
- **FR-002**: El sistema MUST permitir al administrador consultar los dispositivos asociados y su estado de comunicación.
- **FR-003**: El sistema MUST autenticar cada comunicación IoT mediante una credencial secreta única por dispositivo, enviada sobre HTTPS, antes de aceptar sus lecturas.
- **FR-004**: El sistema MUST rechazar comunicaciones de dispositivos no registrados, no autenticados o con credenciales revocadas, y lecturas con datos inválidos, sin modificar estado ni historial.
- **FR-005**: El sistema MUST recibir y almacenar el estado de ocupación y la fecha y hora de cada lectura válida.
- **FR-006**: El sistema MUST conservar para cada dispositivo la fecha y hora de su última lectura válida.
- **FR-007**: El sistema MUST mantener un historial cronológico de cada cambio de ocupación aceptado, asociado al espacio, dispositivo y fecha y hora.
- **FR-008**: El sistema MUST diferenciar la ocupación física reportada de la disponibilidad derivada de las reservas activas existentes.
- **FR-009**: El sistema MUST identificar, cuando exista una lectura vigente, los estados reservado y ocupado, reservado y no ocupado, ocupado sin reserva, y libre (sin reserva y no ocupado), evaluando las reservas cuyo horario incluye el instante de consulta.
- **FR-010**: El sistema MUST mostrar la ocupación como desconocida cuando no exista una lectura vigente o no haya un dispositivo asociado, sin inferir que no hay personas.
- **FR-011**: El sistema MUST identificar un dispositivo como desconectado o sin comunicación reciente si no recibe un reporte válido durante 30 segundos o más, y mostrar la ocupación como desconocida, sin considerar la falta de comunicación como una lectura de desocupación.
- **FR-012**: El sistema MUST permitir al administrador consultar el estado de los espacios y dispositivos, la última lectura y el historial de cambios de ocupación.
- **FR-013**: El sistema MUST permitir al solicitante consultar la ocupación física de los espacios junto con la información de reservas, respetando los permisos existentes.
- **FR-014**: El sistema MUST conservar las reglas de negocio de reservas, incluida la prevención de solapamientos, cancelación y disponibilidad vigentes en la especificación del primer parcial.
- **FR-015**: El sistema MUST conservar la autenticación, los roles y los permisos existentes; solo el administrador puede gestionar dispositivos y acceder al monitoreo administrativo.
- **FR-016**: El sistema MUST impedir que una lectura IoT modifique, cree o cancele reservas, o cambie la disponibilidad calculada por las reservas.
- **FR-017**: El sistema MUST mantener el historial de reservas y el historial de ocupación ante la desactivación de espacios o dispositivos.
- **FR-018**: El sistema MUST mantener la implementación alineada con el stack existente del proyecto: Angular, Node.js, Express, TypeScript y MongoDB.
- **FR-019**: El sistema MUST comunicar errores de autenticación, validación, asociación y consulta sin guardar cambios parciales.
- **FR-020**: El sistema MUST permitir al administrador revocar o regenerar individualmente la credencial de un dispositivo; al regenerarla, la credencial anterior MUST dejar de ser válida sin afectar las credenciales de otros dispositivos.
- **FR-021**: El sistema MUST permitir como máximo un dispositivo activo asociado a cada espacio y rechazar asociaciones adicionales sin modificar la asociación vigente.
- **FR-022**: El sistema MUST permitir al administrador desactivar o reasociar un dispositivo antes de asociar un sustituto al mismo espacio, conservando el historial de lecturas anterior.
- **FR-023**: El sistema MUST recibir de cada dispositivo un reporte de ocupación al menos cada 10 segundos.

### Key Entities *(include if feature involves data)*

- **Dispositivo IoT**: Sensor registrado e identificable que comunica lecturas de ocupación; tiene una credencial individual revocable, un estado de comunicación y una fecha y hora de última lectura. Su asociación con un espacio puede estar activa o inactiva y solo puede haber una asociación activa por espacio.
- **Lectura de ocupación**: Información válida recibida de un dispositivo, con estado ocupado o no ocupado y fecha y hora asociada.
- **Historial de ocupación**: Registro cronológico de transiciones aceptadas del estado físico, vinculado a un espacio y al dispositivo de origen.
- **Espacio**: Sala o cancha existente que puede tener dispositivo asociado, reservas activas y un estado de ocupación conocido o desconocido.
- **Reserva**: Registro existente cuya vigencia determina la condición de reservado, independientemente de la ocupación física. Sus atributos y reglas permanecen definidos por la especificación del primer parcial.
- **Usuario**: Cuenta existente con rol de solicitante o administrador; se reutiliza la autenticación y autorización vigentes.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: En todos los casos de prueba con lecturas vigentes, el 100% de los espacios se clasifica correctamente en cada una de las cuatro combinaciones de reserva y ocupación.
- **SC-002**: El 100% de los dispositivos sin reporte válido durante 30 segundos o más se identifica como sin comunicación reciente y muestra ocupación desconocida, nunca desocupación inferida.
- **SC-003**: El 100% de las comunicaciones no autenticadas, de dispositivos no registrados o con lecturas inválidas se rechaza sin alterar el estado ni el historial.
- **SC-004**: El 100% de los cambios de ocupación aceptados aparece en el historial con espacio, dispositivo y fecha y hora.
- **SC-005**: Al menos el 95% de solicitantes de prueba puede identificar por separado si un espacio está reservado y si está físicamente ocupado en menos de 60 segundos.
- **SC-006**: El 100% de las pruebas de regresión de reservas conserva los resultados previos en creación, cancelación, solapamiento, disponibilidad, autenticación y permisos.
- **SC-007**: El 100% de las operaciones de administración de dispositivos intentadas por solicitantes es rechazado sin cambios.

## Assumptions

- La solución reutiliza los espacios, cuentas, autenticación, roles, permisos y reglas de reserva ya definidos en el Sistema de Reservas de Espacios.
- Las lecturas representan un estado binario de ocupado o no ocupado. Si el sensor no puede determinarlo, el sistema debe mostrar ocupación desconocida en lugar de asignar un valor por defecto.
- El administrador registra los dispositivos y los asocia a espacios; el registro público de dispositivos no forma parte de esta funcionalidad.
- La fecha y hora de recepción en el sistema es la referencia para la última comunicación válida y para ordenar el historial de lecturas.
- Cada dispositivo reporta su estado de ocupación al menos cada 10 segundos; después de 30 segundos sin un reporte válido, la ocupación pasa a desconocida, independientemente de la última lectura conocida.
- La funcionalidad no cambia el catálogo, las reglas de reservas ni la experiencia de autenticación y autorización existentes.
- La implementación conserva el stack vigente del proyecto: Angular, Node.js, Express, TypeScript y MongoDB.


