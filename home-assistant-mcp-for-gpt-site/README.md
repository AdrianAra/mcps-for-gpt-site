# Home Assistant en Personal MCP Hub

Módulo del Worker existente de ChatGPT Sites. No requiere otro Site, servidor ni un nuevo binding D1. Conserva el endpoint `/mcp`, la autenticación y la audiencia privada. La identidad autenticada de Sites es obligatoria. El panel indica si la configuración es válida; no verifica conectividad.

| Herramienta | Parámetros y alcance |
| --- | --- |
| `ha_health` | Sin parámetros; comprueba `GET /api/`. |
| `ha_list_entities` | `domain?` (cualquier dominio válido), `query?` (subcadena del ID), `limit?`, `cursor?`, `include_attributes?` (false por defecto). Omite `domain` para todos los dominios. |
| `ha_get_state` | `entity_id`, `include_attributes?` (true). Lee cualquier ID válido por REST, sin lista cerrada de dominios. |
| `ha_get_states` | `entity_ids` (1–50 IDs distintos), `include_attributes?` (true). Usa una instantánea REST, conserva el orden y señala los IDs ausentes individualmente. |
| `ha_get_history` | `entity_ids`, `start_time`, `end_time`, `include_attributes?`, `changes_only?`, `limit?`, `cursor?`. Histórico paginado y estado inicial separado. |
| `ha_list_areas` | `limit?`, `cursor?`; incluye las áreas vacías. |
| `ha_list_devices` | `area_id?`, `device_id?`, `limit?`, `cursor?`; dispositivos vinculados a un área o a entidades presentes en ejecución. |
| `ha_list_entity_links` | `area_id?`, `device_id?`, `domain?`, `limit?`, `cursor?`; relación entidad → dispositivo → área efectiva. Puede incluir entidades registradas sin estado activo. |
| `ha_prepare_action` | `action`, `entity_id`, `temperature_c?`. Conserva las propuestas de encender/apagar una luz o ajustar una consigna entre 18 y 26 °C, de 0,5 en 0,5. Siempre devuelve `executed:false`. |

Los listados ordenan por ID y devuelven `next_cursor`; reenvía ese valor con los mismos filtros. `limit` admite 1–100 y por defecto es 25. Home Assistant no pagina `GET /api/states`; el Worker limita la respuesta de origen a 4 MiB y pagina antes de devolver resultados. El lote realiza una sola petición de estados a HA.

`unknown` y `unavailable` son estados de HA, no errores. Una entidad ausente se distingue como `ENTITY_NOT_FOUND`; los fallos de red, permisos y tiempo de espera son errores del MCP. Los estados de texto libre no reconocidos, valores no aptos y entidades que parecen contener secretos se devuelven con `state:null` y `state_redacted:true` en lugar de tratarse como `unknown`. Se incluyen `last_changed`, `last_updated` y `last_reported` si están disponibles. Los atributos se seleccionan por nombre y tipo: unidad conocida, brillo, temperatura, humedad, volumen, batería y similares. Se omiten URLs, atributos de cámara, metadatos de reproducción, coordenadas, tokens, estructuras arbitrarias e identificadores de hardware. Leer una cámara no da acceso al vídeo. Las pulsaciones transitorias no se pueden reconstruir desde el estado actual.

## Histórico de estados

El [adaptador de histórico en TypeScript](./src/history.ts) se integra con el transporte autenticado y el filtro de estados del Worker. No contiene configuración de una instalación.

