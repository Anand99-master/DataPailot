import {
  ChartType,
  ChartConfig,
  DetectedColumn
} from '../types/visualization';
import { DashboardWidget } from '../types/dashboard';

export type WidgetTypeCategory =
  | 'Basic'
  | 'Comparison'
  | 'Trend'
  | 'Distribution'
  | 'Relationship'
  | 'Part-to-whole'
  | 'Other';

export interface WidgetTypeDefinition {
  type: ChartType;
  label: string;
  description: string;
  category: WidgetTypeCategory;
  iconName: string;
}

export interface CompatibilityCheckResult {
  isCompatible: boolean;
  reason?: string;
  missingRequirements?: string[];
  recommendedFields?: {
    xAxis?: string;
    yAxis?: string;
    secondaryMeasures?: string[];
  };
}

export interface AdaptConfigResult {
  adaptedConfig: ChartConfig;
  isFullyConfigured: boolean;
  missingRequirements?: string[];
  appliedChanges: string[];
}

export const SUPPORTED_WIDGET_TYPES: WidgetTypeDefinition[] = [
  // Basic
  {
    type: 'table',
    label: 'Table',
    description: 'Detailed tabular view showing all records and column attributes',
    category: 'Basic',
    iconName: 'Table'
  },
  {
    type: 'kpi',
    label: 'KPI Card',
    description: 'High-impact single metric summary with aggregation and trend indicator',
    category: 'Basic',
    iconName: 'TrendingUp'
  },

  // Comparison
  {
    type: 'bar',
    label: 'Bar Chart',
    description: 'Compare discrete categories using vertical rectangular bars',
    category: 'Comparison',
    iconName: 'BarChart2'
  },
  {
    type: 'horizontal_bar',
    label: 'Horizontal Bar',
    description: 'Compare categories horizontally; ideal for long text labels',
    category: 'Comparison',
    iconName: 'BarChartHorizontal'
  },
  {
    type: 'grouped_bar',
    label: 'Grouped Bar',
    description: 'Compare multiple numerical measures side-by-side across categories',
    category: 'Comparison',
    iconName: 'BarChart2'
  },

  // Trend
  {
    type: 'line',
    label: 'Line Chart',
    description: 'Chronological trend analysis tracking continuous change over time',
    category: 'Trend',
    iconName: 'LineChart'
  },
  {
    type: 'area',
    label: 'Area Chart',
    description: 'Volume trend analysis showing magnitude of change below the line',
    category: 'Trend',
    iconName: 'Layers'
  },
  {
    type: 'stacked_area',
    label: 'Stacked Area',
    description: 'Cumulative volume trends across multiple series over time',
    category: 'Trend',
    iconName: 'Layers'
  },

  // Distribution
  {
    type: 'histogram',
    label: 'Histogram',
    description: 'Frequency distribution of continuous numeric data across bins',
    category: 'Distribution',
    iconName: 'BarChart2'
  },
  {
    type: 'scatter',
    label: 'Scatter Plot',
    description: 'Distribution and correlation between two numeric variables',
    category: 'Distribution',
    iconName: 'ScatterPlot'
  },

  // Relationship
  {
    type: 'radar',
    label: 'Radar Chart',
    description: 'Multivariate assessment comparing metrics across radial axes',
    category: 'Relationship',
    iconName: 'Compass'
  },

  // Part-to-whole
  {
    type: 'pie',
    label: 'Pie Chart',
    description: 'Circular proportional share of categories relative to total',
    category: 'Part-to-whole',
    iconName: 'PieChart'
  },
  {
    type: 'donut',
    label: 'Donut Chart',
    description: 'Ring chart showing proportions with room for a center metric',
    category: 'Part-to-whole',
    iconName: 'PieChart'
  },
  {
    type: 'stacked_bar',
    label: 'Stacked Bar',
    description: 'Categorical segments stacked vertically to illustrate composition',
    category: 'Part-to-whole',
    iconName: 'BarChart2'
  },
  {
    type: 'percent_bar',
    label: '100% Stacked Bar',
    description: 'Normalized 100% proportional composition across categories',
    category: 'Part-to-whole',
    iconName: 'Percent'
  },
  {
    type: 'treemap',
    label: 'Treemap',
    description: 'Nested rectangular tiles displaying proportion and hierarchy',
    category: 'Part-to-whole',
    iconName: 'Grid'
  },
  {
    type: 'radial_bar',
    label: 'Radial Bar',
    description: 'Concentric circular progress gauges for proportional metric targets',
    category: 'Part-to-whole',
    iconName: 'Activity'
  },

  // Other
  {
    type: 'funnel',
    label: 'Funnel Chart',
    description: 'Sequential drop-off analysis across stages of a pipeline or flow',
    category: 'Other',
    iconName: 'Sliders'
  },
  {
    type: 'composed',
    label: 'Composed Chart',
    description: 'Composite visualization overlaying bar and line series together',
    category: 'Other',
    iconName: 'Layers'
  }
];

