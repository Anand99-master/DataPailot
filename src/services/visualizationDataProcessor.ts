import { ChartConfig, DetectedColumn } from '../types/visualization';
import { VisualizationQueryBuilder } from './visualizationQueryBuilder';

export interface ProcessedDataPoint {
  [key: string]: unknown;
  xLabel: string;
  rawValue?: number | null;
}

export interface HistogramBin {
  binRange: string;
  binStart: number;
  binEnd: number;
  count: number;
}

export interface KpiMetricSummary {
  currentValue: number | null;
  formattedCurrent: string;
  previousValue: number | null;
  formattedPrevious: string;
  change: number | null;
  changePercent: number | null;
  hasComparison: boolean;
  metricLabel: string;
  targetValue?: number | null;
  formattedTarget?: string;
  targetProgressPercent?: number | null;
}

export class VisualizationDataProcessor {
  /**
   * Robust helper to extract a value from a row given a target column key name,
   * supporting exact match, case-insensitive match, schema-qualified prefix stripping,
   * date-truncation aliases, and candidate column fallback.
   */
  public static resolveRowValue(
    row: Record<string, unknown>,
    targetKey: string,
    role: 'dimension' | 'measure',
    otherResolvedKey?: string,
    expectedAlias?: string
  ): { value: unknown; keyUsed: string | null } {
    if (!row) return { value: undefined, keyUsed: null };

    const keys = Object.keys(row);
    if (keys.length === 0) return { value: undefined, keyUsed: null };

    // 1. Direct exact key match
    if (targetKey && targetKey in row) {
      return { value: row[targetKey], keyUsed: targetKey };
    }

    // 2. Expected alias match for measure (e.g. total_orders, total_revenue)
    if (role === 'measure' && expectedAlias && expectedAlias in row) {
      return { value: row[expectedAlias], keyUsed: expectedAlias };
    }

    // 3. Case-insensitive key match
    if (targetKey) {
      const lowerTarget = targetKey.toLowerCase();
      const caseMatch = keys.find(k => k.toLowerCase() === lowerTarget);
      if (caseMatch !== undefined) {
        return { value: row[caseMatch], keyUsed: caseMatch };
      }

      // 4. Schema/table qualification handling:
      // If targetKey is "public.orders.region", clean name is "region"
      // If targetKey is "region", match keys ending in ".region"
      const cleanTarget = targetKey.includes('.') ? targetKey.split('.').pop()! : targetKey;
      const cleanLower = cleanTarget.toLowerCase();

      const schemaMatch = keys.find(k => {
        const kClean = k.includes('.') ? k.split('.').pop()! : k;
        return kClean.toLowerCase() === cleanLower;
      });

      if (schemaMatch !== undefined) {
        return { value: row[schemaMatch], keyUsed: schemaMatch };
      }

      // 5. Date alias / grouping match for dimension
      if (role === 'dimension') {
        const isDateKey = /date|time|created|updated|month|year|day|timestamp/i.test(targetKey);
        if (isDateKey) {
          const dateAliases = ['month', 'day', 'year', 'quarter', 'week', 'date', 'period', 'date_trunc', 'order_date', 'created_at'];
          const dateMatch = keys.find(k => {
            const kLower = k.toLowerCase();
            return dateAliases.includes(kLower) || kLower.endsWith('_month') || kLower.endsWith('_day') || kLower.endsWith('_year');
          });
          if (dateMatch !== undefined) {
            return { value: row[dateMatch], keyUsed: dateMatch };
          }
        }
      }
    }

    // 6. Fallback candidate key selection
    // Exclude system keys and already resolved key
    const candidateKeys = keys.filter(
      k => k !== 'id' && k !== 'pt-0' && k !== otherResolvedKey
    );

    if (role === 'dimension') {
      // Prefer string, Date, or non-numeric values
      const nonNumericKey = candidateKeys.find(k => {
        const val = row[k];
        return val !== null && val !== undefined && (
          typeof val === 'string' ||
          val instanceof Date ||
          (typeof val !== 'number' && isNaN(Number(val)))
        );
      });

      if (nonNumericKey !== undefined) {
        return { value: row[nonNumericKey], keyUsed: nonNumericKey };
      }

      // If all candidate columns are numeric, pick the first candidate key that is not the measure
      if (candidateKeys.length > 0) {
        return { value: row[candidateKeys[0]], keyUsed: candidateKeys[0] };
      }
    } else if (role === 'measure') {
      // Find first numeric column
      const numericKey = candidateKeys.find(k => {
        const val = row[k];
        return val !== null && val !== undefined && (
          typeof val === 'number' || (!isNaN(Number(val)) && val !== '')
        );
      });

      if (numericKey !== undefined) {
        return { value: row[numericKey], keyUsed: numericKey };
      }

      if (candidateKeys.length > 0) {
        return { value: row[candidateKeys[0]], keyUsed: candidateKeys[0] };
      }
    }

    return { value: undefined, keyUsed: null };
  }

