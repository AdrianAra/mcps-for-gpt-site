# mcps-for-gpt-site

A collection of MCP servers designed to run on ChatGPT Sites and be integrated into a Site acting as a shared MCP gateway.

## MCP integrations

- [INE MCP](./ine-mcp-for-gpt-site/README.md) — JavaScript/ESM adaptation of the official INE MCP with five read-only tools and D1-backed flow state.

Each integration lives in its own directory and keeps its implementation, setup instructions, and any required migrations.

## Prompt para crear tu propio MCP Gateway

Copia el bloque completo y pégalo en un chat de ChatGPT o Codex con acceso a ChatGPT Sites. El prompt está pensado para que cada persona cree su propia copia, con su cuenta, su endpoint y su configuración.

```text
Quiero que construyas un Site de ChatGPT que funcione como mi propio MCP Gateway personal, modular y privado, con las funcionalidades del Personal MCP Hub de referencia.

Repositorio de referencia:
https://github.com/AdrianAra/mcps-for-gpt-site/tree/main

No te limites a proponer un plan: inspecciona el Site y el repositorio, implementa lo posible en el entorno disponible, comprueba el resultado e indícame con claridad cualquier paso que dependa de mí. Trabaja únicamente en un Site que yo pueda editar o que se cree para mi cuenta. No reutilices identificadores, credenciales, tokens, datos ni configuración privada de otra persona.

## 1. Inspecciona la referencia y el entorno

Antes de cambiar nada:

- Lee el README raíz y los archivos de `ine-mcp-for-gpt-site/`: su README, `NOTICE.md`, `LICENSE`, `src/ine.js`, `src/ine-client.js` y `migrations/0001_ine_flow_state.sql`.
- Revisa las instrucciones del proyecto y la estructura del Site actual. Si no hay un Site adecuado, crea uno nuevo en mi cuenta; no sobrescribas contenido ajeno o no relacionado.
- Consulta la documentación oficial vigente de ChatGPT Sites para implementar y publicar herramientas MCP:
  https://help.openai.com/en/articles/20001547-hosting-a-plugin-with-chatgpt-sites
- Usa el contrato y el transporte MCP que indique esa documentación en el momento de la implementación. No copies a ciegas una implementación antigua ni des por hecho que el repositorio contiene el código del gateway.

Si no puedes acceder al repositorio, al Site o a una capacidad necesaria, dime qué acceso falta y continúa con las partes independientes. No inventes código, estado de despliegue ni resultados de pruebas.

## 2. Crea el panel del Site

Construye una interfaz clara, adaptable a móvil y en español para administrar y entender el gateway. Debe incluir:

- Una portada que explique que este Site ofrece herramientas MCP a ChatGPT.
- Un resumen de las integraciones realmente cargadas, su estado comprobable, su descripción y las herramientas que expone.
- El endpoint MCP real de este Site, con una forma sencilla de copiarlo, y pasos para publicar el Site, instalar y conectar su plugin desde ChatGPT.
- Una guía breve para añadir otra integración en el futuro: crear un módulo, registrarlo en el gateway, publicar el Site y verificar el catálogo. Indica que un módulo nuevo requiere cambios reales en el servidor; no presentes controles visuales como si activaran herramientas cuando no lo hacen.

No muestres como configurados servicios, datos o funciones que no existan. No incluyas secretos en la página, en el navegador ni en los logs.

## 3. Implementa el gateway MCP modular

- Expón el endpoint MCP que corresponda a este Site —normalmente `/mcp`, pero verifica la configuración real— y conecta el catálogo y las llamadas a herramientas con el protocolo vigente de ChatGPT Sites.
- Mantén un registro modular de integraciones y enruta cada llamada a la herramienta registrada correspondiente. Cada ejecutor debe recibir el contexto real del Site que necesita, incluidos `env` y la petición original, cuando así lo requiera el módulo.
- Incluye una herramienta de diagnóstico `hub_echo` que devuelva el mensaje recibido sin modificarlo y la hora real de ejecución del Worker. No debe fingir consultas externas ni datos del INE.
- Incluye el módulo INE de este repositorio reutilizando su implementación y conservando sus cinco nombres, esquemas, validaciones y orden de uso:
  1. `ine_select_operation`
  2. `ine_select_multiple_tables`
  3. `ine_select_multiple_table_groups`
  4. `ine_select_multiple_values`
  5. `ine_select_multiple_table_data`

No reescribas la lógica del INE desde cero ni cambies sus consultas al API oficial por datos de ejemplo. En la configuración inicial, el catálogo debe mostrar `hub_echo` y estas cinco herramientas INE, además de cualquier herramienta preexistente que hayas comprobado y el usuario decida conservar.

## 4. Configura el estado del flujo y la seguridad

- Configura un binding D1 llamado `DB` y aplica la migración incluida para `ine_flow_state`.
- Pasa al módulo INE el binding `env.DB` y la petición original de Sites. Usa la identidad autenticada de `oai-authenticated-user-id` para aislar los flujos por usuario.
- Conserva el flujo secuencial de cinco pasos: cada paso posterior debe validar que sus operaciones, tablas, variables y valores proceden de pasos anteriores del mismo flujo.
- Mantén el estado en D1 durante el máximo de 12 horas definido por el módulo. No lo guardes en variables globales ni lo compartas entre usuarios. Si faltan D1 o la identidad autenticada, devuelve un error claro y seguro en vez de continuar con estado sin proteger.
- Las herramientas del INE son de solo lectura. Conserva la atribución al INE, el aviso de procedencia y la licencia EUPL-1.2 de la adaptación.

## 5. Comprueba el resultado y publica con cuidado

Comprueba, según permitan el Site y las conexiones disponibles, que:

- El endpoint MCP responde y el catálogo expone las herramientas esperadas con sus esquemas.
- `hub_echo` devuelve el texto exacto y una hora generada por el Worker.
- Si el API del INE está disponible, se puede recorrer la secuencia completa de cinco pasos y obtener observaciones reales con nombre e identificador de operación, nombre e identificador de tabla, filtros aplicados y enlace oficial a la tabla.
- El estado se guarda en D1 y queda vinculado al usuario autenticado. Si no puedes comprobar el aislamiento entre usuarios o la expiración, indícalo expresamente como pendiente.

No inventes resultados ni presentes una caída del API como un fallo del código. Si el API del INE no responde, informa del error y deja la comprobación con datos reales como pendiente; no sustituyas esos datos por cifras ficticias.

Mantén el Site privado para mi cuenta por defecto. No cambies su audiencia ni compartas el plugin salvo que yo lo pida. Si el entorno permite publicarlo, hazlo como propietario después de comprobarlo y confirma la URL real. Si la publicación o conexión requiere que yo actúe, deja el Site preparado e indícame el paso exacto. Explica que publicar el Site, instalar el plugin y conectar la cuenta son pasos distintos; no prometas opciones de uso compartido que mi cuenta o espacio de trabajo no ofrezcan.

Al terminar, resume qué archivos y funciones cambiaste, el endpoint y la URL reales, las seis herramientas iniciales, la configuración D1 necesaria, las comprobaciones realizadas y las pendientes. Distingue siempre entre implementado, comprobado y publicado.
```

## Licensing

This repository is licensed under the European Union Public Licence (EUPL) version 1.2; see the root `LICENSE`. The INE MCP also retains its attribution and adaptation details in `ine-mcp-for-gpt-site/NOTICE.md`.
