'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const app = require('./app.js');

const fixturePath = path.join(__dirname, 'tests', 'fixture.json');
const metadataFixturePath = path.join(__dirname, 'tests', 'metadata_fixture.json');

const rawFixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const rawMetadataFixture = JSON.parse(fs.readFileSync(metadataFixturePath, 'utf8'));

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('PASS:', name);
  } catch (err) {
    failed += 1;
    console.error('FAIL:', name);
    console.error('  ', err && err.stack ? err.stack : err);
  }
}

function assertApprox(actual, expected, tol, label) {
  const diff = Math.abs(actual - expected);
  assert.ok(
    diff <= tol,
    (label || 'Valor') + ': esperado ' + expected + ' (±' + tol + '), recibido ' + actual
  );
}

test('buildIndicatorDataUrl construye URL oficial del Banco Mundial v2 en español', function () {
  const url = app.buildIndicatorDataUrl('FP.CPI.TOTL.ZG', ['ECU', 'COL'], {
    startYear: 2018,
    endYear: 2025,
    perPage: 100,
  });
  assert.equal(
    url,
    'https://api.worldbank.org/v2/es/country/ECU;COL/indicator/FP.CPI.TOTL.ZG?format=json&per_page=100&date=2018%3A2025'
  );
});

test('buildIndicatorMetaUrl construye URL de metadatos del indicador', function () {
  const url = app.buildIndicatorMetaUrl('NY.GDP.MKTP.KD.ZG');
  assert.equal(
    url,
    'https://api.worldbank.org/v2/es/indicator/NY.GDP.MKTP.KD.ZG?format=json'
  );
});

test('configuración incluye exactamente los 6 países y 5 indicadores requeridos', function () {
  assert.deepEqual(
    app.COUNTRIES.map(function (c) { return c.iso3; }),
    ['ECU', 'COL', 'PER', 'MEX', 'CHL', 'USA']
  );
  assert.deepEqual(
    app.INDICATORS.map(function (i) { return i.code; }),
    [
      'FP.CPI.TOTL.ZG',
      'NY.GDP.MKTP.KD.ZG',
      'SL.UEM.TOTL.ZS',
      'FS.AST.PRVT.GD.ZS',
      'BX.TRF.PWKR.CD.DT',
    ]
  );
});

test('parseWorldBankResponse extrae encabezado, código, último año y 6 países desde tests/fixture.json', function () {
  const parsed = app.parseWorldBankResponse(rawFixture);

  assert.equal(parsed.indicatorCode, 'FP.CPI.TOTL.ZG');
  assert.equal(parsed.indicatorName, 'Inflación, precios al consumidor (% anual)');
  assert.equal(parsed.sourceId, '2');
  assert.equal(parsed.lastUpdated, '2026-11-11');
  assert.equal(parsed.totalRecords, 48);
  assert.equal(parsed.latestOverallYear, 2025);
  assert.deepEqual(parsed.availableYears, [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025]);

  // Orden ascendente por año y preservación de valores negativos en ECU (2020)
  assert.equal(parsed.seriesByCountry.ECU.length, 8);
  assert.equal(parsed.seriesByCountry.ECU[0].year, 2018);
  assert.equal(parsed.seriesByCountry.ECU[7].year, 2025);
  assertApprox(parsed.seriesByCountry.ECU[2].value, -0.338872392562139, 1e-12, 'ECU 2020');
  assertApprox(parsed.latestByCountry.ECU.value, 0.710469324989076, 1e-12, 'ECU 2025');

  // USA tiene 2025 como null en la respuesta oficial -> debe omitirlo y usar 2024 como último año
  assert.equal(parsed.seriesByCountry.USA.length, 7);
  assert.deepEqual(parsed.missingYearsByCountry.USA, [2025]);
  assert.equal(parsed.latestByCountry.USA.year, 2024);
  assertApprox(parsed.latestByCountry.USA.value, 2.94952520485207, 1e-12, 'USA 2024');
});

test('parseWorldBankMetadata extrae fuente y organización oficial desde tests/metadata_fixture.json', function () {
  const meta = app.parseWorldBankMetadata(rawMetadataFixture);
  assert.equal(meta.id, 'FP.CPI.TOTL.ZG');
  assert.equal(meta.name, 'Inflación, precios al consumidor (% anual)');
  assert.equal(meta.sourceId, '2');
  assert.equal(meta.sourceName, 'Indicadores del desarrollo mundial');
  assert.equal(
    meta.sourceOrganization,
    'Fondo Monetario Internacional, Estadísticas Financieras Internacionales y archivos de datos.'
  );
  assert.ok(meta.sourceNote.length > 50);
});

