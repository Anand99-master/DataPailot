import { VisualizationDataProcessor } from '../src/services/visualizationDataProcessor';
import { ChartConfig } from '../src/types/visualization';

export interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

const createMockConfig = (overrides: Partial<ChartConfig>): ChartConfig => ({
  chartType: 'bar',
  xAxis: 'region',
  yAxis: 'revenue',
  secondaryMeasures: [],
  aggregation: 'none',
  sortOrder: 'none',
  sortBy: 'x',
  limit: 'all',
  title: 'Test Chart',
  showLegend: true,
  showDataLabels: false,
  showGrid: true,
  binCount: 20,
  treatNullAsZero: false,
  ...overrides
});

export async function runDashboardChartDimensionMappingTests(): Promise<TestResult[]> {
  const results: TestResult[] = [];
  const record = (name: string, passed: boolean, error?: string) => {
    results.push({ name, passed, error });
  };

  // 1. Region dimension values render correctly
  try {
    const rows = [
      { region: 'Ahmedabad', revenue: 1450 },
      { region: 'Surat', revenue: 2890 },
      { region: 'Mumbai', revenue: 5000 }
    ];
    const config = createMockConfig({
      chartType: 'bar',
      xAxis: 'region',
      yAxis: 'revenue'
    });
    const processed = VisualizationDataProcessor.process(rows, config, []);

    const passed =
      processed.length === 3 &&
      processed[0].xLabel === 'Ahmedabad' &&
      processed[1].xLabel === 'Surat' &&
      processed[2].xLabel === 'Mumbai' &&
      processed[0].revenue === 1450 &&
      processed[1].revenue === 2890;

    record('1. Region dimension values render correctly on chart axes', passed,
      passed ? undefined : `Expected Ahmedabad/Surat/Mumbai, got: ${processed.map(p => p.xLabel).join(', ')}`
    );
  } catch (err: any) {
    record('1. Region dimension values render correctly on chart axes', false, err.message);
  }

  // 2. Date/month dimension values render correctly
  try {
    const rows = [
      { month: '2026-01-01 00:00:00', revenue: 12500 },
      { month: '2026-02-01 00:00:00', revenue: 15400 }
    ];
    const config = createMockConfig({
      chartType: 'line',
      xAxis: 'created_at', // Configured as created_at, but query returned month
      yAxis: 'amount'
    });
    const processed = VisualizationDataProcessor.process(rows, config, []);

    const passed =
      processed.length === 2 &&
      processed[0].xLabel.includes('Jan 2026') &&
      processed[1].xLabel.includes('Feb 2026') &&
      processed[0].rawValue === 12500;

    record('2. Date/month dimension values render correctly without (Missing)', passed,
      passed ? undefined : `Expected Jan 2026/Feb 2026, got: ${processed.map(p => p.xLabel).join(', ')}`
    );
  } catch (err: any) {
    record('2. Date/month dimension values render correctly without (Missing)', false, err.message);
  }

  // 3. Numeric metric values continue to render correctly
  try {
    const rows = [
      { category: 'Electronics', total_sales: 45000 },
      { category: 'Furniture', total_sales: 18000 }
    ];
    const config = createMockConfig({
      chartType: 'pie',
      xAxis: 'category',
      yAxis: 'sales',
      aggregation: 'sum'
    });
    const processed = VisualizationDataProcessor.process(rows, config, []);

    const passed =
      processed.length === 2 &&
      processed[0].xLabel === 'Electronics' &&
      processed[0].rawValue === 45000 &&
      processed[1].rawValue === 18000;

    record('3. Numeric metric values continue to render accurately', passed,
      passed ? undefined : `Processed point: ${JSON.stringify(processed[0])}`
    );
  } catch (err: any) {
    record('3. Numeric metric values continue to render accurately', false, err.message);
  }

  // 4. SQL result aliases match chart dimension/metric keys
  try {
    const rows = [
      { customer_id: 'CUST-101', total_orders: 14 },
      { customer_id: 'CUST-102', total_orders: 22 }
    ];
    const config = createMockConfig({
      chartType: 'bar',
      xAxis: 'customer_id',
      yAxis: 'order_id',
      aggregation: 'count'
    });
    const processed = VisualizationDataProcessor.process(rows, config, []);

    const passed =
      processed.length === 2 &&
      processed[0].xLabel === 'CUST-101' &&
      processed[0].total_orders === 14;

    record('4. SQL query result aliases match chart dimension and metric keys', passed,
      passed ? undefined : `Got xLabel=${processed[0]?.xLabel}, val=${processed[0]?.total_orders}`
    );
  } catch (err: any) {
    record('4. SQL query result aliases match chart dimension and metric keys', false, err.message);
  }

  // 5. Schema-qualified columns work
  try {
    const rows = [
      { 'public.orders.region': 'North', 'public.orders.amount': 9900 },
      { 'public.orders.region': 'South', 'public.orders.amount': 12100 }
    ];
    const config = createMockConfig({
      chartType: 'bar',
      xAxis: 'region',
      yAxis: 'amount'
    });
    const processed = VisualizationDataProcessor.process(rows, config, []);

    const passed =
      processed.length === 2 &&
      processed[0].xLabel === 'North' &&
      processed[0].rawValue === 9900;

    record('5. Schema-qualified columns correctly map to chart dimensions and measures', passed,
      passed ? undefined : `Got xLabel=${processed[0]?.xLabel}, rawValue=${processed[0]?.rawValue}`
    );
  } catch (err: any) {
    record('5. Schema-qualified columns correctly map to chart dimensions and measures', false, err.message);
  }

  // 6. Null database values still correctly display "(Missing)"
  try {
    const rows = [
      { region: 'Surat', revenue: 1500 },
      { region: null, revenue: 800 }
    ];
    const config = createMockConfig({
      chartType: 'bar',
      xAxis: 'region',
      yAxis: 'revenue'
    });
    const processed = VisualizationDataProcessor.process(rows, config, []);

    const passed =
      processed.length === 2 &&
      processed[0].xLabel === 'Surat' &&
      processed[1].xLabel === '(Missing)';

    record('6. Genuine NULL database values still correctly display "(Missing)"', passed,
      passed ? undefined : `Got row 1 label=${processed[1]?.xLabel}`
    );
  } catch (err: any) {
    record('6. Genuine NULL database values still correctly display "(Missing)"', false, err.message);
  }

  // 7. Valid strings never become "(Missing)" due to empty config or alias mismatch
  try {
    const rows = [
      { department: 'Engineering', spend: 85000 },
      { department: 'Marketing', spend: 62000 }
    ];
    const config = createMockConfig({
      chartType: 'bar',
      xAxis: '', // Empty config from template
      yAxis: ''
    });
    const processed = VisualizationDataProcessor.process(rows, config, []);

    const passed =
      processed.length === 2 &&
      processed[0].xLabel === 'Engineering' &&
      processed[1].xLabel === 'Marketing' &&
      processed[0].rawValue === 85000;

    record('7. Valid string dimension values never become "(Missing)" when config.xAxis is empty', passed,
      passed ? undefined : `Got labels: ${processed.map(p => p.xLabel).join(', ')}`
    );
  } catch (err: any) {
    record('7. Valid string dimension values never become "(Missing)" when config.xAxis is empty', false, err.message);
  }

  // 8. KPI summary calculation remains unaffected
  try {
    const rows = [
      { total_revenue: 250000, prev_revenue: 200000 }
    ];
    const config = createMockConfig({
      chartType: 'kpi',
      yAxis: 'total_revenue'
    });
    const summary = VisualizationDataProcessor.computeKpiSummary(rows, config, []);

    const passed =
      summary.currentValue === 250000 &&
      summary.previousValue === 200000 &&
      summary.changePercent === 25;

    record('8. Existing KPI summary calculation remains fully functional', passed,
      passed ? undefined : `Summary result: ${JSON.stringify(summary)}`
    );
  } catch (err: any) {
    record('8. Existing KPI summary calculation remains fully functional', false, err.message);
  }

  return results;
}
