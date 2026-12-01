# INE MCP para ChatGPT Sites

Adaptación JavaScript/ESM del MCP oficial del Instituto Nacional de Estadística (INE) para integrarla en un Site de ChatGPT que actúe como gateway MCP.

Esta carpeta contiene el código de la integración del INE, no un Site desplegado ni un endpoint compartido. Cada persona crea y publica su propio Site y añade estas herramientas a su gateway MCP.

## Contenido

- [`src/ine.js`](src/ine.js): definiciones y ejecución de las cinco herramientas originales.
- [`src/ine-client.js`](src/ine-client.js): cliente HTTP para el API JSON del INE, búsqueda, paginación y gestión de errores.
- [`migrations/0001_ine_flow_state.sql`](migrations/0001_ine_flow_state.sql): estado D1 necesario para validar la secuencia de herramientas.
- [`NOTICE.md`](NOTICE.md) y [`LICENSE`](LICENSE): atribución y licencia EUPL-1.2.

## Cómo funciona

Las herramientas son de solo lectura y consultan los datos actuales del API oficial del INE. Se llaman en cinco pasos: operación, tablas, variables, valores y datos. El primer paso devuelve un `flow_id`; los siguientes lo reciben para validar que las operaciones, tablas, variables y filtros proceden de pasos anteriores. El estado se guarda en D1 durante un máximo de 12 horas y se vincula al usuario autenticado del Site.

La integración espera que el gateway proporcione:

- Un binding D1 llamado `DB` en `env`.
- La migración de `migrations/0001_ine_flow_state.sql`.
- El objeto `request` original de Sites, con la identidad autenticada disponible en la cabecera `oai-authenticated-user-id`.
- Un registro de herramientas que pueda registrar `INE_MODULE.tools`. Cada ejecutor recibe `run(args, { env, request })`.

El gateway es responsable de cumplir el contrato MCP vigente de ChatGPT Sites, registrar el módulo, conectar las declaraciones de las herramientas con `tools/list` y `tools/call`, y publicar el endpoint del Site. Consulta la documentación de [ChatGPT Sites](https://help.openai.com/en/articles/20001547-hosting-a-plugin-with-chatgpt-sites) para los permisos y el flujo de publicación actuales.

## Prompt de ejemplo

Abre un chat de ChatGPT o Codex con el Site que ya actúe como gateway MCP y pega este prompt. Si el agente no puede leer GitHub directamente, abre o clona `mcps-for-gpt-site` y señala la carpeta `ine-mcp-for-gpt-site/` en el entorno de trabajo.

```text
Quiero integrar en el gateway MCP que ya tiene este Site la adaptación del MCP oficial del INE de https://github.com/AdrianAra/mcps-for-gpt-site/tree/main/ine-mcp-for-gpt-site.

Inspecciona primero la implementación, el registro de herramientas y las rutas actuales de `tools/list` y `tools/call`. Mantén el gateway, el endpoint MCP y la arquitectura existentes; integra el módulo INE en el registro actual y conserva sus cinco herramientas, nombres, esquemas, validaciones y orden de llamada. Usa el README y NOTICE del repositorio, y toma `src/ine.js`, `src/ine-client.js` y `migrations/0001_ine_flow_state.sql` como implementación de referencia. Mantén la lógica del INE y sus consultas al API oficial.

Asegura un binding D1 llamado `DB` y aplica la migración incluida. Pasa el `env` y la petición original de Sites a cada ejecutor para que el flujo se guarde en D1 y quede aislado por usuario autenticado. No guardes ese estado en variables globales del Worker.

Adapta únicamente el pegamento necesario al contrato MCP vigente de Sites y a la estructura de este gateway. Mantén las herramientas en solo lectura, la atribución al INE y los avisos EUPL-1.2. No copies identificadores de proyecto ni configuración ligada a otro Site.

Compila el Site y comprueba que `tools/list` incluye las cinco herramientas del INE junto con las herramientas que ya publica este gateway. Si el API del INE está disponible, prueba el flujo completo hasta obtener observaciones reales y comprueba que la respuesta incluye la fuente y el enlace oficial de la tabla. Si el API falla o devuelve datos incompletos, informa del error y deja la verificación de datos como pendiente; no declares que el flujo real funcionó.

Cuando termines, resume los cambios, la configuración D1 necesaria y el resultado de las comprobaciones. Déjame revisar los cambios antes de volver a publicar o actualizar el Site.
```

## Licencia y procedencia

Esta adaptación deriva de [`es-ine/mcp`](https://github.com/es-ine/mcp), revisión `36cba9cd601a14de1853b8f3fa6a58d87f646609`. Se distribuye bajo EUPL-1.2; consulta [`LICENSE`](LICENSE) y [`NOTICE.md`](NOTICE.md), conserva los avisos y marca tus modificaciones al redistribuirla.

## Estado de validación

En una prueba de Work del 1 de diciembre de 2026, el Site pudo publicar el catálogo de herramientas y ejecutar `ine_select_operation`, pero el API del INE respondió HTTP 503 antes de devolver operaciones. No se completó el flujo de datos reales en esa prueba. Vuelve a probarlo cuando despliegues tu copia; el estado del API puede cambiar.
