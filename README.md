# Monitor Macro Ecuador y LATAM

Tablero educativo estático que descarga en vivo, directamente en el navegador, datos macroeconómicos abiertos desde la **API del Banco Mundial (v2)** (`api.worldbank.org/v2`) y los visualiza mediante gráficos **SVG hechos a mano** sin frameworks, sin CDN y sin dependencias externas.

> **Aviso:** Herramienta educativa. No es asesoría financiera.

## Qué hace

- **Descarga abierta en vivo:** consulta las series históricas y metadatos oficiales en español directamente desde `https://api.worldbank.org/v2/es/`.
- **Comparador interactivo Ecuador vs. región:** mantiene a **Ecuador (`ECU`, economía dolarizada)** como base y permite activar o desactivar mercados comparables (**Colombia `COL`**, **Perú `PER`**, **México `MEX`**, **Chile `CHL`** y **Estados Unidos `USA`**), usar preajustes rápidos (`Todos`, `Andinos`, `ECU vs. EE. UU.`, `Solo Ecuador`) y elegir la ventana temporal (`10`, `15`, `20` años o serie desde `2000`).
- **Gráficos SVG hechos a mano:** ejes con escalas limpias, línea de referencia en `0` cuando hay valores positivos y negativos, barra vertical interactiva (`crosshair`) al pasar el cursor, puntos enfocables por teclado (`Tab`), tabla accesible desplegable por indicador y pie de trazabilidad con la fuente, el código del indicador, el último año con dato y la fecha de corte (`lastupdated`) tal como llegan de la API (nada escrito a mano).
- **Manejo explícito de errores:** si la API no responde, tarda más de 15 segundos o devuelve un error, cada tarjeta informa el problema junto con el endpoint consultado y ofrece un botón para reintentar sin inventar ni sustituir cifras.
- **Accesible, responsive y con modo claro/oscuro:** respeta `prefers-color-scheme`, permite cambiar de tema manualmente y guarda la preferencia en `localStorage`.

## Indicadores y fuentes oficiales

Todos los datos se consultan desde la API pública del Banco Mundial (**Indicadores del Desarrollo Mundial — WDI**, `sourceid=2`):