  /**
   * Applies visualization-level filters, cross-filtering, and drill-stack filters to raw rows
   */
  public static filterRows(
    rows: Record<string, unknown>[],
    config: ChartConfig
  ): Record<string, unknown>[] {
    if (!rows || rows.length === 0) return [];
    let filtered = [...rows];

    // 1. Visualization-level filters
    if (config.filters && config.filters.length > 0) {
      filtered = filtered.filter(row => {
        for (const f of config.filters!) {
          if (!f.column) continue;
          const { value: rawVal } = this.resolveRowValue(row, f.column, 'dimension');
          const val = rawVal !== undefined ? rawVal : row[f.column];
          if (val === undefined || val === null) return false;

          if (f.operator === 'equals') {
            if (String(val).toLowerCase() !== String(f.value).toLowerCase()) return false;
          } else if (f.operator === 'not_equals') {
            if (String(val).toLowerCase() === String(f.value).toLowerCase()) return false;
          } else if (f.operator === 'contains') {
            if (!String(val).toLowerCase().includes(String(f.value).toLowerCase())) return false;
          } else if (f.operator === 'greater_than') {
            if (Number(val) <= Number(f.value)) return false;
          } else if (f.operator === 'less_than') {
            if (Number(val) >= Number(f.value)) return false;
          } else if (f.operator === 'between') {
            const num = Number(val);
            if (num < Number(f.value) || num > Number(f.secondValue)) return false;
          } else if (f.operator === 'in') {
            const list = Array.isArray(f.value) ? f.value : String(f.value).split(',').map(s => s.trim());
            if (!list.some(item => String(item).toLowerCase() === String(val).toLowerCase())) return false;
          }
        }
        return true;
      });
    }

    // 2. Cross-filter
    if (config.crossFilter && config.crossFilter.column && config.crossFilter.value !== undefined) {
      filtered = filtered.filter(row => {
        const { value: val } = this.resolveRowValue(row, config.crossFilter!.column, 'dimension');
        const finalVal = val !== undefined ? val : row[config.crossFilter!.column];
        return String(finalVal ?? '').toLowerCase() === String(config.crossFilter!.value).toLowerCase();
      });
    }

    // 3. Drill stack filters
    if (config.drillStack && config.drillStack.length > 0) {
      for (const drill of config.drillStack) {
        filtered = filtered.filter(row => {
          const { value: val } = this.resolveRowValue(row, drill.column, 'dimension');
          const finalVal = val !== undefined ? val : row[drill.column];
          return String(finalVal ?? '').toLowerCase() === String(drill.value).toLowerCase();
        });
      }
    }

    return filtered;
  }

