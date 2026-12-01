# Aviso de procedencia y adaptación

- Proyecto original: [es-ine/mcp](https://github.com/es-ine/mcp).
- Revisión original adaptada: `36cba9cd601a14de1853b8f3fa6a58d87f646609`.
- Titular indicado por el proyecto original: Instituto Nacional de Estadística (INE), Copyright (C) 2025.
- Fecha de esta adaptación para ChatGPT Sites: 1 de diciembre de 2026.
- Licencia: European Union Public Licence (EUPL) v. 1.2; texto completo en [`LICENSE`](LICENSE).

`src/ine.js` y `src/ine-client.js` adaptan a JavaScript/ESM las herramientas, esquemas, validaciones, consultas HTTP, paginación, búsqueda, flujo de cinco pasos y atribución de fuentes del proyecto original. El transporte y las llamadas HTTP se adaptan al runtime Worker de Sites; el estado del flujo se guarda en D1 y se aísla por usuario autenticado. El servidor MCP Python y su transporte STDIO no se incluyen.

Esta adaptación no implica que el INE ni OpenAI patrocinen o avalen el repositorio.
