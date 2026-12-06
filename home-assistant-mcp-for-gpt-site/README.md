# Home Assistant en Personal MCP Hub

Módulo del Worker existente de ChatGPT Sites. No requiere otro Site, servidor ni un nuevo binding D1. Conserva el endpoint `/mcp`, la autenticación y la audiencia privada. La identidad autenticada de Sites es obligatoria. El panel indica si la configuración es válida; no verifica conectividad.

| Herramienta | Parámetros y alcance |
| --- | --- |
| `ha_health` | Sin parámetros; comprueba `GET /api/`. |
| `ha_list_entities` | `domain?` (cualquier dominio válido), `query?` (subcadena del ID), `limit?`, `cursor?`, `include_attributes?` (false por defecto). Omite `domain` para todos los dominios. |
| `ha_get_state` | `entity_id`, `include_attributes?` (true). Lee cualquier ID válido por REST, sin lista cerrada de dominios. |
| `ha_get_states` | `entity_ids` (1–50 IDs distintos), `include_attributes?` (true). Usa una instantánea REST, conserva el orden y señala los IDs ausentes individualmente. |
| `ha_list_areas` | `limit?`, `cursor?`; incluye las áreas vacías. |
| `ha_list_devices` | `area_id?`, `device_id?`, `limit?`, `cursor?`; dispositivos vinculados a un área o a entidades presentes en ejecución. |
| `ha_list_entity_links` | `area_id?`, `device_id?`, `domain?`, `limit?`, `cursor?`; relación entidad → dispositivo → área efectiva. Puede incluir entidades registradas sin estado activo. |
| `ha_prepare_action` | `action`, `entity_id`, `temperature_c?`. Conserva las propuestas de encender/apagar una luz o ajustar una consigna entre 18 y 26 °C, de 0,5 en 0,5. Siempre devuelve `executed:false`. |

Los listados ordenan por ID y devuelven `next_cursor`; reenvía ese valor con los mismos filtros. `limit` admite 1–100 y por defecto es 25. Home Assistant no pagina `GET /api/states`; el Worker limita la respuesta de origen a 4 MiB y pagina antes de devolver resultados. El lote realiza una sola petición de estados a HA.

`unknown` y `unavailable` son estados de HA, no errores. Una entidad ausente se distingue como `ENTITY_NOT_FOUND`; los fallos de red, permisos y tiempo de espera son errores del MCP. Los estados de texto libre no reconocidos, valores no aptos y entidades que parecen contener secretos se devuelven con `state:null` y `state_redacted:true` en lugar de tratarse como `unknown`. Se incluyen `last_changed`, `last_updated` y `last_reported` si están disponibles. Los atributos se seleccionan por nombre y tipo: unidad conocida, brillo, temperatura, humedad, volumen, batería y similares. Se omiten URLs, atributos de cámara, metadatos de reproducción, coordenadas, tokens, estructuras arbitrarias e identificadores de hardware. Leer una cámara no da acceso al vídeo. Las pulsaciones transitorias no se pueden reconstruir desde el estado actual.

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
