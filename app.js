(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.MonitorMacro = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const WORLD_BANK_API_BASE = 'https://api.worldbank.org/v2';
  const WORLD_BANK_WEB_BASE = 'https://data.worldbank.org/indicator';
  const BASE_COUNTRY_ISO = 'ECU';
  const DEFAULT_START_YEAR = 2000;
  const FETCH_TIMEOUT_MS = 15000;

  const COUNTRIES = [
    {
      iso3: 'ECU',
      name: 'Ecuador',
      regime: 'Dolarizada (USD)',
      colorVar: 'var(--series-ecu)',
      strokeWidth: 3,
      dashArray: '',
      isBase: true,
    },
    {
      iso3: 'COL',
      name: 'Colombia',
      regime: 'Moneda propia (COP)',
      colorVar: 'var(--series-col)',
      strokeWidth: 2,
      dashArray: '',
      isBase: false,
    },
    {
      iso3: 'PER',
      name: 'Perú',
      regime: 'Moneda propia (PEN)',
      colorVar: 'var(--series-per)',
      strokeWidth: 2,
      dashArray: '',
      isBase: false,
    },
    {
      iso3: 'MEX',
      name: 'México',
      regime: 'Moneda propia (MXN)',
      colorVar: 'var(--series-mex)',
      strokeWidth: 2,
      dashArray: '',
      isBase: false,
    },
    {
      iso3: 'CHL',
      name: 'Chile',
      regime: 'Moneda propia (CLP)',
      colorVar: 'var(--series-chl)',
      strokeWidth: 2,
      dashArray: '',
      isBase: false,
    },
    {
      iso3: 'USA',
      name: 'Estados Unidos',
      regime: 'Emisor del dólar (USD)',
      colorVar: 'var(--series-usa)',
      strokeWidth: 2,
      dashArray: '6 4',
      isBase: false,
    },
  ];

  const COUNTRY_MAP = COUNTRIES.reduce(function (acc, item) {
    acc[item.iso3] = item;
    return acc;
  }, {});

  const INDICATORS = [
    {
      code: 'FP.CPI.TOTL.ZG',
      shortLabel: 'Inflación (IPC)',
      format: 'percent',
      decimals: 2,
    },
    {
      code: 'NY.GDP.MKTP.KD.ZG',
      shortLabel: 'Crecimiento del PIB',
      format: 'percent',
      decimals: 2,
    },
    {
      code: 'SL.UEM.TOTL.ZS',
      shortLabel: 'Desempleo total',
      format: 'percent',
      decimals: 2,
    },
    {
      code: 'FS.AST.PRVT.GD.ZS',
      shortLabel: 'Crédito interno privado',
      format: 'percent',
      decimals: 1,
    },
    {
      code: 'BX.TRF.PWKR.CD.DT',
      shortLabel: 'Remesas recibidas',
      format: 'usd',
      decimals: 2,
    },
  ];

  const INDICATOR_MAP = INDICATORS.reduce(function (acc, item) {
    acc[item.code] = item;
    return acc;
  }, {});

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function buildIndicatorDataUrl(indicatorCode, countryCodes, options) {
    const opts = options || {};
    const codes = Array.isArray(countryCodes) && countryCodes.length > 0
      ? countryCodes.join(';')
      : COUNTRIES.map(function (c) { return c.iso3; }).join(';');
    const lang = opts.lang || 'es';
    const perPage = opts.perPage || 1000;
    const startYear = opts.startYear || DEFAULT_START_YEAR;
    const endYear = opts.endYear || new Date().getUTCFullYear();
    const params = [
      'format=json',
      'per_page=' + encodeURIComponent(String(perPage)),
      'date=' + encodeURIComponent(String(startYear) + ':' + String(endYear)),
    ];
    return (
      WORLD_BANK_API_BASE +
      '/' + encodeURIComponent(lang) +
      '/country/' + codes +
      '/indicator/' + encodeURIComponent(indicatorCode) +
      '?' + params.join('&')
    );
  }

  function buildIndicatorMetaUrl(indicatorCode, options) {
    const opts = options || {};
    const lang = opts.lang || 'es';
    return (
      WORLD_BANK_API_BASE +
      '/' + encodeURIComponent(lang) +
      '/indicator/' + encodeURIComponent(indicatorCode) +
      '?format=json'
    );
  }

  function parseWorldBankError(rawJson) {
    if (!Array.isArray(rawJson) || rawJson.length === 0) {
      return 'La respuesta de la API no tiene el formato JSON esperado del Banco Mundial.';
    }
    const first = rawJson[0];
    if (first && Array.isArray(first.message) && first.message.length > 0) {
      const msg = first.message[0];
      const id = msg && msg.id ? '[' + msg.id + '] ' : '';
      const val = msg && msg.value ? msg.value : 'Error reportado por la API del Banco Mundial.';
      return id + val;
    }
    if (rawJson.length < 2 || !Array.isArray(rawJson[1])) {
      return 'La API respondió sin arreglo de observaciones para este indicador.';
    }
    return null;
  }

  function parseWorldBankResponse(rawJson) {
    const apiError = parseWorldBankError(rawJson);
    if (apiError) {
      throw new Error(apiError);
    }

    const header = rawJson[0] || {};
    const rows = rawJson[1];

    const seriesByCountry = {};
    const missingYearsByCountry = {};
    let indicatorCode = null;
    let indicatorName = null;
    let latestOverallYear = null;
    const yearSet = new Set();

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (!row || typeof row !== 'object') {
        continue;
      }

      if (!indicatorCode && row.indicator && row.indicator.id) {
        indicatorCode = String(row.indicator.id);
      }
      if (!indicatorName && row.indicator && row.indicator.value) {
        indicatorName = String(row.indicator.value);
      }

      const iso3 = row.countryiso3code ? String(row.countryiso3code).toUpperCase() : '';
      if (!iso3) {
        continue;
      }

      const year = Number.parseInt(row.date, 10);
      if (!Number.isFinite(year)) {
        continue;
      }

      if (!seriesByCountry[iso3]) {
        seriesByCountry[iso3] = [];
      }
      if (!missingYearsByCountry[iso3]) {
        missingYearsByCountry[iso3] = [];
      }

      if (row.value === null || row.value === undefined || row.value === '') {
        missingYearsByCountry[iso3].push(year);
        continue;
      }

      const numericValue = Number(row.value);
      if (!Number.isFinite(numericValue)) {
        missingYearsByCountry[iso3].push(year);
        continue;
      }

      const countryName = row.country && row.country.value
        ? String(row.country.value)
        : (COUNTRY_MAP[iso3] ? COUNTRY_MAP[iso3].name : iso3);

      seriesByCountry[iso3].push({
        year: year,
        value: numericValue,
        countryName: countryName,
        unit: row.unit ? String(row.unit) : '',
        obsStatus: row.obs_status ? String(row.obs_status) : '',
      });

      yearSet.add(year);
      if (latestOverallYear === null || year > latestOverallYear) {
        latestOverallYear = year;
      }
    }

    const latestByCountry = {};
    const isoKeys = Object.keys(seriesByCountry);
    for (let i = 0; i < isoKeys.length; i += 1) {
      const iso = isoKeys[i];
      seriesByCountry[iso].sort(function (a, b) {
        return a.year - b.year;
      });
      missingYearsByCountry[iso].sort(function (a, b) {
        return a - b;
      });
      const pts = seriesByCountry[iso];
      latestByCountry[iso] = pts.length > 0 ? pts[pts.length - 1] : null;
    }

    const availableYears = Array.from(yearSet).sort(function (a, b) {
      return a - b;
    });

    return {
      indicatorCode: indicatorCode,
      indicatorName: indicatorName,
      sourceId: header.sourceid != null ? String(header.sourceid) : null,
      lastUpdated: header.lastupdated != null ? String(header.lastupdated) : null,
      page: Number(header.page) || 1,
      pages: Number(header.pages) || 1,
      totalRecords: Number(header.total) || rows.length,
      seriesByCountry: seriesByCountry,
      missingYearsByCountry: missingYearsByCountry,
      latestByCountry: latestByCountry,
      latestOverallYear: latestOverallYear,
      availableYears: availableYears,
    };
  }

  function parseWorldBankMetadata(rawJson) {
    const apiError = parseWorldBankError(rawJson);
    if (apiError) {
      throw new Error(apiError);
    }
    const items = rawJson[1];
    if (!items || items.length === 0 || !items[0]) {
      throw new Error('Metadatos del indicador vacíos en la API del Banco Mundial.');
    }
    const item = items[0];
    return {
      id: item.id ? String(item.id) : null,
      name: item.name ? String(item.name) : null,
      sourceId: item.source && item.source.id ? String(item.source.id) : null,
      sourceName: item.source && item.source.value ? String(item.source.value) : null,
      sourceOrganization: item.sourceOrganization ? String(item.sourceOrganization) : null,
      sourceNote: item.sourceNote ? String(item.sourceNote) : null,
    };
  }

  function filterSeriesByWindow(seriesByCountry, selectedCountries, windowYears, anchorYear) {
    const isos = Array.isArray(selectedCountries) ? selectedCountries : Object.keys(seriesByCountry || {});
    let maxYear = Number.isFinite(anchorYear) ? anchorYear : null;

    if (maxYear === null) {
      for (let i = 0; i < isos.length; i += 1) {
        const pts = (seriesByCountry && seriesByCountry[isos[i]]) || [];
        if (pts.length > 0) {
          const lastYear = pts[pts.length - 1].year;
          if (maxYear === null || lastYear > maxYear) {
            maxYear = lastYear;
          }
        }
      }
    }

    const numericWindow = windowYears === 'all' || windowYears == null
      ? null
      : Number(windowYears);
    const minYear = numericWindow && Number.isFinite(numericWindow) && maxYear !== null
      ? maxYear - numericWindow + 1
      : null;

    const filtered = {};
    for (let i = 0; i < isos.length; i += 1) {
      const iso = isos[i];
      const pts = (seriesByCountry && seriesByCountry[iso]) || [];
      filtered[iso] = minYear === null
        ? pts.slice()
        : pts.filter(function (p) {
            return p.year >= minYear;
          });
    }
    return filtered;
  }

  function computeComparison(seriesByCountry, baseIso, targetIsos) {
    const base = baseIso || BASE_COUNTRY_ISO;
    const baseSeries = (seriesByCountry && seriesByCountry[base]) || [];
    const baseByYear = new Map();
    for (let i = 0; i < baseSeries.length; i += 1) {
      baseByYear.set(baseSeries[i].year, baseSeries[i].value);
    }

    const ordered = [base].concat(
      (targetIsos || []).filter(function (iso) {
        return iso !== base;
      })
    );

    return ordered.map(function (iso) {
      const pts = (seriesByCountry && seriesByCountry[iso]) || [];
      const latest = pts.length > 0 ? pts[pts.length - 1] : null;
      const previous = pts.length > 1 ? pts[pts.length - 2] : null;
      const yoyChange = latest && previous ? latest.value - previous.value : null;

      let commonYear = null;
      let baseAtCommon = null;
      let targetAtCommon = null;
      let spreadVsBase = null;

      if (iso === base && latest) {
        commonYear = latest.year;
        baseAtCommon = latest.value;
        targetAtCommon = latest.value;
        spreadVsBase = 0;
      } else {
        for (let j = pts.length - 1; j >= 0; j -= 1) {
          const y = pts[j].year;
          if (baseByYear.has(y)) {
            commonYear = y;
            baseAtCommon = baseByYear.get(y);
            targetAtCommon = pts[j].value;
            spreadVsBase = targetAtCommon - baseAtCommon;
            break;
          }
        }
      }

      return {
        iso3: iso,
        isBase: iso === base,
        latest: latest,
        previous: previous,
        yoyChange: yoyChange,
        commonYear: commonYear,
        baseAtCommon: baseAtCommon,
        targetAtCommon: targetAtCommon,
        spreadVsBase: spreadVsBase,
      };
    });
  }

  function niceStep(range, targetTicks) {
    if (!Number.isFinite(range) || range <= 0) {
      return 1;
    }
    const roughStep = range / Math.max(1, targetTicks);
    const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
    const normalized = roughStep / magnitude;
    let niceNormalized;
    if (normalized <= 1) {
      niceNormalized = 1;
    } else if (normalized <= 2) {
      niceNormalized = 2;
    } else if (normalized <= 2.5) {
      niceNormalized = 2.5;
    } else if (normalized <= 5) {
      niceNormalized = 5;
    } else {
      niceNormalized = 10;
    }
    return niceNormalized * magnitude;
  }

  function computeChartDomain(seriesList, options) {
    const opts = options || {};
    const targetYTicks = opts.targetYTicks || 5;
    const allPoints = [];

    for (let i = 0; i < (seriesList || []).length; i += 1) {
      const s = seriesList[i];
      const pts = s && Array.isArray(s.points) ? s.points : [];
      for (let j = 0; j < pts.length; j += 1) {
        if (Number.isFinite(pts[j].year) && Number.isFinite(pts[j].value)) {
          allPoints.push(pts[j]);
        }
      }
    }

    if (allPoints.length === 0) {
      return {
        empty: true,
        xMin: 0,
        xMax: 1,
        xTicks: [],
        yMin: 0,
        yMax: 1,
        yTicks: [0, 1],
        hasZeroLine: false,
      };
    }

    let xMin = allPoints[0].year;
    let xMax = allPoints[0].year;
    let rawYMin = allPoints[0].value;
    let rawYMax = allPoints[0].value;
    const yearSet = new Set();

    for (let i = 0; i < allPoints.length; i += 1) {
      const p = allPoints[i];
      if (p.year < xMin) xMin = p.year;
      if (p.year > xMax) xMax = p.year;
      if (p.value < rawYMin) rawYMin = p.value;
      if (p.value > rawYMax) rawYMax = p.value;
      yearSet.add(p.year);
    }

    if (xMin === xMax) {
      xMin -= 1;
      xMax += 1;
    }

    let spanY = rawYMax - rawYMin;
    if (spanY === 0) {
      const pad = rawYMax === 0 ? 1 : Math.abs(rawYMax) * 0.2;
      rawYMin -= pad;
      rawYMax += pad;
      spanY = rawYMax - rawYMin;
    } else {
      const pad = spanY * 0.08;
      rawYMin -= pad;
      rawYMax += pad;
      if (opts.nonNegative && rawYMin < 0) {
        rawYMin = 0;
      }
      spanY = rawYMax - rawYMin;
    }

    const stepY = niceStep(spanY, targetYTicks);
    let yMin = Math.floor(rawYMin / stepY) * stepY;
    let yMax = Math.ceil(rawYMax / stepY) * stepY;
    if (opts.nonNegative && yMin < 0) {
      yMin = 0;
    }
    if (yMax <= yMin) {
      yMax = yMin + stepY;
    }

    const yTicks = [];
    const maxLoop = 20;
    for (let k = 0; k <= maxLoop; k += 1) {
      const tick = Number((yMin + k * stepY).toPrecision(12));
      if (tick > yMax + stepY * 1e-6) {
        break;
      }
      yTicks.push(Math.abs(tick) < 1e-12 ? 0 : tick);
    }

    const uniqueYears = Array.from(yearSet).sort(function (a, b) {
      return a - b;
    });
    const maxXTicks = opts.maxXTicks || 7;
    const xTicks = [];
    if (uniqueYears.length <= maxXTicks) {
      for (let i = 0; i < uniqueYears.length; i += 1) {
        xTicks.push(uniqueYears[i]);
      }
    } else {
      const stride = Math.ceil((uniqueYears.length - 1) / (maxXTicks - 1));
      for (let i = 0; i < uniqueYears.length; i += stride) {
        xTicks.push(uniqueYears[i]);
      }
      const lastYear = uniqueYears[uniqueYears.length - 1];
      if (xTicks[xTicks.length - 1] !== lastYear) {
        xTicks.push(lastYear);
      }
    }

    return {
      empty: false,
      xMin: xMin,
      xMax: xMax,
      xTicks: xTicks,
      yMin: yMin,
      yMax: yMax,
      yTicks: yTicks,
      hasZeroLine: yMin < 0 && yMax > 0,
    };
  }

  function projectPoint(year, value, domain, box) {
    const plotWidth = box.width - box.left - box.right;
    const plotHeight = box.height - box.top - box.bottom;
    const xRatio = domain.xMax === domain.xMin
      ? 0.5
      : (year - domain.xMin) / (domain.xMax - domain.xMin);
    const yRatio = domain.yMax === domain.yMin
      ? 0.5
      : (value - domain.yMin) / (domain.yMax - domain.yMin);

    return {
      x: Number((box.left + xRatio * plotWidth).toFixed(2)),
      y: Number((box.top + (1 - yRatio) * plotHeight).toFixed(2)),
    };
  }

  function buildSvgLinePath(points, domain, box) {
    if (!Array.isArray(points) || points.length === 0) {
      return '';
    }
    const commands = [];
    for (let i = 0; i < points.length; i += 1) {
      const pt = projectPoint(points[i].year, points[i].value, domain, box);
      commands.push((i === 0 ? 'M' : 'L') + pt.x + ' ' + pt.y);
    }
    return commands.join(' ');
  }

  function formatNumberEs(value, decimals) {
    return new Intl.NumberFormat('es-EC', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(value);
  }

  function formatMetricValue(value, format, decimals) {
    if (value === null || value === undefined || !Number.isFinite(value)) {
      return 'Sin dato';
    }
    const dec = typeof decimals === 'number' ? decimals : 2;
    if (format === 'usd') {
      const abs = Math.abs(value);
      const sign = value < 0 ? '-' : '';
      if (abs >= 1e9) {
        return sign + 'US$ ' + formatNumberEs(abs / 1e9, dec) + ' mil M';
      }
      if (abs >= 1e6) {
        return sign + 'US$ ' + formatNumberEs(abs / 1e6, dec) + ' M';
      }
      if (abs >= 1e3) {
        return sign + 'US$ ' + formatNumberEs(abs / 1e3, 1) + ' mil';
      }
      return sign + 'US$ ' + formatNumberEs(abs, 0);
    }
    return formatNumberEs(value, dec) + ' %';
  }

  function formatAxisTick(value, format) {
    if (!Number.isFinite(value)) {
      return '';
    }
    if (format === 'usd') {
      const abs = Math.abs(value);
      const sign = value < 0 ? '-' : '';
      if (abs >= 1e9) {
        const scaled = abs / 1e9;
        const dec = scaled < 10 && !Number.isInteger(scaled) ? 1 : 0;
        return sign + '$' + formatNumberEs(scaled, dec) + ' mil M';
      }
      if (abs >= 1e6) {
        return sign + '$' + formatNumberEs(abs / 1e6, 0) + 'M';
      }
      return sign + '$' + formatNumberEs(abs, 0);
    }
    const dec = Number.isInteger(value) ? 0 : 1;
    return formatNumberEs(value, dec) + '%';
  }

  function formatSpreadValue(value, format, decimals) {
    if (value === null || value === undefined || !Number.isFinite(value)) {
      return 'Sin año común';
    }
    const sign = value > 0 ? '+' : '';
    const dec = typeof decimals === 'number' ? decimals : 2;
    if (format === 'usd') {
      return sign + formatMetricValue(value, 'usd', dec);
    }
    return sign + formatNumberEs(value, dec) + ' pp';
  }

  function findNearestYear(mouseX, years, domain, box) {
    if (!Array.isArray(years) || years.length === 0) {
      return null;
    }
    let bestYear = years[0];
    let bestDist = Infinity;
    for (let i = 0; i < years.length; i += 1) {
      const px = projectPoint(years[i], domain.yMin, domain, box).x;
      const dist = Math.abs(px - mouseX);
      if (dist < bestDist) {
        bestDist = dist;
        bestYear = years[i];
      }
    }
    return bestYear;
  }

  function buildSvgChartMarkup(config) {
    const indicatorCode = config.indicatorCode || '';
    const title = config.title || indicatorCode;
    const format = config.format || 'percent';
    const decimals = typeof config.decimals === 'number' ? config.decimals : 2;
    const seriesList = Array.isArray(config.seriesList) ? config.seriesList : [];
    const box = config.box || {
      width: 760,
      height: 300,
      top: 22,
      right: 26,
      bottom: 36,
      left: 78,
    };

    const nonNegative = format === 'usd' || indicatorCode === 'SL.UEM.TOTL.ZS' || indicatorCode === 'FS.AST.PRVT.GD.ZS';
    const domain = computeChartDomain(seriesList, {
      nonNegative: nonNegative,
      targetYTicks: 5,
      maxXTicks: 7,
    });

    const plotWidth = box.width - box.left - box.right;
    const plotHeight = box.height - box.top - box.bottom;

    if (domain.empty) {
      return (
        '<svg class="macro-svg" viewBox="0 0 ' + box.width + ' ' + box.height + '" role="img" ' +
        'aria-label="Sin datos disponibles para ' + escapeHtml(title) + '">' +
        '<text x="' + (box.width / 2) + '" y="' + (box.height / 2) + '" text-anchor="middle" class="svg-axis-label">' +
        'No hay observaciones numéricas para los países y años seleccionados.</text>' +
        '</svg>'
      );
    }

    const parts = [];
    const ariaSummary =
      'Gráfico de líneas de ' + title + ' (' + indicatorCode + '), años ' +
      domain.xMin + ' a ' + domain.xMax + '.';

    parts.push(
      '<svg class="macro-svg" viewBox="0 0 ' + box.width + ' ' + box.height + '" ' +
      'role="img" aria-label="' + escapeHtml(ariaSummary) + '" ' +
      'data-indicator="' + escapeHtml(indicatorCode) + '">'
    );
    parts.push('<title>' + escapeHtml(title + ' (' + indicatorCode + ')') + '</title>');

    // Horizontal grid lines & Y axis labels
    parts.push('<g class="svg-grid" aria-hidden="true">');
    for (let i = 0; i < domain.yTicks.length; i += 1) {
      const tick = domain.yTicks[i];
      const pt = projectPoint(domain.xMin, tick, domain, box);
      parts.push(
        '<line class="svg-grid-line" x1="' + box.left + '" y1="' + pt.y + '" ' +
        'x2="' + (box.width - box.right) + '" y2="' + pt.y + '"></line>'
      );
      parts.push(
        '<text class="svg-axis-label" x="' + (box.left - 10) + '" y="' + (pt.y + 4) + '" ' +
        'text-anchor="end">' + escapeHtml(formatAxisTick(tick, format)) + '</text>'
      );
    }

    if (domain.hasZeroLine) {
      const zeroPt = projectPoint(domain.xMin, 0, domain, box);
      parts.push(
        '<line class="svg-zero-line" x1="' + box.left + '" y1="' + zeroPt.y + '" ' +
        'x2="' + (box.width - box.right) + '" y2="' + zeroPt.y + '"></line>'
      );
    }
    parts.push('</g>');

    // X axis labels
    parts.push('<g class="svg-x-axis" aria-hidden="true">');
    const axisY = box.height - box.bottom;
    parts.push(
      '<line class="svg-grid-line" x1="' + box.left + '" y1="' + axisY + '" ' +
      'x2="' + (box.width - box.right) + '" y2="' + axisY + '"></line>'
    );
    for (let i = 0; i < domain.xTicks.length; i += 1) {
      const yr = domain.xTicks[i];
      const pt = projectPoint(yr, domain.yMin, domain, box);
      parts.push(
        '<text class="svg-axis-label" x="' + pt.x + '" y="' + (axisY + 20) + '" ' +
        'text-anchor="middle">' + yr + '</text>'
      );
    }
    parts.push('</g>');

    // Hover crosshair line
    parts.push(
      '<line class="svg-crosshair" x1="' + box.left + '" y1="' + box.top + '" ' +
      'x2="' + box.left + '" y2="' + axisY + '" aria-hidden="true"></line>'
    );

    // Draw non-base countries first, then Ecuador on top
    const orderedSeries = seriesList.slice().sort(function (a, b) {
      if (a.iso3 === BASE_COUNTRY_ISO) return 1;
      if (b.iso3 === BASE_COUNTRY_ISO) return -1;
      return 0;
    });

    // Series paths
    parts.push('<g class="svg-lines">');
    for (let i = 0; i < orderedSeries.length; i += 1) {
      const s = orderedSeries[i];
      if (!s.points || s.points.length === 0) continue;
      const meta = COUNTRY_MAP[s.iso3] || {
        colorVar: 'var(--accent)',
        strokeWidth: 2,
        dashArray: '',
      };
      const d = buildSvgLinePath(s.points, domain, box);
      const dashAttr = meta.dashArray ? ' stroke-dasharray="' + meta.dashArray + '"' : '';
      parts.push(
        '<path class="svg-series-line" data-iso="' + escapeHtml(s.iso3) + '" ' +
        'd="' + d + '" stroke="' + meta.colorVar + '" stroke-width="' + meta.strokeWidth + '"' +
        dashAttr + '></path>'
      );
    }
    parts.push('</g>');

    // Invisible hover interaction capture rect behind points so points remain focusable/clickable
    parts.push(
      '<rect class="svg-hover-zone" x="' + box.left + '" y="' + box.top + '" ' +
      'width="' + plotWidth + '" height="' + plotHeight + '" fill="transparent"></rect>'
    );

    // Interactive focusable data points
    parts.push('<g class="svg-points">');
    for (let i = 0; i < orderedSeries.length; i += 1) {
      const s = orderedSeries[i];
      if (!s.points || s.points.length === 0) continue;
      const meta = COUNTRY_MAP[s.iso3] || {
        name: s.iso3,
        colorVar: 'var(--accent)',
        isBase: false,
      };
      const radius = meta.isBase ? 4 : 3.2;
      for (let j = 0; j < s.points.length; j += 1) {
        const ptData = s.points[j];
        const coords = projectPoint(ptData.year, ptData.value, domain, box);
        const formattedVal = formatMetricValue(ptData.value, format, decimals);
        const label = meta.name + ', ' + ptData.year + ': ' + formattedVal;
        parts.push(
          '<circle class="svg-point" tabindex="0" role="graphics-symbol" ' +
          'cx="' + coords.x + '" cy="' + coords.y + '" r="' + radius + '" ' +
          'fill="' + meta.colorVar + '" stroke="var(--bg-elevated)" stroke-width="1.4" ' +
          'data-iso="' + escapeHtml(s.iso3) + '" data-year="' + ptData.year + '" ' +
          'data-value="' + ptData.value + '" aria-label="' + escapeHtml(label) + '">' +
          '<title>' + escapeHtml(label) + '</title></circle>'
        );
      }
    }
    parts.push('</g>');

    parts.push('</svg>');
    return parts.join('');
  }

  // ---------------------------------------------------------------------------
  // Browser Application Controller (no-op in Node test environment)
  // ---------------------------------------------------------------------------

  async function fetchJsonWithTimeout(url, timeoutMs) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller
      ? setTimeout(function () {
          controller.abort();
        }, timeoutMs || FETCH_TIMEOUT_MS)
      : null;

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller ? controller.signal : undefined,
      });

      if (!response.ok) {
        throw new Error('HTTP ' + response.status + ' (' + (response.statusText || 'Error de servidor') + ')');
      }

      const text = await response.text();
      try {
        return JSON.parse(text);
      } catch (_parseErr) {
        throw new Error('La API devolvió una respuesta no JSON (posible mantenimiento o error temporal).');
      }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('Tiempo de espera agotado (' + Math.round((timeoutMs || FETCH_TIMEOUT_MS) / 1000) + ' s) sin respuesta de la API.');
      }
      throw err;
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  function initBrowserApp() {
    if (typeof document === 'undefined') {
      return;
    }

    const state = {
      selectedCountries: new Set(COUNTRIES.map(function (c) { return c.iso3; })),
      windowYears: '15',
      selectedComparatorIndicator: INDICATORS[0].code,
      indicators: {},
    };

    INDICATORS.forEach(function (ind) {
      state.indicators[ind.code] = {
        status: 'loading',
        data: null,
        meta: null,
        error: null,
        dataUrl: buildIndicatorDataUrl(ind.code),
        metaUrl: buildIndicatorMetaUrl(ind.code),
      };
    });

    const elThemeBtn = document.getElementById('btn-theme');
    const elThemeIcon = document.getElementById('theme-icon');
    const elThemeLabel = document.getElementById('theme-label');
    const elRefreshBtn = document.getElementById('btn-refresh');
    const elApiStatus = document.getElementById('api-status');
    const elCountryToggles = document.getElementById('country-toggles');
    const elWindowSelect = document.getElementById('window-select');
    const elComparatorSelect = document.getElementById('comparator-indicator-select');
    const elKpiStrip = document.getElementById('ecuador-kpi-strip');
    const elCompTableTitle = document.getElementById('comparator-table-title');
    const elCompTableMeta = document.getElementById('comparator-table-meta');
    const elCompTableBody = document.getElementById('comparator-table-body');
    const elChartsGrid = document.getElementById('charts-grid');

    // Theme management
    function applyTheme(theme) {
      document.documentElement.setAttribute('data-theme', theme);
      const isDark = theme === 'dark';
      if (elThemeBtn) {
        elThemeBtn.setAttribute('aria-pressed', String(isDark));
      }
      if (elThemeIcon) {
        elThemeIcon.textContent = isDark ? '☀' : '☾';
      }
      if (elThemeLabel) {
        elThemeLabel.textContent = isDark ? 'Modo claro' : 'Modo oscuro';
      }
    }

    function initTheme() {
      let saved = null;
      try {
        saved = window.localStorage.getItem('monitor-macro-theme');
      } catch (_e) {
        saved = null;
      }
      if (saved === 'dark' || saved === 'light') {
        applyTheme(saved);
        return;
      }
      const prefersDark =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      applyTheme(prefersDark ? 'dark' : 'light');
    }

    if (elThemeBtn) {
      elThemeBtn.addEventListener('click', function () {
        const current = document.documentElement.getAttribute('data-theme');
        const next = current === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        try {
          window.localStorage.setItem('monitor-macro-theme', next);
        } catch (_e) {
          // ignore storage restrictions
        }
      });
    }

    function getSelectedCountryList() {
      return COUNTRIES.filter(function (c) {
        return c.isBase || state.selectedCountries.has(c.iso3);
      }).map(function (c) {
        return c.iso3;
      });
    }

    function renderCountryToggles() {
      if (!elCountryToggles) return;
      elCountryToggles.innerHTML = COUNTRIES.map(function (c) {
        const active = c.isBase || state.selectedCountries.has(c.iso3);
        const disabledAttr = c.isBase ? ' disabled title="Ecuador es la economía base del comparador"' : '';
        return (
          '<button type="button" class="country-chip' + (c.isBase ? ' is-base' : '') + '" ' +
          'data-iso="' + c.iso3 + '" aria-pressed="' + String(active) + '"' + disabledAttr + '>' +
          '<span class="country-swatch" style="background:' + c.colorVar + '" aria-hidden="true"></span>' +
          '<span>' + escapeHtml(c.name) + '</span>' +
          '<span class="country-code">' + c.iso3 + '</span>' +
          '</button>'
        );
      }).join('');

      elCountryToggles.querySelectorAll('.country-chip:not(.is-base)').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const iso = btn.getAttribute('data-iso');
          if (state.selectedCountries.has(iso)) {
            state.selectedCountries.delete(iso);
          } else {
            state.selectedCountries.add(iso);
          }
          renderCountryToggles();
          renderAllViews();
        });
      });
    }

    function renderComparatorSelect() {
      if (!elComparatorSelect) return;
      elComparatorSelect.innerHTML = INDICATORS.map(function (ind) {
        const entry = state.indicators[ind.code];
        const title = (entry.meta && entry.meta.name) || (entry.data && entry.data.indicatorName) || ind.shortLabel;
        const selected = ind.code === state.selectedComparatorIndicator ? ' selected' : '';
        return '<option value="' + escapeHtml(ind.code) + '"' + selected + '>' +
          escapeHtml(title + ' (' + ind.code + ')') + '</option>';
      }).join('');
    }

    function updateGlobalStatus() {
      if (!elApiStatus) return;
      let loaded = 0;
      let failed = 0;
      let loading = 0;
      let latestUpdated = null;

      INDICATORS.forEach(function (ind) {
        const st = state.indicators[ind.code];
        if (st.status === 'ready') {
          loaded += 1;
          if (st.data && st.data.lastUpdated) {
            if (!latestUpdated || st.data.lastUpdated > latestUpdated) {
              latestUpdated = st.data.lastUpdated;
            }
          }
        } else if (st.status === 'error') {
          failed += 1;
        } else {
          loading += 1;
        }
      });

      elApiStatus.classList.remove('status-ok', 'status-error');
      if (loading > 0) {
        elApiStatus.textContent = 'Consultando api.worldbank.org/v2 (' + loaded + '/' + INDICATORS.length + ' series)…';
      } else if (failed === INDICATORS.length) {
        elApiStatus.classList.add('status-error');
        elApiStatus.textContent = 'Sin conexión con la API del Banco Mundial (0/' + INDICATORS.length + ' series cargadas).';
      } else if (failed > 0) {
        elApiStatus.classList.add('status-error');
        elApiStatus.textContent = loaded + '/' + INDICATORS.length + ' series cargadas · ' + failed + ' con error.';
      } else {
        elApiStatus.classList.add('status-ok');
        elApiStatus.textContent =
          'API conectada (' + loaded + '/' + INDICATORS.length + ' series)' +
          (latestUpdated ? ' · Actualizado WDI: ' + latestUpdated : '');
      }
    }

    function renderEcuadorKpis() {
      if (!elKpiStrip) return;
      elKpiStrip.innerHTML = INDICATORS.map(function (ind) {
        const entry = state.indicators[ind.code];
        const isSelected = ind.code === state.selectedComparatorIndicator;
        let valueHtml = '…';
        let metaHtml = 'Consultando API…';

        if (entry.status === 'ready' && entry.data) {
          const ecuLatest = entry.data.latestByCountry[BASE_COUNTRY_ISO];
          if (ecuLatest) {
            valueHtml = formatMetricValue(ecuLatest.value, ind.format, ind.decimals);
            metaHtml = 'Ecuador · Último dato API: ' + ecuLatest.year;
          } else {
            valueHtml = 'Sin dato';
            metaHtml = 'Ecuador sin observación en el rango';
          }
        } else if (entry.status === 'error') {
          valueHtml = 'Error API';
          metaHtml = 'No se pudo descargar esta serie';
        }

        return (
          '<button type="button" class="kpi-card' + (isSelected ? ' is-selected' : '') + '" ' +
          'data-indicator="' + escapeHtml(ind.code) + '" aria-pressed="' + String(isSelected) + '">' +
          '<span class="kpi-label">' + escapeHtml(ind.shortLabel) + '</span>' +
          '<span class="kpi-value">' + escapeHtml(valueHtml) + '</span>' +
          '<span class="kpi-meta">' + escapeHtml(metaHtml) + '</span>' +
          '<span class="kpi-code">' + escapeHtml(ind.code) + '</span>' +
          '</button>'
        );
      }).join('');

      elKpiStrip.querySelectorAll('.kpi-card').forEach(function (card) {
        card.addEventListener('click', function () {
          const code = card.getAttribute('data-indicator');
          state.selectedComparatorIndicator = code;
          if (elComparatorSelect) {
            elComparatorSelect.value = code;
          }
          renderEcuadorKpis();
          renderComparatorTable();
        });
      });
    }

    function renderComparatorTable() {
      if (!elCompTableBody) return;
      const code = state.selectedComparatorIndicator;
      const indConfig = INDICATOR_MAP[code];
      const entry = state.indicators[code];
      const activeIsos = getSelectedCountryList();

      if (!entry || entry.status === 'loading') {
        if (elCompTableTitle) elCompTableTitle.textContent = indConfig.shortLabel + ' · Comparativa frente a Ecuador';
        if (elCompTableMeta) elCompTableMeta.textContent = 'Descargando datos desde api.worldbank.org/v2…';
        elCompTableBody.innerHTML = '<tr><td colspan="6" class="empty-cell">Descargando series desde api.worldbank.org/v2…</td></tr>';
        return;
      }

      if (entry.status === 'error' || !entry.data) {
        if (elCompTableTitle) elCompTableTitle.textContent = indConfig.shortLabel + ' (' + code + ')';
        if (elCompTableMeta) elCompTableMeta.textContent = 'Error al consultar la API del Banco Mundial.';
        elCompTableBody.innerHTML =
          '<tr><td colspan="6" class="empty-cell">No se pudo cargar este indicador: ' +
          escapeHtml(entry.error || 'Error de red') + '. Usa "Actualizar datos" para reintentar.</td></tr>';
        return;
      }

      const apiTitle = (entry.meta && entry.meta.name) || entry.data.indicatorName || indConfig.shortLabel;
      const sourceLabel = (entry.meta && entry.meta.sourceName) || ('Banco Mundial (fuente ' + (entry.data.sourceId || 'WDI') + ')');
      if (elCompTableTitle) {
        elCompTableTitle.textContent = apiTitle;
      }
      if (elCompTableMeta) {
        elCompTableMeta.textContent =
          'Código: ' + (entry.data.indicatorCode || code) +
          ' · Fuente API: ' + sourceLabel +
          (entry.data.latestOverallYear ? ' · Último año API: ' + entry.data.latestOverallYear : '');
      }

      const comparisons = computeComparison(entry.data.seriesByCountry, BASE_COUNTRY_ISO, activeIsos);
      elCompTableBody.innerHTML = comparisons.map(function (row) {
        const meta = COUNTRY_MAP[row.iso3] || { name: row.iso3, regime: '—', colorVar: 'var(--accent)' };
        const latestVal = row.latest ? formatMetricValue(row.latest.value, indConfig.format, indConfig.decimals) : 'Sin dato';
        const latestYr = row.latest ? String(row.latest.year) : '—';
        const yoyText = row.yoyChange !== null
          ? formatSpreadValue(row.yoyChange, indConfig.format, indConfig.decimals)
          : '—';
        let spreadText;
        if (row.isBase) {
          spreadText = 'Base (Ecuador)';
        } else if (row.spreadVsBase !== null && row.commonYear !== null) {
          spreadText = formatSpreadValue(row.spreadVsBase, indConfig.format, indConfig.decimals) +
            ' (' + row.commonYear + ')';
        } else {
          spreadText = 'Sin año común';
        }

        return (
          '<tr class="' + (row.isBase ? 'row-base' : '') + '">' +
          '<td><span class="country-cell">' +
          '<span class="country-swatch" style="background:' + meta.colorVar + '" aria-hidden="true"></span>' +
          '<span>' + escapeHtml(meta.name) + ' (' + escapeHtml(row.iso3) + ')</span>' +
          (row.isBase ? ' <span class="badge-base">Base</span>' : '') +
          '</span></td>' +
          '<td>' + escapeHtml(meta.regime) + '</td>' +
          '<td class="num">' + escapeHtml(latestVal) + '</td>' +
          '<td class="num">' + escapeHtml(latestYr) + '</td>' +
          '<td class="num">' + escapeHtml(yoyText) + '</td>' +
          '<td class="num">' + escapeHtml(spreadText) + '</td>' +
          '</tr>'
        );
      }).join('');
    }

    function attachChartInteractivity(cardEl, indConfig, seriesList, domain, box) {
      const svg = cardEl.querySelector('.macro-svg');
      const tooltip = cardEl.querySelector('.chart-tooltip');
      const crosshair = cardEl.querySelector('.svg-crosshair');
      const hoverZone = cardEl.querySelector('.svg-hover-zone');
      if (!svg || !tooltip || domain.empty) return;

      const yearToEntries = new Map();
      seriesList.forEach(function (s) {
        (s.points || []).forEach(function (pt) {
          if (!yearToEntries.has(pt.year)) {
            yearToEntries.set(pt.year, []);
          }
          yearToEntries.get(pt.year).push({
            iso3: s.iso3,
            value: pt.value,
          });
        });
      });

      const availableYears = Array.from(yearToEntries.keys()).sort(function (a, b) {
        return a - b;
      });

      function showYearTooltip(year) {
        const items = yearToEntries.get(year);
        if (!items || items.length === 0) return;

        if (crosshair) {
          const x = projectPoint(year, domain.yMin, domain, box).x;
          crosshair.setAttribute('x1', String(x));
          crosshair.setAttribute('x2', String(x));
          crosshair.classList.add('is-visible');
        }

        const sorted = items.slice().sort(function (a, b) {
          if (a.iso3 === BASE_COUNTRY_ISO) return -1;
          if (b.iso3 === BASE_COUNTRY_ISO) return 1;
          return b.value - a.value;
        });

        tooltip.innerHTML =
          '<div class="tooltip-year">Año ' + escapeHtml(String(year)) + '</div>' +
          sorted.map(function (item) {
            const c = COUNTRY_MAP[item.iso3] || { name: item.iso3, colorVar: 'var(--accent)' };
            return (
              '<div class="tooltip-row">' +
              '<span class="tooltip-country">' +
              '<span class="tooltip-dot" style="background:' + c.colorVar + '"></span>' +
              '<span>' + escapeHtml(c.name) + '</span>' +
              '</span>' +
              '<strong>' + escapeHtml(formatMetricValue(item.value, indConfig.format, indConfig.decimals)) + '</strong>' +
              '</div>'
            );
          }).join('');
        tooltip.classList.add('is-visible');
      }

      function hideTooltip() {
        tooltip.classList.remove('is-visible');
        if (crosshair) {
          crosshair.classList.remove('is-visible');
        }
      }

      if (hoverZone) {
        hoverZone.addEventListener('mousemove', function (ev) {
          const rect = svg.getBoundingClientRect();
          if (!rect.width) return;
          const svgX = ((ev.clientX - rect.left) / rect.width) * box.width;
          const nearest = findNearestYear(svgX, availableYears, domain, box);
          if (nearest !== null) {
            showYearTooltip(nearest);
          }
        });
      }

      svg.addEventListener('mouseleave', hideTooltip);

      svg.querySelectorAll('.svg-point').forEach(function (ptEl) {
        const handler = function () {
          const yr = Number.parseInt(ptEl.getAttribute('data-year'), 10);
          if (Number.isFinite(yr)) {
            showYearTooltip(yr);
          }
        };
        ptEl.addEventListener('mouseenter', handler);
        ptEl.addEventListener('focus', handler);
        ptEl.addEventListener('blur', hideTooltip);
      });
    }

    function renderCharts() {
      if (!elChartsGrid) return;
      const activeIsos = getSelectedCountryList();
      const box = { width: 760, height: 300, top: 22, right: 26, bottom: 36, left: 78 };

      elChartsGrid.innerHTML = '';

      INDICATORS.forEach(function (indConfig) {
        const entry = state.indicators[indConfig.code];
        const card = document.createElement('article');
        card.className = 'chart-card';
        card.setAttribute('aria-labelledby', 'chart-title-' + indConfig.code);

        if (entry.status === 'loading') {
          card.innerHTML =
            '<div class="chart-card-head">' +
            '<div class="chart-title-wrap">' +
            '<h3 id="chart-title-' + escapeHtml(indConfig.code) + '">' + escapeHtml(indConfig.shortLabel) + '</h3>' +
            '<div class="chart-badges">' +
            '<span class="pill pill-code">' + escapeHtml(indConfig.code) + '</span>' +
            '<span class="pill">Consultando API…</span>' +
            '</div></div></div>' +
            '<div class="state-box" role="status">Descargando serie oficial desde <code>api.worldbank.org/v2</code>…</div>';
          elChartsGrid.appendChild(card);
          return;
        }

        if (entry.status === 'error' || !entry.data) {
          card.innerHTML =
            '<div class="chart-card-head">' +
            '<div class="chart-title-wrap">' +
            '<h3 id="chart-title-' + escapeHtml(indConfig.code) + '">' + escapeHtml(indConfig.shortLabel) + '</h3>' +
            '<div class="chart-badges">' +
            '<span class="pill pill-code">' + escapeHtml(indConfig.code) + '</span>' +
            '<span class="pill">Sin datos disponibles</span>' +
            '</div></div></div>' +
            '<div class="state-box is-error" role="alert">' +
            '<h4>No se pudo descargar este indicador de la API del Banco Mundial</h4>' +
            '<p>Detalle: ' + escapeHtml(entry.error || 'Error de conexión o servidor no disponible.') + '</p>' +
            '<p class="error-url">Endpoint: ' + escapeHtml(entry.dataUrl) + '</p>' +
            '<div class="error-actions">' +
            '<button type="button" class="btn btn-secondary btn-sm btn-retry-one" data-code="' + escapeHtml(indConfig.code) + '">Reintentar indicador</button>' +
            '</div></div>';

          const retryBtn = card.querySelector('.btn-retry-one');
          if (retryBtn) {
            retryBtn.addEventListener('click', function () {
              loadSingleIndicator(indConfig.code);
            });
          }
          elChartsGrid.appendChild(card);
          return;
        }

        const data = entry.data;
        const meta = entry.meta;
        const apiTitle = (meta && meta.name) || data.indicatorName || indConfig.shortLabel;
        const apiCode = data.indicatorCode || indConfig.code;
        const latestYearLabel = data.latestOverallYear !== null
          ? String(data.latestOverallYear)
          : 'Sin dato';
        const ecuLatest = data.latestByCountry[BASE_COUNTRY_ISO];
        const ecuStatText = ecuLatest
          ? formatMetricValue(ecuLatest.value, indConfig.format, indConfig.decimals)
          : 'Sin dato';
        const ecuYearNote = ecuLatest ? 'Ecuador (' + ecuLatest.year + ')' : 'Ecuador';

        const filteredMap = filterSeriesByWindow(
          data.seriesByCountry,
          activeIsos,
          state.windowYears,
          data.latestOverallYear
        );

        const seriesList = activeIsos.map(function (iso) {
          return {
            iso3: iso,
            points: filteredMap[iso] || [],
          };
        });

        const nonNegative =
          indConfig.format === 'usd' ||
          apiCode === 'SL.UEM.TOTL.ZS' ||
          apiCode === 'FS.AST.PRVT.GD.ZS';
        const domain = computeChartDomain(seriesList, {
          nonNegative: nonNegative,
          targetYTicks: 5,
          maxXTicks: 7,
        });

        const svgMarkup = buildSvgChartMarkup({
          indicatorCode: apiCode,
          title: apiTitle,
          format: indConfig.format,
          decimals: indConfig.decimals,
          seriesList: seriesList,
          box: box,
        });

        const legendHtml = activeIsos.map(function (iso) {
          const c = COUNTRY_MAP[iso];
          const hasData = (filteredMap[iso] || []).length > 0;
          const lineClass = c.dashArray ? 'legend-line is-dashed' : 'legend-line';
          return (
            '<span class="legend-item">' +
            '<span class="' + lineClass + '" style="background:' + c.colorVar + ';color:' + c.colorVar + '" aria-hidden="true"></span>' +
            '<span>' + escapeHtml(c.name) + (hasData ? '' : ' (sin dato)') + '</span>' +
            '</span>'
          );
        }).join('');

        const comparisons = computeComparison(data.seriesByCountry, BASE_COUNTRY_ISO, activeIsos);
        const miniTableRows = comparisons.map(function (row) {
          const c = COUNTRY_MAP[row.iso3] || { name: row.iso3 };
          const valStr = row.latest ? formatMetricValue(row.latest.value, indConfig.format, indConfig.decimals) : 'Sin dato';
          const yrStr = row.latest ? String(row.latest.year) : '—';
          const spreadStr = row.isBase
            ? 'Base'
            : (row.spreadVsBase !== null && row.commonYear !== null
              ? formatSpreadValue(row.spreadVsBase, indConfig.format, indConfig.decimals) + ' (' + row.commonYear + ')'
              : '—');
          return (
            '<tr>' +
            '<td>' + escapeHtml(c.name) + ' (' + escapeHtml(row.iso3) + ')</td>' +
            '<td class="num">' + escapeHtml(valStr) + '</td>' +
            '<td class="num">' + escapeHtml(yrStr) + '</td>' +
            '<td class="num">' + escapeHtml(spreadStr) + '</td>' +
            '</tr>'
          );
        }).join('');

        const sourceName = (meta && meta.sourceName)
          ? meta.sourceName
          : ('Banco Mundial (sourceid ' + (data.sourceId || 'N/D') + ')');
        const sourceOrg = (meta && meta.sourceOrganization)
          ? meta.sourceOrganization
          : 'API de Indicadores del Banco Mundial (v2)';
        const lastUpdatedText = data.lastUpdated || 'No reportada por la API';
        const wbPageUrl = WORLD_BANK_WEB_BASE + '/' + encodeURIComponent(apiCode) + '?locations=EC-CO-PE-MX-CL-US';

        card.innerHTML =
          '<div class="chart-card-head">' +
          '<div class="chart-title-wrap">' +
          '<h3 id="chart-title-' + escapeHtml(apiCode) + '">' + escapeHtml(apiTitle) + '</h3>' +
          '<div class="chart-badges">' +
          '<span class="pill pill-code">' + escapeHtml(apiCode) + '</span>' +
          '<span class="pill pill-year">Último año API: ' + escapeHtml(latestYearLabel) + '</span>' +
          '</div>' +
          '</div>' +
          '<div class="chart-ecu-stat">' +
          '<span class="stat-label">' + escapeHtml(ecuYearNote) + '</span>' +
          '<span class="stat-val">' + escapeHtml(ecuStatText) + '</span>' +
          '</div>' +
          '</div>' +

          '<div class="svg-stage">' +
          svgMarkup +
          '<div class="chart-tooltip" aria-live="polite"></div>' +
          '</div>' +

          '<div class="chart-legend" aria-label="Leyenda de países">' + legendHtml + '</div>' +

          '<details class="chart-details">' +
          '<summary>Ver tabla accesible de últimos datos (' + escapeHtml(apiCode) + ')</summary>' +
          '<div class="table-responsive">' +
          '<table class="data-table">' +
          '<thead><tr><th>País</th><th class="num">Último dato</th><th class="num">Año</th><th class="num">Brecha vs. ECU</th></tr></thead>' +
          '<tbody>' + miniTableRows + '</tbody>' +
          '</table></div>' +
          '</details>' +

          '<div class="chart-provenance">' +
          '<div><strong>Fuente (API):</strong> ' + escapeHtml(sourceName) + ' — ' + escapeHtml(sourceOrg) + '</div>' +
          '<div><strong>Código indicador:</strong> <code>' + escapeHtml(apiCode) + '</code> · ' +
          '<strong>Último año con dato:</strong> ' + escapeHtml(latestYearLabel) + ' · ' +
          '<strong>Corte API:</strong> ' + escapeHtml(lastUpdatedText) + '</div>' +
          '<div class="provenance-links">' +
          '<a href="' + escapeHtml(entry.dataUrl) + '" target="_blank" rel="noopener noreferrer">Ver JSON oficial</a>' +
          '<a href="' + escapeHtml(wbPageUrl) + '" target="_blank" rel="noopener noreferrer">Ficha Banco Mundial</a>' +
          '</div>' +
          '</div>';

        elChartsGrid.appendChild(card);
        attachChartInteractivity(card, indConfig, seriesList, domain, box);
      });
    }

    function renderAllViews() {
      updateGlobalStatus();
      renderComparatorSelect();
      renderEcuadorKpis();
      renderComparatorTable();
      renderCharts();
    }

    async function loadSingleIndicator(indicatorCode) {
      const entry = state.indicators[indicatorCode];
      if (!entry) return;

      entry.status = 'loading';
      entry.error = null;
      entry.dataUrl = buildIndicatorDataUrl(indicatorCode);
      entry.metaUrl = buildIndicatorMetaUrl(indicatorCode);
      renderAllViews();

      try {
        const results = await Promise.allSettled([
          fetchJsonWithTimeout(entry.dataUrl, FETCH_TIMEOUT_MS),
          fetchJsonWithTimeout(entry.metaUrl, FETCH_TIMEOUT_MS),
        ]);

        if (results[0].status !== 'fulfilled') {
          throw results[0].reason;
        }

        const parsedData = parseWorldBankResponse(results[0].value);
        let parsedMeta = null;
        if (results[1].status === 'fulfilled') {
          try {
            parsedMeta = parseWorldBankMetadata(results[1].value);
          } catch (_metaErr) {
            parsedMeta = null;
          }
        }

        entry.data = parsedData;
        entry.meta = parsedMeta;
        entry.status = 'ready';
        entry.error = null;
      } catch (err) {
        entry.status = 'error';
        entry.data = null;
        entry.error = err && err.message ? err.message : 'No se pudo conectar con api.worldbank.org/v2.';
      }

      renderAllViews();
    }

    function loadAllIndicators() {
      INDICATORS.forEach(function (ind) {
        loadSingleIndicator(ind.code);
      });
    }

    // Bind controls
    if (elWindowSelect) {
      elWindowSelect.addEventListener('change', function () {
        state.windowYears = elWindowSelect.value;
        renderCharts();
      });
    }

    if (elComparatorSelect) {
      elComparatorSelect.addEventListener('change', function () {
        state.selectedComparatorIndicator = elComparatorSelect.value;
        renderEcuadorKpis();
        renderComparatorTable();
      });
    }

    if (elRefreshBtn) {
      elRefreshBtn.addEventListener('click', loadAllIndicators);
    }

    document.querySelectorAll('.chip-preset').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const preset = btn.getAttribute('data-preset');
        if (preset === 'all') {
          state.selectedCountries = new Set(COUNTRIES.map(function (c) { return c.iso3; }));
        } else if (preset === 'andinos') {
          state.selectedCountries = new Set(['ECU', 'COL', 'PER']);
        } else if (preset === 'dolarizacion') {
          state.selectedCountries = new Set(['ECU', 'USA']);
        } else if (preset === 'ecu') {
          state.selectedCountries = new Set(['ECU']);
        }
        renderCountryToggles();
        renderAllViews();
      });
    });

    initTheme();
    renderCountryToggles();
    renderAllViews();
    loadAllIndicators();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initBrowserApp);
    } else {
      initBrowserApp();
    }
  }

  return {
    WORLD_BANK_API_BASE: WORLD_BANK_API_BASE,
    BASE_COUNTRY_ISO: BASE_COUNTRY_ISO,
    COUNTRIES: COUNTRIES,
    INDICATORS: INDICATORS,
    escapeHtml: escapeHtml,
    buildIndicatorDataUrl: buildIndicatorDataUrl,
    buildIndicatorMetaUrl: buildIndicatorMetaUrl,
    parseWorldBankError: parseWorldBankError,
    parseWorldBankResponse: parseWorldBankResponse,
    parseWorldBankMetadata: parseWorldBankMetadata,
    filterSeriesByWindow: filterSeriesByWindow,
    computeComparison: computeComparison,
    niceStep: niceStep,
    computeChartDomain: computeChartDomain,
    projectPoint: projectPoint,
    buildSvgLinePath: buildSvgLinePath,
    buildSvgChartMarkup: buildSvgChartMarkup,
    formatMetricValue: formatMetricValue,
    formatAxisTick: formatAxisTick,
    formatSpreadValue: formatSpreadValue,
    findNearestYear: findNearestYear,
  };
});
