import { ChartConfig, DetectedColumn } from '../types/visualization';

export interface EducationalExplanation {
  chartTitle: string;
  whySelected: string;
  xAxisExplanation: string;
  yAxisExplanation: string;
  aggregationExplanation: string;
  interpretationGuide: string;
  studentTips: string[];
}

export class EducationalExplanationService {
  public static getExplanation(
    config: ChartConfig,
    columns: DetectedColumn[]
  ): EducationalExplanation {
    const colMap = new Map(columns.map(c => [c.name, c]));
    const xCol = config.xAxis ? colMap.get(config.xAxis) : undefined;
    const yCol = config.yAxis ? colMap.get(config.yAxis) : undefined;

    const xName = config.xAxis ? config.xAxis.replace(/_/g, ' ') : 'Dimension';
    const yName = config.yAxis ? config.yAxis.replace(/_/g, ' ') : 'Measure';
    const aggName = (config.aggregation || 'none').toUpperCase();

    let whySelected = '';
    let xAxisExplanation = '';
    let yAxisExplanation = '';
    let aggregationExplanation = '';
    let interpretationGuide = '';
    const studentTips: string[] = [];

    // Chart-type specific student explanations
    switch (config.chartType) {
      case 'bar':
      case 'horizontal_bar':
      case 'grouped_bar':
      case 'stacked_bar':
      case 'percent_bar':
        whySelected = `Bar charts are ideal for comparing categorical groups (${xName}) against numeric measures (${yName}).`;
        xAxisExplanation = `The X-axis lists discrete categories for '${xName}'.`;
        yAxisExplanation = `The Y-axis measures the ${aggName} value of '${yName}' for each category.`;
        aggregationExplanation = aggName === 'SUM'
          ? `SUM adds up all individual numbers in '${yName}' within each '${xName}' group.`
          : aggName === 'AVG'
          ? `AVG calculates the arithmetic mean of '${yName}' for each '${xName}' group.`
          : aggName === 'COUNT'
          ? `COUNT counts the total number of records/rows in each '${xName}' category.`
          : `${aggName} evaluates '${yName}' values for each category.`;
        interpretationGuide = `Taller bars represent higher values. Look for extreme categories (highest/lowest) and compare relative differences.`;
        studentTips.push(`Use sorting (ascending/descending) to quickly highlight top performers.`);
        break;

      case 'line':
      case 'area':
      case 'stacked_area':
        whySelected = `Line and Area charts excel at displaying continuous trends over chronological date/time periods or ordered sequences (${xName}).`;
        xAxisExplanation = `The X-axis represents time progression across '${xName}'.`;
        yAxisExplanation = `The Y-axis tracks fluctuations in ${aggName} of '${yName}'.`;
        aggregationExplanation = `${aggName} aggregates values occurring within each time period on the X-axis.`;
        interpretationGuide = `Look at line slopes: upward slopes indicate growth, downward slopes indicate decline, and flat regions indicate stability.`;
        studentTips.push(`Check for seasonality or repeated cyclic patterns over time.`);
        break;

      case 'pie':
      case 'donut':
        whySelected = `Pie and Donut charts visualize part-to-whole proportions, showing how individual categories share 100% of the total ${yName}.`;
        xAxisExplanation = `Slices represent distinct categorical segments of '${xName}'.`;
        yAxisExplanation = `Slice size corresponds to the ${aggName} of '${yName}' relative to the total.`;
        aggregationExplanation = `${aggName} calculates each segment's contribution toward the total metric.`;
        interpretationGuide = `Compare slice proportions. Larger arcs represent dominant categories contributing the majority share.`;
        studentTips.push(`Pie/donut charts are clearest with 7 or fewer categories.`);
        break;

      case 'scatter':
        whySelected = `Scatter plots analyze relationships and potential correlations between two continuous numerical variables (${xName} vs ${yName}).`;
        xAxisExplanation = `The X-axis represents independent values of '${xName}'.`;
        yAxisExplanation = `The Y-axis represents dependent values of '${yName}'.`;
        aggregationExplanation = `Unaggregated data points display individual co-occurrences of '${xName}' and '${yName}'.`;
        interpretationGuide = `If dots form an upward line from left to right, a positive correlation exists. If dots slope downward, a negative correlation exists.`;
        studentTips.push(`Outliers appear far away from the main cluster of data points.`);
        break;

      case 'histogram':
        whySelected = `Histograms display frequency distributions of continuous numerical values (${xName}), showing data spread and skewness.`;
        xAxisExplanation = `The X-axis groups numeric values of '${xName}' into consecutive equal bins.`;
        yAxisExplanation = `The Y-axis counts how many data rows fall inside each bin interval.`;
        aggregationExplanation = `Binning groups continuous numeric ranges into discrete frequency buckets.`;
        interpretationGuide = `Observe the shape of the distribution: bell-shaped (normal), left-skewed, right-skewed, or bimodal peaks.`;
        studentTips.push(`Adjust bin count to reveal hidden clusters or smooth out noise.`);
        break;

      case 'kpi':
        whySelected = `KPI cards emphasize single high-impact summary metrics for executive reports and quick dashboard status.`;
        xAxisExplanation = `Not applicable for single KPI metrics.`;
        yAxisExplanation = `Represents the total aggregated ${aggName} metric for '${yName}'.`;
        aggregationExplanation = `${aggName} compresses all underlying rows into one headline metric.`;
        interpretationGuide = `Focus on the prominent primary number and any percentage change indicators comparing past performance.`;
        studentTips.push(`Pair KPI cards with a supporting line chart for contextual trends.`);
        break;

      default:
        whySelected = `Tabular layouts provide clear, precise numerical reference for multi-column data views.`;
        xAxisExplanation = `Columns represent distinct attributes in the dataset.`;
        yAxisExplanation = `Rows represent individual record observations.`;
        aggregationExplanation = `Displays raw or grouped record values.`;
        interpretationGuide = `Scan rows and columns to read exact values and inspect specific record details.`;
        studentTips.push(`Filter and sort columns to pinpoint specific records.`);
        break;
    }

    return {
      chartTitle: config.title || `${config.chartType.toUpperCase()} Chart Analysis`,
      whySelected,
      xAxisExplanation,
      yAxisExplanation,
      aggregationExplanation,
      interpretationGuide,
      studentTips
    };
  }
}
