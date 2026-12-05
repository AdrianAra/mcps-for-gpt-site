# AEMET MCP para ChatGPT Sites

Integración de solo lectura para un Personal MCP Hub que ya tiene un endpoint MCP por HTTP en un Site. El módulo está escrito en TypeScript y se compila a un único módulo ESM para el Worker. No levanta otro servidor, no usa stdio, no necesita D1 y no instala tareas programadas.

## Herramientas

| Nombre | Argumentos | Devuelve |
| --- | --- | --- |
| `aemet_prevision_horaria` | `municipio`, opcionales `desde`, `hasta` (AAAA-MM-DD), `hora_desde`, `hora_hasta` (0–23, incluidas) | Horas publicadas por AEMET, lluvia prevista en mm, temperatura en °C, viento y rachas en km/h. Un dato no publicado es `null`, no cero. |
| `aemet_prevision_diaria` | `municipio`, opcionales `desde`, `hasta`, `dias` (1–7) | Temperaturas mín./máx. y probabilidad de precipitación, viento y rachas en los tramos publicados. Sin rango ni límite explícito devuelve hasta tres días; con rango, hasta siete. |
| `aemet_avisos` | `municipio` **o** `area` (comunidad autónoma, código de área o `ESP`) | Nivel, fenómeno, zonas y vigencia de los avisos CAP. Para un municipio comprueba su punto de referencia frente a los polígonos, no el límite de todo el término municipal. Separa los avisos que no puede confirmar localmente. |

`municipio` admite nombre o código INE de cinco dígitos. Los errores de AEMET no equivalen a ausencia de lluvia o avisos. Las herramientas devuelven un bloque de texto MCP que contiene JSON con la fuente y, cuando existe, la fecha de elaboración original. Estas herramientas son para consulta y planificación; para decisiones de seguridad, consulta [los avisos oficiales de AEMET](https://www.aemet.es/es/eltiempo/prediccion/avisos).

Ejemplos de argumentos:

```json
{"municipio":"Alfafar","hora_desde":8,"hora_hasta":9}
```
```json
{"municipio":"Valencia","dias":3}
```
```json
{"municipio":"46022"}
```

## Añadirlo a un Hub existente

1. Crea el secreto de producción `AEMET_API_KEY` en la configuración del Site. Si no tienes clave, solicita una en [AEMET OpenData](https://opendata.aemet.es/centrodedescargas/altaUsuario). No la pongas en archivos de Git, código del navegador, logs ni argumentos de herramientas.
2. En esta carpeta, ejecuta `npm ci`, `npm run typecheck` y `npm test` con Node 22 o posterior. Las pruebas usan datos simulados sin clave real y generan `dist/aemet.js`.
3. Incluye `dist/aemet.js` junto a la entrada ESM del Worker (o automatiza ese paso en su build). Importa `AEMET_MODULE` y añádelo al registro: cada herramienta tiene `definition` y `run(args, {env, request})`. Conserva la autenticación, las rutas y los módulos que ya existan. Este directorio por sí solo no es un Site completo.
4. Publica el Site sin cambiar su audiencia. Comprueba `tools/list` y ejecuta las tres herramientas sobre el endpoint autenticado. Valida también alguna herramienta anterior. Si el complemento conectado conserva el catálogo anterior, comprueba su configuración y actualiza la conexión si lo requiere ChatGPT.

## Prompt de ejemplo

Abre un chat de ChatGPT o Codex con acceso de edición a tu propio Site que ya funcione como gateway MCP. Copia y pega este bloque. Si aún no tienes un gateway, empieza por el [prompt del README principal](../README.md#prompt-para-crear-desde-cero-tu-propio-mcp-gateway). Si el agente no puede leer GitHub, clona el repositorio y señala la carpeta `aemet-mcp-for-gpt-site/`.

```text
Quiero añadir las herramientas de AEMET a mi propio Site de ChatGPT, que ya funciona como gateway MCP. Usa esta integración: https://github.com/AdrianAra/mcps-for-gpt-site/tree/main/aemet-mcp-for-gpt-site.

Inspecciona primero el Worker del Site, el registro de herramientas y las rutas de tools/list y tools/call. Usa el código TypeScript de la carpeta de AEMET, su README y su NOTICE. Compila el módulo a ESM y registra AEMET_MODULE en el gateway existente. Expón las tres herramientas de solo lectura con sus nombres y esquemas: aemet_prevision_horaria, aemet_prevision_diaria y aemet_avisos. No levantes otro servidor ni añadas D1 o automatizaciones. Conserva las herramientas existentes, el endpoint, la autenticación y la audiencia del Site. No copies identificadores ni configuración del Site de otra persona.

La integración necesita AEMET_API_KEY como secreto de producción del Site. Si falta, dime cómo guardarlo en los ajustes del Site y espera a que yo lo configure. No me pidas que pegue la clave en el chat ni la guardes en el repositorio, el código del navegador o los logs. Conserva los avisos de licencia y atribución del código reutilizado y la mención a AEMET como fuente de los datos.

Ejecuta la comprobación de tipos y las pruebas del módulo. Verifica que el catálogo local sigue incluyendo las herramientas que ya tenía el gateway. Muéstrame los cambios antes de publicar. Cuando autorice el despliegue, publica en el mismo Site sin cambiar quién puede acceder y prueba las tres herramientas con datos reales desde el complemento: previsión horaria para Alfafar, previsión diaria para València y avisos para Alfafar. Comprueba también que sigue funcionando alguna herramienta anterior. Distingue entre una consulta sin avisos y un fallo de la API. Si no puedes completar alguna prueba, dime cuál quedó pendiente y por qué.
```

## Código y licencias

El contrato MCP y las salidas los define este Hub. Del proyecto [rldona/aemet-mcp](https://github.com/rldona/aemet-mcp) se reutilizan el cliente OpenData, la resolución de municipios y el procesamiento CAP; la descompresión se adaptó al Worker. Véanse [NOTICE.md](NOTICE.md) y la [licencia MIT del código reutilizado](src/vendor/LICENSE-MIT). El código propio usa la [licencia del repositorio](../LICENSE). Fuente meteorológica: AEMET.