export class WidgetTypeSwitchService {
  /**
   * Get all supported types
   */
  public static getAllTypes(): WidgetTypeDefinition[] {
    return SUPPORTED_WIDGET_TYPES;
  }

  /**
   * Get definition for a single type
   */
  public static getTypeDefinition(type: ChartType): WidgetTypeDefinition | undefined {
    return SUPPORTED_WIDGET_TYPES.find(t => t.type === type);
  }

  /**
   * Check compatibility of a target widget type given available dataset columns
   */
  public static checkCompatibility(
    targetType: ChartType,
    columns: DetectedColumn[] = []
  ): CompatibilityCheckResult {
    const numericCols = columns.filter(c => c.isNumeric);
    const dateCols = columns.filter(c => c.isDateOrTime);
    const categoricalCols = columns.filter(c => !c.isNumeric || c.isDateOrTime);

    // 1. Table: Always compatible as long as there is data
    if (targetType === 'table') {
      return {
        isCompatible: true
      };
    }

    // 2. KPI Card: Requires at least 1 numeric measure
    if (targetType === 'kpi') {
      if (numericCols.length === 0 && columns.length === 0) {
        return {
          isCompatible: false,
          reason: 'No columns available for metric display.',
          missingRequirements: ['At least 1 numeric column']
        };
      }
      return {
        isCompatible: true,
        recommendedFields: {
          yAxis: numericCols[0]?.name || columns[0]?.name
        }
      };
    }

    // 3. Scatter Plot: Requires 2 numeric columns (X and Y coordinates)
    if (targetType === 'scatter') {
      if (numericCols.length < 2) {
        return {
          isCompatible: false,
          reason: 'Scatter plots require two numeric columns for the X and Y coordinates.',
          missingRequirements: numericCols.length === 0
            ? ['2 numeric columns (X and Y)']
            : ['1 additional numeric column for Y axis']
        };
      }
      return {
        isCompatible: true,
        recommendedFields: {
          xAxis: numericCols[0].name,
          yAxis: numericCols[1].name
        }
      };
    }

    // 4. Histogram: Requires at least 1 numeric column for binning
    if (targetType === 'histogram') {
      if (numericCols.length === 0) {
        return {
          isCompatible: false,
          reason: 'Histograms require a numeric column for frequency binning.',
          missingRequirements: ['At least 1 numeric column']
        };
      }
      return {
        isCompatible: true,
        recommendedFields: {
          xAxis: numericCols[0].name
        }
      };
    }

    // 5. Pie / Donut: Requires categorical dimension + numeric measure
    if (targetType === 'pie' || targetType === 'donut') {
      const missing: string[] = [];
      if (categoricalCols.length === 0) missing.push('Categorical dimension column');
      if (numericCols.length === 0) missing.push('Numeric measure column');

      if (missing.length > 0) {
        return {
          isCompatible: false,
          reason: 'Pie & Donut charts require a category dimension for slices and a numeric measure for size.',
          missingRequirements: missing
        };
      }
      return {
        isCompatible: true,
        recommendedFields: {
          xAxis: categoricalCols[0].name,
          yAxis: numericCols[0].name
        }
      };
    }

    // 6. Line / Area / Stacked Area: Prefer date/time or categorical dimension + numeric measure
    if (targetType === 'line' || targetType === 'area' || targetType === 'stacked_area') {
      const missing: string[] = [];
      if (columns.length === 0) missing.push('Time or category dimension');
      if (numericCols.length === 0) missing.push('Numeric measure column');

      if (missing.length > 0) {
        return {
          isCompatible: false,
          reason: 'Time-series and area charts require a dimension (ideally date/time) and a numeric measure.',
          missingRequirements: missing
        };
      }

      const preferredX = dateCols[0]?.name || categoricalCols[0]?.name || columns[0]?.name;
      return {
        isCompatible: true,
        recommendedFields: {
          xAxis: preferredX,
          yAxis: numericCols[0].name,
          secondaryMeasures: numericCols.slice(1).map(c => c.name)
        }
      };
    }

    // 7. General Comparison / Part-to-whole / Other charts (Bar, Funnel, Treemap, Radar, etc.)
    const missing: string[] = [];
    if (columns.length === 0) missing.push('Dimension column');
    if (numericCols.length === 0) missing.push('Numeric measure column');

    if (missing.length > 0) {
      return {
        isCompatible: false,
        reason: 'Requires a category dimension on the X-axis and a numeric measure on the Y-axis.',
        missingRequirements: missing
      };
    }

    return {
      isCompatible: true,
      recommendedFields: {
        xAxis: categoricalCols[0]?.name || columns[0]?.name,
        yAxis: numericCols[0].name,
        secondaryMeasures: numericCols.slice(1).map(c => c.name)
      }
    };
  }