| Indicador | Código oficial | Endpoint de datos (API v2) | Ficha oficial |
| :--- | :--- | :--- | :--- |
| Inflación, precios al consumidor (% anual) | `FP.CPI.TOTL.ZG` | `https://api.worldbank.org/v2/es/country/ECU;COL;PER;MEX;CHL;USA/indicator/FP.CPI.TOTL.ZG?format=json&per_page=1000` | [FP.CPI.TOTL.ZG](https://data.worldbank.org/indicator/FP.CPI.TOTL.ZG) |
| Crecimiento del PIB (% anual) | `NY.GDP.MKTP.KD.ZG` | `https://api.worldbank.org/v2/es/country/ECU;COL;PER;MEX;CHL;USA/indicator/NY.GDP.MKTP.KD.ZG?format=json&per_page=1000` | [NY.GDP.MKTP.KD.ZG](https://data.worldbank.org/indicator/NY.GDP.MKTP.KD.ZG) |
| Desempleo, total (% de la fuerza laboral total, est. OIT) | `SL.UEM.TOTL.ZS` | `https://api.worldbank.org/v2/es/country/ECU;COL;PER;MEX;CHL;USA/indicator/SL.UEM.TOTL.ZS?format=json&per_page=1000` | [SL.UEM.TOTL.ZS](https://data.worldbank.org/indicator/SL.UEM.TOTL.ZS) |
| Crédito interno al sector privado (% del PIB) | `FS.AST.PRVT.GD.ZS` | `https://api.worldbank.org/v2/es/country/ECU;COL;PER;MEX;CHL;USA/indicator/FS.AST.PRVT.GD.ZS?format=json&per_page=1000` | [FS.AST.PRVT.GD.ZS](https://data.worldbank.org/indicator/FS.AST.PRVT.GD.ZS) |
| Transferencias personales y remuneración de empleados recibidas (remesas, US$ actuales) | `BX.TRF.PWKR.CD.DT` | `https://api.worldbank.org/v2/es/country/ECU;COL;PER;MEX;CHL;USA/indicator/BX.TRF.PWKR.CD.DT?format=json&per_page=1000` | [BX.TRF.PWKR.CD.DT](https://data.worldbank.org/indicator/BX.TRF.PWKR.CD.DT) |

Cada tarjeta consulta además `https://api.worldbank.org/v2/es/indicator/{CODIGO}?format=json` para mostrar el nombre oficial en español y la organización fuente primaria (`sourceOrganization`) tal como los publica el Banco Mundial.

### Contexto institucional ecuatoriano

Las series anuales del Banco Mundial (WDI) armonizan estadísticas nacionales e internacionales (FMI, OIT, Cuentas Nacionales) para permitir comparaciones consistentes entre países. Para seguimiento local de mayor frecuencia en Ecuador, las fuentes primarias oficiales son:

- **Banco Central del Ecuador (BCE):** <https://www.bce.fin.ec/>
- **Instituto Nacional de Estadística y Censos (INEC):** <https://www.ecuadorencifras.gob.ec/>
- **Superintendencia de Bancos del Ecuador:** <https://www.superbancos.gob.ec/>
- **Superintendencia de Economía Popular y Solidaria (SEPS):** <https://www.seps.gob.ec/>

## Fórmulas del comparador y gráficos

1. **Último dato disponible por país (`latest`):** observación numérica no nula con el año máximo `t_max` devuelto por la API para ese país. Las observaciones `null` se omiten y se registran como años faltantes.
2. **Cambio interanual (`yoyChange`):**
   $$\Delta_{\text{interanual}} = v_{t_{\max}} - v_{t_{\text{prev}}}$$
   expresado en puntos porcentuales (`pp`) para series en `%` o en dólares (`US$`) para remesas.
3. **Brecha frente a Ecuador en último año común (`spreadVsBase`):**
   para evitar comparar años distintos cuando un país tiene rezago de publicación, se identifica el mayor año $t^*$ presente tanto en Ecuador (`ECU`) como en el país comparado ($p$):
   $$\text{Brecha}_{p,\text{ECU}}(t^*) = v_p(t^*) - v_{\text{ECU}}(t^*)$$
4. **Proyección SVG:**
   $$x(t) = x_{\text{izq}} + \frac{t - t_{\min}}{t_{\max} - t_{\min}} \cdot W_{\text{plot}}, \qquad y(v) = y_{\text{sup}} + \left(1 - \frac{v - v_{\min}}{v_{\max} - v_{\min}}\right) \cdot H_{\text{plot}}$$
   con ticks del eje vertical calculados mediante pasos redondeados en la escala `1–2–2.5–5–10`.

## Estructura del proyecto

```text
monitor-macro-ecuador/
├── index.html                  # Interfaz semántica y accesible
├── style.css                   # Diseño responsive, modo claro/oscuro y estilos SVG
├── app.js                      # Funciones puras exportables + controlador del navegador
├── tests.js                    # Suite de pruebas unitarias (Node.js, sin dependencias)
├── tests/
│   ├── fixture.json            # Respuesta real de la API del Banco Mundial (FP.CPI.TOTL.ZG)
│   └── metadata_fixture.json   # Metadatos reales en español de FP.CPI.TOTL.ZG
├── README.md
└── LICENSE
```

## Cómo correrlo

### 1. Abrir el sitio localmente

Puedes abrir `index.html` directamente en tu navegador o levantar un servidor estático local:

```bash
python3 -m http.server 8000
```

Luego abre `http://localhost:8000` en tu navegador (requiere conexión a internet para consultar `api.worldbank.org/v2`).

### 2. Ejecutar las pruebas unitarias

Las pruebas verifican el parseo de respuestas reales guardadas en `tests/fixture.json` y `tests/metadata_fixture.json`, el manejo de errores de la API, el comparador en año común, la proyección SVG y el formateo:

```bash
node tests.js
```

El comando termina con código `0` si todas las pruebas pasan y con código `1` si alguna falla.

## Licencia y autoría

Distribuido bajo licencia [MIT](LICENSE).

Hecho por Bryan Román · [linkedin.com/in/bryan-roman-ai](https://linkedin.com/in/bryan-roman-ai)