`ha_get_history` llama exclusivamente a `GET /api/history/period/<timestamp>` con filtros
fijos de la [API oficial de Home Assistant](https://contributors.home-assistant.io/core/internals/rest-api/#get-apihistoryperiodtimestamp).
No cambia dispositivos ni la configuración de Recorder.

- Obligatorios: `entity_ids` (1–10 IDs distintos, de cualquier dominio), `start_time` y `end_time`
  (ISO 8601 con `Z` o desfase explícito, hasta milisegundos; intervalo [inicio, fin), máximo siete días).
  Para «hoy», usa la medianoche de la zona local y un fin fijo; calcula el desfase apropiado en cada extremo,
  incluidos los días de cambio de hora. Los resultados son UTC y conservan la precisión del Recorder.
- Opcionales: `changes_only` (por defecto `true`, excluye actualizaciones de atributos sin cambio de estado),
  `include_attributes` (por defecto `false`, solo telemetría permitida), `limit` (1–100, por defecto 50)
  y `cursor` (usar `next_cursor` sin variar IDs, fechas ni filtros).
- `entities[].initial_state` es el estado de referencia al inicio, **no un evento a medianoche**.
  Los cambios reales están ordenados por tiempo en `events`; cada fila tiene `entity_id`, `timestamp`,
  `state`, `availability` y `kind` (`state_change` o `attribute_update`). `event_count` y `total_events`
  cuentan todos los resultados de la consulta, no solo los de la página.
- Repite la llamada hasta `next_cursor:null`. Un límite de tamaño también puede acortar una página
  (presupuesto de unos 32 KB para entidades y eventos). Si el conjunto cambia entre páginas,
  `HISTORY_CURSOR_STALE` pide volver a empezar; si la respuesta de origen supera 4 MiB,
  `HISTORY_LIMIT` pide acotar fechas o entidades en lugar de devolver datos incompletos.
- `no_records` significa que no hay filas utilizables en el intervalo para una entidad conocida;
  `initial_only` indica estado inicial sin cambios seleccionados. `entity_not_found` significa
  que no hay filas en el intervalo ni entidad en el registro de **estados activos**; no excluye
  un ID antiguo, archivado o deshabilitado. `unknown` y `unavailable` son estados de HA.
  Errores de permisos, servicio de histórico, tiempo de espera o red se informan aparte.
- Recorder solo devuelve lo que registró y conserva: puede haber entidades excluidas, datos purgados,
  o filas recientes aún sin confirmar. No reconstruye la actividad a partir de estadísticas a largo plazo.
  Los sensores numéricos conservan valores cuando los reconoce el filtro seguro; los estados de texto
  libre sensibles siguen ocultos. La herramienta no calcula estadísticas ni convierte estados en eventos físicos.

Ejemplo (ajusta la fecha, los desfases y el ID a tu instalación):

```json
{"entity_ids":["binary_sensor.puerta"],"start_time":"2026-12-07T00:00:00+01:00","end_time":"2026-12-07T14:00:00+01:00","changes_only":true}
```

En ChatGPT: «Usando Personal MCP Hub, ¿a qué horas se ha abierto y cerrado hoy la puerta principal?
Usa la hora local y recorre todas las páginas del histórico hasta que no quede cursor».

## Inventario y permisos

Las tres herramientas de inventario usan el endpoint oficial `POST /api/template` para renderizar dos plantillas fijas de lectura. El MCP no acepta plantillas ni URLs del usuario, no interpola sus parámetros en Jinja y no ejecuta servicios. Home Assistant requiere permisos de administrador para ese endpoint; si la credencial existente no puede renderizar, el inventario devuelve `AUTH_DENIED` y las lecturas REST siguen funcionando con los permisos existentes. Los dispositivos huérfanos sin área ni entidades activas no se enumeran. El área de la entidad puede diferir del área del dispositivo y de la agrupación física que se haya documentado en Notion.

No se habilitan escrituras de ningún tipo, incluidas las de cámaras, cerraduras, alarmas, scripts y automatizaciones. El despachador interno de acciones sigue desconectado del MCP y se prueba solo con mocks. Una futura activación requeriría IDs concretos, autorización de un solo uso ligada a identidad, conversación y acción exacta, y una confirmación que el modelo no pueda fabricar.

## Configuración

- Conserva `HA_URL` y `HA_TOKEN` como secretos nativos del Site. Usa un origen HTTPS con certificado válido; un puerto/sufijo `/api` es opcional, no se permiten query, credenciales en URL ni rutas libres. No copiar los valores al chat, archivos o repositorio.
- El Worker rechaza direcciones no públicas, verifica A/AAAA en DNS público (sin enviar el token) y no sigue redirecciones. La comprobación previa no fija la IP que resuelve después `fetch`; no sustituye los controles de salida de la plataforma.
- No amplíes la audiencia del Site ni los permisos del token para habilitar un listado. Esta intervención no cambia red, proxy, firewall, túneles ni credenciales.

## Pruebas sin servicios externos en el código fuente del Site

Esta página documenta el contrato del módulo. El código del Worker de la instalación privada y sus pruebas están en el repositorio fuente del Site, no en esta carpeta pública. Para ejecutar sus pruebas desde ese checkout, usa Node 24 y las dependencias de AEMET:

```sh
npm run build
npm run validate
node --test home-assistant-mcp-for-gpt-site/test/*.test.mjs scripts/ine-flow.test.mjs
npm --prefix aemet-mcp-for-gpt-site test
```

Referencias: [Home Assistant REST API](https://contributors.home-assistant.io/core/internals/rest-api/), [funciones de plantilla](https://www.home-assistant.io/template-functions/), [MCP en ChatGPT Sites](https://help.openai.com/en/articles/20001547-hosting-a-plugin-with-chatgpt-sites) y [Fetch en Workers](https://developers.cloudflare.com/workers/runtime-apis/fetch/). No se ha copiado código de Home Assistant u OpenClaw. Se conservan las licencias y atribuciones del Hub.