test('parseWorldBankResponse maneja errores de API del Banco Mundial y payloads inválidos', function () {
  const wbErrorPayload = [
    { message: [{ id: '120', key: 'Invalid value', value: 'The provided parameter value is not valid' }] },
  ];
  assert.throws(function () {
    app.parseWorldBankResponse(wbErrorPayload);
  }, /\[120\]/);

  assert.throws(function () {
    app.parseWorldBankResponse(null);
  }, /formato JSON esperado/);

  assert.throws(function () {
    app.parseWorldBankResponse([{ page: 1 }]);
  }, /sin arreglo de observaciones/);
});

test('filterSeriesByWindow filtra países seleccionados y ventana temporal correctamente', function () {
  const parsed = app.parseWorldBankResponse(rawFixture);
  const subset = app.filterSeriesByWindow(parsed.seriesByCountry, ['ECU', 'USA'], 5, parsed.latestOverallYear);

  assert.deepEqual(Object.keys(subset), ['ECU', 'USA']);
  // Últimos 5 años desde 2025: 2021..2025
  assert.deepEqual(
    subset.ECU.map(function (p) { return p.year; }),
    [2021, 2022, 2023, 2024, 2025]
  );
  // USA tiene null en 2025 -> 2021..2024
  assert.deepEqual(
    subset.USA.map(function (p) { return p.year; }),
    [2021, 2022, 2023, 2024]
  );

  const full = app.filterSeriesByWindow(parsed.seriesByCountry, ['ECU'], 'all', parsed.latestOverallYear);
  assert.equal(full.ECU.length, 8);
});

test('computeComparison calcula variaciones interanuales y brechas en último año común frente a Ecuador', function () {
  // Valores esperados verificados independientemente con Python sobre tests/fixture.json
  const parsed = app.parseWorldBankResponse(rawFixture);
  const comp = app.computeComparison(
    parsed.seriesByCountry,
    'ECU',
    ['ECU', 'COL', 'PER', 'MEX', 'CHL', 'USA']
  );

  const byIso = comp.reduce(function (acc, r) {
    acc[r.iso3] = r;
    return acc;
  }, {});

  // Ecuador base
  assert.equal(byIso.ECU.isBase, true);
  assert.equal(byIso.ECU.commonYear, 2025);
  assert.equal(byIso.ECU.spreadVsBase, 0);
  assertApprox(byIso.ECU.yoyChange, -0.836855831165, 1e-9, 'ECU YoY');

  // Colombia (año común 2025)
  assert.equal(byIso.COL.commonYear, 2025);
  assertApprox(byIso.COL.yoyChange, -1.466856817820, 1e-9, 'COL YoY');
  assertApprox(byIso.COL.spreadVsBase, 4.431759794473, 1e-9, 'COL - ECU (2025)');

  // Perú (año común 2025)
  assert.equal(byIso.PER.commonYear, 2025);
  assertApprox(byIso.PER.yoyChange, -0.476452890984, 1e-9, 'PER YoY');
  assertApprox(byIso.PER.spreadVsBase, 0.820785178154, 1e-9, 'PER - ECU (2025)');

  // México (año común 2025)
  assert.equal(byIso.MEX.commonYear, 2025);
  assertApprox(byIso.MEX.spreadVsBase, 3.099110175385, 1e-9, 'MEX - ECU (2025)');

  // Chile (año común 2025)
  assert.equal(byIso.CHL.commonYear, 2025);
  assertApprox(byIso.CHL.spreadVsBase, 3.502470993026, 1e-9, 'CHL - ECU (2025)');

  // Estados Unidos (sin dato 2025 -> último año común 2024!)
  assert.equal(byIso.USA.latest.year, 2024);
  assert.equal(byIso.USA.commonYear, 2024);
  assertApprox(byIso.USA.yoyChange, -1.166813178893, 1e-9, 'USA YoY');
  assertApprox(byIso.USA.spreadVsBase, 1.402200048698, 1e-9, 'USA - ECU (2024)');
});

