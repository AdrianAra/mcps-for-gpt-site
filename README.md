# mcps-for-gpt-site

A collection of MCP servers designed to run on ChatGPT Sites and be integrated into a Site acting as a shared MCP gateway.

## MCP integrations

- [INE MCP](./ine-mcp-for-gpt-site/README.md) — JavaScript/ESM adaptation of the official INE MCP with five read-only tools and D1-backed flow state.

Each integration lives in its own directory and keeps its implementation, setup instructions, and any required migrations.

## Prompt para crear desde cero tu propio MCP Gateway

Este prompt crea solo la infraestructura del Site y del gateway: no incluye integraciones MCP de dominio. Una vez montado, cada MCP disponible se añade por separado usando el prompt de su propia carpeta.

Copia el bloque completo y pégalo en un chat de ChatGPT o Codex con acceso a ChatGPT Sites:

```text
Quiero crear desde cero, en mi propia cuenta, un Site de ChatGPT que funcione como un MCP Gateway personal, privado y modular. El Site debe publicar un endpoint MCP funcional y servir como base para que yo añada integraciones más adelante.

No uses como referencia, inspecciones ni modifiques Sites privados ya existentes en mi cuenta o de otras personas. Crea un Site nuevo dedicado a este gateway. No conectes ni implementes ahora ningún MCP de estadísticas, clima, correo, calendario ni otro servicio de dominio o tercero: las integraciones se añadirán después mediante instrucciones separadas. Para comprobar el endpoint puedes incluir únicamente una herramienta de diagnóstico local llamada `hub_echo`, que no consulta servicios externos ni representa una integración.

## Consulta la plataforma e implementa en el Site

1. Revisa las instrucciones del proyecto y las capacidades disponibles en este entorno.
2. Consulta la documentación oficial vigente para crear Sites y alojar plugins MCP:
   https://help.openai.com/en/articles/20001547-hosting-a-plugin-with-chatgpt-sites
3. Implementa el contrato, las rutas, el transporte y los formatos de respuesta MCP que exija esa documentación en el momento de crear el Site. No copies ejemplos obsoletos ni des por hecho que el entorno ya contiene un servidor MCP.
4. Si necesitas crear el Site, hazlo en mi cuenta. Mantén su acceso privado para mí por defecto. No reutilices IDs, credenciales, secretos, bases de datos ni configuración de Sites ajenos.

No te quedes en un plan: construye el Site y su servidor cuando las herramientas disponibles lo permitan. Si falta un permiso o una capacidad, completa las partes independientes y dime exactamente qué acción queda pendiente. No afirmes que algo se creó, probó o publicó si no lo has confirmado.

## Panel web

Crea una interfaz en español, clara, adaptable a móvil y accesible, que incluya:

- Una portada que explique qué es el gateway y cómo se usa.
- El endpoint MCP real de este Site, con una acción para copiarlo.
- El estado real del servidor y una lista del catálogo MCP obtenido del registro del servidor. Al inicio solo aparecerá `hub_echo` si la implementas; no inventes integraciones ni herramientas.
- Una guía paso a paso para publicar el Site y luego instalar y conectar su plugin MCP en ChatGPT.
- Una sección de ayuda para añadir futuras integraciones, explicando dónde se registra un módulo, cómo se declaran sus herramientas y dónde se configuran sus dependencias.

Muestra estados solo cuando procedan de una comprobación real. No añadas interruptores visuales que aparenten activar módulos sin modificar el servidor, ni expongas secretos, tokens o datos privados en el navegador o en los registros.

## Servidor MCP y arquitectura de módulos

- Implementa el gateway en el Worker del Site, en el endpoint que indique la documentación vigente; verifica la URL resultante en vez de asumirla.
- Implementa las operaciones MCP requeridas para inicializar la conexión, listar herramientas y ejecutar herramientas, además de los mensajes y errores que exija el contrato vigente de ChatGPT Sites.
- Crea un registro central de integraciones. Cada módulo debe poder declarar metadatos —identificador, nombre, descripción, estado y procedencia— y un conjunto de herramientas con nombre único, descripción, esquema de entrada y función ejecutora.
- Define y documenta un contrato sencillo para los módulos futuros. Como mínimo, el gateway debe poder combinar sus declaraciones en el catálogo, enrutar cada llamada al ejecutor correcto y pasarle el contexto de la petición de Sites y las variables de entorno necesarias. Valida los argumentos según el esquema declarado, rechaza nombres duplicados y devuelve errores MCP claros para herramientas desconocidas o entradas inválidas.
- Mantén la carga de cada módulo explícita en el código y limita las llamadas a los ejecutores registrados. No descargues ni ejecutes código arbitrario recibido desde una petición o URL.
- Si implementas `hub_echo`, debe devolver literalmente el mensaje recibido y una marca de tiempo generada por el Worker. Identifícala claramente como herramienta técnica de diagnóstico, sin conectarla a ningún servicio externo.
- No configures una base de datos ni migraciones por adelantado. Deja documentado cómo un módulo futuro puede solicitar sus bindings, secretos y migraciones, y añade solo los que ese módulo realmente necesite.

## Seguridad y configuración

- Conserva la autenticación y los permisos proporcionados por ChatGPT Sites. No crees una ruta alternativa que permita saltarse el acceso al Site.
- Pasa a cada ejecutor únicamente el contexto que necesita. No compartas estado de usuario entre solicitudes mediante variables globales. Si un módulo futuro necesita persistencia, deberá aislarla por usuario y comprobar la identidad autenticada con el mecanismo vigente de Sites.
- Mantén secretos en la configuración segura del entorno, nunca en el código del cliente, el repositorio, la interfaz o los logs.
- No des por hecho que todas las futuras herramientas son de solo lectura: cada módulo deberá declarar sus acciones y validar entradas de acuerdo con su función. No ejecutes acciones que no estén registradas explícitamente.

## Verificación, publicación y entrega

Antes de darlo por terminado:

- Comprueba que el endpoint MCP responde conforme al contrato actual y que `tools/list` refleja el registro real. En esta fase no debe mostrar integraciones de terceros.
- Si existe `hub_echo`, invócala con un texto de prueba y confirma que devuelve el mismo texto y una marca de tiempo del Worker.
- Comprueba errores para una herramienta desconocida y para argumentos no válidos; confirma que no filtran secretos ni información interna.
- Comprueba que el panel muestra el endpoint y el catálogo reales. Si no puedes ejecutar una comprobación, indícala como pendiente en lugar de darla por superada.

Cuando el Site esté listo, publícalo desde mi cuenta manteniendo el acceso privado, si las capacidades y permisos disponibles lo permiten. Indícame la URL del Site y el endpoint MCP, si el propietario debe completar algún paso y cómo instalar y conectar el plugin. No prometas que otras personas pueden usarlo o compartirlo si las opciones de la cuenta o del espacio de trabajo no lo permiten.

Al terminar, resume la arquitectura creada, el contrato documentado para añadir módulos, la URL y el endpoint confirmados, las comprobaciones realizadas y las pendientes. Separa claramente lo implementado, lo verificado y lo publicado.
```

## Licensing

This repository is licensed under the European Union Public Licence (EUPL) version 1.2; see the root `LICENSE`. The INE MCP also retains its attribution and adaptation details in `ine-mcp-for-gpt-site/NOTICE.md`.