  /**
   * Main transformer pipeline: handles NULL values, sorts, limits, and pivots series
   */
  public static process(
    rows: Record<string, unknown>[],
    config: ChartConfig,
    columns: DetectedColumn[]
  ): ProcessedDataPoint[] {
    if (!rows || rows.length === 0) return [];

    // Filter rows first
    const activeRows = this.filterRows(rows, config);
    if (activeRows.length === 0) return [];

    // Determine effective X-axis dimension (handling drill stack)
    let effectiveXKey = config.xAxis || '';
    if (config.drillStack && config.drillStack.length > 0) {
      // Find sub-dimension in hierarchy
      const currentDrill = config.drillStack[config.drillStack.length - 1];
      if (config.hierarchyDimensions && config.hierarchyDimensions.length > 0) {
        const parentIdx = config.hierarchyDimensions.indexOf(currentDrill.column);
        if (parentIdx >= 0 && parentIdx + 1 < config.hierarchyDimensions.length) {
          effectiveXKey = config.hierarchyDimensions[parentIdx + 1];
        }
      }
    }

    const xKey = effectiveXKey;
    const yKey = config.yAxis || '';
    const secondaryKeys = config.secondaryMeasures || [];
    const seriesGroupKey = config.seriesGroup;

    // Expected query alias when measure is aggregated (e.g. total_orders, total_sales)
    const expectedAlias = VisualizationQueryBuilder.generateMeasureAlias(
      yKey,
      config.aggregation || 'none'
    );

    // 1. Map raw rows into points with safe NULL and alias/candidate resolution
    let data: ProcessedDataPoint[] = activeRows.map((row, idx) => {

      // Resolve measure Y value first
      const yRes = this.resolveRowValue(row, yKey, 'measure', undefined, expectedAlias);
      const rawY = yRes.value;
      const yKeyUsed = yRes.keyUsed;

      // Resolve dimension X value
      const xRes = this.resolveRowValue(row, xKey, 'dimension', yKeyUsed || yKey);
      const rawX = xRes.value;
      const dimKeyUsed = xRes.keyUsed;

      // Format X label
      let xLabel = '';
      if (rawX === null || rawX === undefined || (typeof rawX === 'string' && rawX.trim() === '')) {
        xLabel = '(Missing)';
      } else if (rawX instanceof Date) {
        xLabel = rawX.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      } else if (typeof rawX === 'string') {
        const trimmed = rawX.trim();
        // Check if string matches ISO date/timestamp format
        if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
          const parsed = new Date(trimmed);
          if (!isNaN(parsed.getTime())) {
            if (trimmed.endsWith('-01') || trimmed.endsWith('-01 00:00:00') || trimmed.endsWith('-01T00:00:00.000Z')) {
              xLabel = parsed.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
            } else {
              xLabel = trimmed.substring(0, 10);
            }
          } else {
            xLabel = trimmed.substring(0, 10);
          }
        } else {
          xLabel = trimmed;
        }
      } else {
        xLabel = String(rawX);
      }

      // Safe Y parsing
      let yVal: number | null = null;
      if (rawY === null || rawY === undefined) {
        yVal = config.treatNullAsZero ? 0 : null;
      } else {
        const num = typeof rawY === 'number' ? rawY : parseFloat(String(rawY));
        yVal = isNaN(num) ? (config.treatNullAsZero ? 0 : null) : num;
      }

      const point: ProcessedDataPoint = {
        id: `pt-${idx}`,
        ...row,
        xLabel,
        rawValue: yVal
      };

      // Assign resolved values to keys so components can read point[yKey] and point[xKey]
      if (yKey) {
        point[yKey] = yVal;
      }
      if (yKeyUsed) {
        point[yKeyUsed] = yVal;
      }
      if (expectedAlias) {
        point[expectedAlias] = yVal;
      }

      if (xKey) {
        point[xKey] = rawX;
      }
      if (dimKeyUsed) {
        point[dimKeyUsed] = rawX;
      }

      // Process secondary numeric measures
      for (const sKey of secondaryKeys) {
        const secRes = this.resolveRowValue(row, sKey, 'measure');
        const rawSec = secRes.value;
        if (rawSec === null || rawSec === undefined) {
          point[sKey] = config.treatNullAsZero ? 0 : null;
        } else {
          const num = typeof rawSec === 'number' ? rawSec : parseFloat(String(rawSec));
          point[sKey] = isNaN(num) ? (config.treatNullAsZero ? 0 : null) : num;
        }
      }

      if (seriesGroupKey && row[seriesGroupKey] !== undefined) {
        point[seriesGroupKey] = String(row[seriesGroupKey] ?? '(None)');
      }

      return point;
    });

    // 1b. Percent Bar 100% normalization
    if (config.chartType === 'percent_bar') {
      const allMeasures = [yKey, ...secondaryKeys];
      data = data.map(pt => {
        const total = allMeasures.reduce((sum, m) => sum + (typeof pt[m] === 'number' ? (pt[m] as number) : 0), 0);
        const normalized = { ...pt };
        if (total > 0) {
          for (const m of allMeasures) {
            const raw = typeof pt[m] === 'number' ? (pt[m] as number) : 0;
            normalized[m] = Math.round((raw / total) * 1000) / 10; // e.g. 45.2%
          }
        }
        return normalized;
      });
    }

    // 2. Filter out null points if not treating as 0 and chart requires continuous measure
    if (!config.treatNullAsZero && config.chartType !== 'table') {
      data = data.filter(d => d[yKey] !== null);
    }

