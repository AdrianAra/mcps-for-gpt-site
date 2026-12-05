# Atribución y licencias

- Las herramientas MCP, su contrato de entrada y salida, y las pruebas de esta integración son código propio del Hub, bajo la EUPL-1.2 del repositorio.
- `src/vendor/` incorpora partes del proyecto [rldona/aemet-mcp](https://github.com/rldona/aemet-mcp/tree/c0c13264af68b1df037bfa22d86982a8a749f95c), de Raúl López Doña y sus colaboradores. Véase [MIT y aviso de copyright originales](src/vendor/LICENSE-MIT). No se incluye su servidor MCP por stdio ni el catálogo de herramientas original.
- Cambios al código reutilizado: se sustituye la descompresión gzip de Node por `DecompressionStream` con límite de tamaño, se elimina la caché global de avisos se desactiva el diagnóstico de proceso por defecto y se ajustan el receptor de fetch, el timeout y la decodificación al runtime Worker. El código MIT conserva su licencia.
- El diccionario de municipios reutilizado procede del **Instituto Nacional de Estadística (INE)**, a través del generador de datos del proyecto original. [Fuente INE](https://www.ine.es/daco/daco42/codmun/codmunmapa.htm).
- **Fuente de los datos meteorológicos: AEMET.** Las herramientas conservan la fecha de elaboración que suministra AEMET cuando está disponible. [AEMET OpenData](https://opendata.aemet.es/) · [condiciones de reutilización](https://www.aemet.es/es/nota_legal). Esta integración no es un servicio oficial de AEMET.