test('computeChartDomain y projectPoint calculan ejes limpios, línea cero y casos borde', function () {
  const parsed = app.parseWorldBankResponse(rawFixture);
  const seriesList = ['ECU', 'COL'].map(function (iso) {
    return { iso3: iso, points: parsed.seriesByCountry[iso] };
  });

  const domain = app.computeChartDomain(seriesList, { nonNegative: false, targetYTicks: 5 });
  assert.equal(domain.empty, false);
  assert.equal(domain.xMin, 2018);
  assert.equal(domain.xMax, 2025);
  assert.ok(domain.yMin < 0, 'Debe cubrir inflación negativa de ECU 2020');
  assert.ok(domain.yMax >= 11.735904, 'Debe cubrir máximo de COL');
  assert.equal(domain.hasZeroLine, true);

  const box = { width: 760, height: 300, top: 20, right: 20, bottom: 30, left: 60 };
  const pMin = app.projectPoint(domain.xMin, domain.yMin, domain, box);
  const pMax = app.projectPoint(domain.xMax, domain.yMax, domain, box);
  assert.equal(pMin.x, 60);
  assert.equal(pMin.y, 270);
  assert.equal(pMax.x, 740);
  assert.equal(pMax.y, 20);

  // Caso borde: serie vacía
  const emptyDomain = app.computeChartDomain([], {});
  assert.equal(emptyDomain.empty, true);

  // Caso borde: serie plana de un solo punto
  const singleDomain = app.computeChartDomain([{ iso3: 'ECU', points: [{ year: 2024, value: 5 }] }], {});
  assert.equal(singleDomain.empty, false);
  assert.ok(singleDomain.xMin < 2024 && singleDomain.xMax > 2024);
  assert.ok(singleDomain.yMin < 5 && singleDomain.yMax > 5);
});

test('buildSvgLinePath y buildSvgChartMarkup generan SVG accesible con líneas, puntos y línea cero', function () {
  const parsed = app.parseWorldBankResponse(rawFixture);
  const seriesList = ['ECU', 'COL', 'USA'].map(function (iso) {
    return { iso3: iso, points: parsed.seriesByCountry[iso] };
  });

  const svg = app.buildSvgChartMarkup({
    indicatorCode: parsed.indicatorCode,
    title: parsed.indicatorName,
    format: 'percent',
    decimals: 2,
    seriesList: seriesList,
  });

  assert.ok(svg.startsWith('<svg '), 'Debe empezar con etiqueta <svg>');
  assert.ok(svg.endsWith('</svg>'), 'Debe cerrar etiqueta </svg>');
  assert.ok(svg.includes('role="img"'), 'SVG debe incluir role="img"');
  assert.ok(svg.includes('FP.CPI.TOTL.ZG'), 'SVG debe incluir código del indicador');
  assert.ok(svg.includes('class="svg-zero-line"'), 'Debe dibujar línea base y=0 para valores negativos y positivos');
  assert.ok(svg.includes('data-iso="ECU"'), 'Debe incluir serie ECU');
  assert.ok(svg.includes('data-iso="USA"'), 'Debe incluir serie USA');
  assert.ok(svg.includes('tabindex="0"'), 'Los puntos deben ser enfocables por teclado');

  // Serie vacía devuelve SVG con mensaje limpio sin lanzar excepción
  const emptySvg = app.buildSvgChartMarkup({
    indicatorCode: 'TEST',
    title: 'Prueba vacía',
    seriesList: [],
  });
  assert.ok(emptySvg.includes('No hay observaciones numéricas'));
});

test('formatMetricValue, formatAxisTick, formatSpreadValue y escapeHtml formatean sin ambigüedad y protegen contra XSS', function () {
  assert.equal(app.formatMetricValue(null, 'percent', 2), 'Sin dato');
  assert.ok(app.formatMetricValue(2.5, 'percent', 2).includes('%'));
  assert.ok(app.formatMetricValue(6540000000, 'usd', 2).includes('mil M'));
  assert.ok(app.formatMetricValue(450000000, 'usd', 2).includes('M'));
  assert.ok(app.formatAxisTick(60000000000, 'usd').includes('mil M'));
  assert.ok(app.formatAxisTick(5, 'percent').includes('%'));
  assert.ok(app.formatSpreadValue(1.4, 'percent', 2).startsWith('+'));
  assert.ok(app.formatSpreadValue(1.4, 'percent', 2).includes('pp'));
  assert.equal(app.formatSpreadValue(null, 'percent', 2), 'Sin año común');
  assert.equal(
    app.escapeHtml('<script>alert("x")</script>'),
    '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'
  );
});

console.log('\nResumen: ' + passed + ' aprobadas, ' + failed + ' fallidas.');
if (failed > 0) {
  process.exit(1);
}