  /**
   * Intelligently adapt the existing chart configuration to the target visualization type.
   * Preserves:
   *  - widget ID, title, SQL query, placement, filters, formatting
   * Automatically maps:
   *  - chart to KPI: selects primary numeric measure
   *  - KPI to chart: assigns sensible default dimension + measure
   *  - multi-series support where compatible
   */
  public static adaptChartConfig(
    currentType: ChartType,
    targetType: ChartType,
    currentConfig: ChartConfig,
    columns: DetectedColumn[] = []
  ): AdaptConfigResult {
    const appliedChanges: string[] = [];
    const numericCols = columns.filter(c => c.isNumeric);
    const dateCols = columns.filter(c => c.isDateOrTime);
    const categoricalCols = columns.filter(c => !c.isNumeric || c.isDateOrTime);

    // Deep clone existing config to preserve existing settings & formatting
    const adapted: ChartConfig = {
      ...currentConfig,
      chartType: targetType
    };

    // 1. Changing to Table
    if (targetType === 'table') {
      appliedChanges.push('Converted to tabular view with all columns.');
      return {
        adaptedConfig: adapted,
        isFullyConfigured: true,
        appliedChanges
      };
    }

    // 2. Changing to KPI Card
    if (targetType === 'kpi') {
      // Find best numeric measure: existing yAxis if numeric, else first numeric column
      let targetMetric = '';
      if (adapted.yAxis && numericCols.some(c => c.name === adapted.yAxis)) {
        targetMetric = adapted.yAxis;
      } else if (numericCols.length > 0) {
        targetMetric = numericCols[0].name;
      } else if (columns.length > 0) {
        targetMetric = columns[0].name;
      }

      adapted.yAxis = targetMetric;
      // Default to SUM or COUNT aggregation
      if (!adapted.aggregation || adapted.aggregation === 'none') {
        adapted.aggregation = numericCols.some(c => c.name === targetMetric) ? 'sum' : 'count';
      }

      appliedChanges.push(`Selected primary measure '${targetMetric}' for KPI card.`);
      return {
        adaptedConfig: adapted,
        isFullyConfigured: Boolean(targetMetric),
        appliedChanges
      };
    }

    // 3. Changing to Histogram
    if (targetType === 'histogram') {
      let binField = '';
      if (adapted.xAxis && numericCols.some(c => c.name === adapted.xAxis)) {
        binField = adapted.xAxis;
      } else if (adapted.yAxis && numericCols.some(c => c.name === adapted.yAxis)) {
        binField = adapted.yAxis;
      } else if (numericCols.length > 0) {
        binField = numericCols[0].name;
      }

      adapted.xAxis = binField;
      adapted.binCount = adapted.binCount || 10;
      appliedChanges.push(`Mapped numeric field '${binField}' for frequency binning.`);

      return {
        adaptedConfig: adapted,
        isFullyConfigured: Boolean(binField),
        missingRequirements: binField ? undefined : ['Numeric field for binning'],
        appliedChanges
      };
    }

    // 4. Changing to Scatter Plot
    if (targetType === 'scatter') {
      let xField = '';
      let yField = '';

      if (adapted.xAxis && numericCols.some(c => c.name === adapted.xAxis)) {
        xField = adapted.xAxis;
      } else if (numericCols.length > 0) {
        xField = numericCols[0].name;
      }

      if (adapted.yAxis && numericCols.some(c => c.name === adapted.yAxis) && adapted.yAxis !== xField) {
        yField = adapted.yAxis;
      } else {
        const remainingNumeric = numericCols.filter(c => c.name !== xField);
        if (remainingNumeric.length > 0) {
          yField = remainingNumeric[0].name;
        } else if (numericCols.length > 0) {
          yField = numericCols[0].name;
        }
      }

      adapted.xAxis = xField;
      adapted.yAxis = yField;
      appliedChanges.push(`Mapped scatter coordinates X: '${xField}', Y: '${yField}'.`);

      const missing: string[] = [];
      if (!xField) missing.push('Numeric X axis');
      if (!yField) missing.push('Numeric Y axis');

      return {
        adaptedConfig: adapted,
        isFullyConfigured: Boolean(xField && yField),
        missingRequirements: missing.length > 0 ? missing : undefined,
        appliedChanges
      };
    }

    // 5. Changing from KPI or Unconfigured to standard Chart (Bar, Line, Area, Pie, etc.)
    // Handle X axis: prefer date for line/area, categorical for bar/pie
    let finalX = adapted.xAxis;
    const isTemporalChart = targetType === 'line' || targetType === 'area' || targetType === 'stacked_area';
    const discreteCategoryCols = columns.filter(c => !c.isNumeric && !c.isDateOrTime);

    if (isTemporalChart && dateCols.length > 0 && (!finalX || !dateCols.some(c => c.name === finalX))) {
      finalX = dateCols[0].name;
      appliedChanges.push(`Chronological dimension '${finalX}' selected for time series.`);
    } else if (!isTemporalChart && discreteCategoryCols.length > 0 && (!finalX || !columns.some(c => c.name === finalX))) {
      finalX = discreteCategoryCols[0].name;
      appliedChanges.push(`Categorical dimension '${finalX}' selected for category chart.`);
    } else if (!finalX || !columns.some(c => c.name === finalX)) {
      if (discreteCategoryCols.length > 0) {
        finalX = discreteCategoryCols[0].name;
      } else if (categoricalCols.length > 0) {
        finalX = categoricalCols[0].name;
      } else if (columns.length > 0) {
        finalX = columns[0].name;
      }
      appliedChanges.push(`Dimension '${finalX}' mapped to X axis.`);
    }

    // Handle Y axis (measure)
    let finalY = adapted.yAxis;
    if (!finalY || !numericCols.some(c => c.name === finalY)) {
      if (numericCols.length > 0) {
        finalY = numericCols[0].name;
        appliedChanges.push(`Primary numeric measure '${finalY}' mapped to Y axis.`);
      } else if (columns.length > 1 && columns[1].name !== finalX) {
        finalY = columns[1].name;
      } else if (columns.length > 0) {
        finalY = columns[0].name;
      }
    }

    adapted.xAxis = finalX;
    adapted.yAxis = finalY;

    // Default aggregation if none specified
    if (!adapted.aggregation || adapted.aggregation === 'none') {
      adapted.aggregation = 'sum';
    }

    // Multi-series compatibility
    const supportsMultiSeries = [
      'grouped_bar',
      'stacked_bar',
      'percent_bar',
      'stacked_area',
      'composed',
      'radar'
    ].includes(targetType);

    if (supportsMultiSeries && numericCols.length > 1) {
      if (!adapted.secondaryMeasures || adapted.secondaryMeasures.length === 0) {
        // Automatically populate secondary measures if available
        const otherNumeric = numericCols.filter(c => c.name !== finalY && c.name !== finalX).map(c => c.name);
        if (otherNumeric.length > 0) {
          adapted.secondaryMeasures = otherNumeric.slice(0, 3);
          appliedChanges.push(`Added secondary measures: ${adapted.secondaryMeasures.join(', ')}.`);
        }
      }
    }

    const missingReqs: string[] = [];
    if (!finalX) missingReqs.push('X-axis dimension');
    if (!finalY) missingReqs.push('Y-axis measure');

    return {
      adaptedConfig: adapted,
      isFullyConfigured: Boolean(finalX && finalY),
      missingRequirements: missingReqs.length > 0 ? missingReqs : undefined,
      appliedChanges
    };
  }

  /**
   * Apply widget type change onto a DashboardWidget instance
   * Preserves: id, title, queryRef, position, size, filters, etc.
   */
  public static switchWidgetType(
    widget: DashboardWidget,
    targetType: ChartType,
    columns: DetectedColumn[] = []
  ): { updatedWidget: DashboardWidget; appliedChanges: string[]; isFullyConfigured: boolean } {
    const { adaptedConfig, isFullyConfigured, appliedChanges } = this.adaptChartConfig(
      widget.chartType,
      targetType,
      widget.chartConfig,
      columns
    );

    const updatedWidget: DashboardWidget = {
      ...widget,
      chartType: targetType,
      chartConfig: adaptedConfig
    };

    return {
      updatedWidget,
      appliedChanges,
      isFullyConfigured
    };
  }
}