    // 3. Sorting
    if (config.sortOrder !== 'none') {
      const isAsc = config.sortOrder === 'asc';
      data.sort((a, b) => {
        if (config.sortBy === 'y') {
          const valA = (a[yKey] as number) ?? 0;
          const valB = (b[yKey] as number) ?? 0;
          return isAsc ? valA - valB : valB - valA;
        } else {
          const strA = a.xLabel.toLowerCase();
          const strB = b.xLabel.toLowerCase();
          return isAsc ? strA.localeCompare(strB) : strB.localeCompare(strA);
        }
      });
    }

    // 4. Limiting
    if (config.limit !== 'all') {
      data = data.slice(0, config.limit);
    }

    return data;
  }

  /**
   * Generates mathematical bins client-side for Histograms
   */
  public static computeHistogram(
    rows: Record<string, unknown>[],
    numericCol: string,
    binCount: number = 20,
    treatNullAsZero = false
  ): HistogramBin[] {
    if (!rows || rows.length === 0 || !numericCol) return [];

    const values: number[] = [];
    for (const r of rows) {
      const v = r[numericCol];
      if (v === null || v === undefined) {
        if (treatNullAsZero) values.push(0);
      } else {
        const n = typeof v === 'number' ? v : parseFloat(String(v));
        if (!isNaN(n)) values.push(n);
      }
    }

    if (values.length === 0) return [];

    const min = Math.min(...values);
    const max = Math.max(...values);

    // Edge case: all values are identical
    if (min === max) {
      return [
        {
          binRange: `${min.toFixed(2)}`,
          binStart: min,
          binEnd: max,
          count: values.length
        }
      ];
    }

    const bins: HistogramBin[] = [];
    const step = (max - min) / binCount;

    for (let i = 0; i < binCount; i++) {
      const binStart = min + i * step;
      const binEnd = i === binCount - 1 ? max : min + (i + 1) * step;
      const rangeLabel = `${binStart.toFixed(1)} - ${binEnd.toFixed(1)}`;
      bins.push({
        binRange: rangeLabel,
        binStart,
        binEnd,
        count: 0
      });
    }

    for (const val of values) {
      // Find bin
      let index = Math.floor((val - min) / step);
      if (index >= binCount) index = binCount - 1;
      if (index < 0) index = 0;
      bins[index].count++;
    }

    return bins;
  }

  /**
   * Computes KPI summary using chart config and detected column metadata
   */
  public static computeKpiSummary(
    rows: Record<string, unknown>[],
    config: ChartConfig,
    columns: DetectedColumn[]
  ): KpiMetricSummary {
    const metricCol = config.yAxis || columns.find(c => c.isNumeric)?.name || (rows[0] ? Object.keys(rows[0])[0] : '');
    return this.computeKpi(rows, metricCol, config);
  }

  /**
   * Computes single KPI and optional delta comparison with division-by-zero protection
   */
  public static computeKpi(
    rows: Record<string, unknown>[],
    metricCol: string,
    config?: Partial<ChartConfig>
  ): KpiMetricSummary {
    const isAllRows = !metricCol || metricCol === '*' || metricCol === 'All Rows';
    const metricLabel = isAllRows ? 'ALL ROWS' : metricCol.replace(/_/g, ' ').toUpperCase();
    const defaultRes: KpiMetricSummary = {
      currentValue: null,
      formattedCurrent: '—',
      previousValue: null,
      formattedPrevious: '—',
      change: null,
      changePercent: null,
      hasComparison: false,
      metricLabel
    };

    if (!rows || rows.length === 0) return defaultRes;

    // Check if result has 1 row with current and previous columns
    const firstRow = rows[0];
    const expectedAlias = VisualizationQueryBuilder.generateMeasureAlias(metricCol, 'count');
    const targetMetricCol = (metricCol && firstRow[metricCol] !== undefined)
      ? metricCol
      : (expectedAlias && firstRow[expectedAlias] !== undefined)
      ? expectedAlias
      : Object.keys(firstRow).find(k => typeof firstRow[k] === 'number' || (!isNaN(Number(firstRow[k])) && firstRow[k] !== '')) || Object.keys(firstRow)[0];

    if (!targetMetricCol) return defaultRes;

    const prevColCandidate = Object.keys(firstRow).find(
      k =>
        k !== targetMetricCol &&
        (k.toLowerCase().includes('prev') ||
          k.toLowerCase().includes('prior') ||
          k.toLowerCase().includes('last') ||
          k.toLowerCase().includes('target'))
    );

    let currentVal: number | null = null;
    let prevVal: number | null = null;

    if (prevColCandidate && firstRow[prevColCandidate] !== undefined) {
      currentVal = this.parseNumeric(firstRow[targetMetricCol]);
      prevVal = this.parseNumeric(firstRow[prevColCandidate]);
    } else if (rows.length >= 2) {
      // 2 rows: row 0 is current, row 1 is previous
      currentVal = this.parseNumeric(rows[0][targetMetricCol]);
      prevVal = this.parseNumeric(rows[1][targetMetricCol]);
    } else {
      currentVal = this.parseNumeric(firstRow[targetMetricCol]);
    }

    let change: number | null = null;
    let changePercent: number | null = null;

    if (currentVal !== null && prevVal !== null) {
      change = currentVal - prevVal;
      if (prevVal === 0) {
        changePercent = currentVal === 0 ? 0 : 100;
      } else {
        changePercent = ((currentVal - prevVal) / Math.abs(prevVal)) * 100;
      }
    }

    // Target value evaluation
    const targetVal = config?.targetLineValue !== undefined && config.targetLineValue !== null
      ? config.targetLineValue
      : (config as any)?.targetValue !== undefined && (config as any).targetValue !== null
      ? (config as any).targetValue
      : null;

    let targetProgressPercent: number | null = null;
    if (currentVal !== null && targetVal !== null && targetVal !== 0) {
      targetProgressPercent = (currentVal / targetVal) * 100;
    }

    return {
      currentValue: currentVal,
      formattedCurrent: this.formatNumber(currentVal, config),
      previousValue: prevVal,
      formattedPrevious: this.formatNumber(prevVal, config),
      change,
      changePercent,
      hasComparison: prevVal !== null,
      metricLabel: (config?.title || metricCol || 'Metric').replace(/_/g, ' ').toUpperCase(),
      targetValue: targetVal,
      formattedTarget: targetVal !== null ? this.formatNumber(targetVal, config) : undefined,
      targetProgressPercent
    };
  }

  private static parseNumeric(val: unknown): number | null {
    if (val === null || val === undefined) return null;
    if (typeof val === 'number') return isNaN(val) ? null : val;
    const num = parseFloat(String(val));
    return isNaN(num) ? null : num;
  }

  public static formatNumber(val: number | null, config?: Partial<ChartConfig>): string {
    if (val === null || val === undefined || isNaN(val)) return '—';

    const precision = config?.decimalPrecision !== undefined ? config.decimalPrecision : 2;
    const format = config?.numberFormat || 'standard';
    const currency = config?.currencySymbol || '$';

    if (format === 'percent') {
      const pctVal = Math.abs(val) <= 1 ? val * 100 : val;
      return `${pctVal.toLocaleString(undefined, {
        minimumFractionDigits: precision,
        maximumFractionDigits: precision
      })}%`;
    }

    if (format === 'currency') {
      if (Math.abs(val) >= 1_000_000_000) {
        return `${currency}${(val / 1_000_000_000).toLocaleString(undefined, { maximumFractionDigits: precision })}B`;
      }
      if (Math.abs(val) >= 1_000_000) {
        return `${currency}${(val / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: precision })}M`;
      }
      if (Math.abs(val) >= 1_000) {
        return `${currency}${(val / 1_000).toLocaleString(undefined, { maximumFractionDigits: precision })}k`;
      }
      return `${currency}${val.toLocaleString(undefined, {
        minimumFractionDigits: precision,
        maximumFractionDigits: precision
      })}`;
    }

    if (format === 'compact') {
      if (Math.abs(val) >= 1_000_000_000) {
        return `${(val / 1_000_000_000).toLocaleString(undefined, { maximumFractionDigits: precision })}B`;
      }
      if (Math.abs(val) >= 1_000_000) {
        return `${(val / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: precision })}M`;
      }
      if (Math.abs(val) >= 1_000) {
        return `${(val / 1_000).toLocaleString(undefined, { maximumFractionDigits: precision })}k`;
      }
    }

    // Default standard formatting
    if (Math.abs(val) >= 1_000_000) {
      return `${(val / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: precision })}M`;
    }
    if (Math.abs(val) >= 1_000) {
      return `${(val / 1_000).toLocaleString(undefined, { maximumFractionDigits: precision })}k`;
    }

    return Number.isInteger(val) && precision === 0
      ? val.toLocaleString()
      : val.toLocaleString(undefined, { minimumFractionDigits: precision, maximumFractionDigits: precision });
  }
}
