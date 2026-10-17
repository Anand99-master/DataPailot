import { Dashboard, DashboardWidget, DashboardTemplateId } from '../types/dashboard';
import { DiscoveredTable } from '../types/database';
import { DashboardService } from './dashboardService';

export interface TemplateDefinition {
  id: DashboardTemplateId;
  name: string;
  description: string;
  icon: string;
  category: string;
  widgets: {
    title: string;
    description: string;
    chartType: DashboardWidget['chartType'];
    size: DashboardWidget['size'];
    suggestedTableKeywords: string[];
    suggestedMetricName: string;
    defaultSqlPlaceholder: string;
  }[];
}

export const DASHBOARD_TEMPLATES: TemplateDefinition[] = [
  {
    id: 'ecommerce',
    name: 'Ecommerce Dashboard',
    description: 'Online store analytics tracking gross merchandise value, order volume, average order value, customer acquisition, and product categories.',
    icon: 'ShoppingCart',
    category: 'Ecommerce & Retail',
    widgets: [
      {
        title: 'Gross Revenue (GMV)',
        description: 'Total revenue generated across all completed transactions',
        chartType: 'kpi',
        size: { colSpan: 3, height: 180 },
        suggestedTableKeywords: ['order', 'sale', 'payment', 'transaction', 'revenue'],
        suggestedMetricName: 'revenue',
        defaultSqlPlaceholder: 'SELECT SUM(amount) AS gross_revenue FROM orders;'
      },
      {
        title: 'Total Orders',
        description: 'Total order volume fulfilled across all channels',
        chartType: 'kpi',
        size: { colSpan: 3, height: 180 },
        suggestedTableKeywords: ['order', 'sale'],
        suggestedMetricName: 'order_count',
        defaultSqlPlaceholder: 'SELECT COUNT(*) AS total_orders FROM orders;'
      },
      {
        title: 'Average Order Value (AOV)',
        description: 'Mean revenue spent per completed order transaction',
        chartType: 'kpi',
        size: { colSpan: 3, height: 180 },
        suggestedTableKeywords: ['order', 'sale'],
        suggestedMetricName: 'avg_order_value',
        defaultSqlPlaceholder: 'SELECT AVG(amount) AS average_order_value FROM orders;'
      },
      {
        title: 'Active Shoppers',
        description: 'Distinct customer count with recorded purchases',
        chartType: 'kpi',
        size: { colSpan: 3, height: 180 },
        suggestedTableKeywords: ['customer', 'user', 'order'],
        suggestedMetricName: 'active_customers',
        defaultSqlPlaceholder: 'SELECT COUNT(DISTINCT customer_id) AS active_shoppers FROM orders;'
      },
      {
        title: 'Daily / Monthly Order Trends',
        description: 'E-commerce order volume and revenue progression over time',
        chartType: 'line',
        size: { colSpan: 8, height: 320 },
        suggestedTableKeywords: ['order', 'sale'],
        suggestedMetricName: 'order_trend',
        defaultSqlPlaceholder: 'SELECT DATE_TRUNC(\'day\', created_at) AS day, COUNT(*) AS orders, SUM(amount) AS revenue FROM orders GROUP BY 1 ORDER BY 1;'
      },
      {
        title: 'Sales by Product Category',
        description: 'Share of revenue across product departments',
        chartType: 'donut',
        size: { colSpan: 4, height: 320 },
        suggestedTableKeywords: ['product', 'category', 'order_item'],
        suggestedMetricName: 'category_share',
        defaultSqlPlaceholder: 'SELECT category, SUM(amount) AS revenue FROM order_items GROUP BY category ORDER BY revenue DESC;'
      }
    ]
  },
  {
    id: 'sales',
    name: 'Sales Performance Dashboard',
    description: 'Executive overview tracking revenue, order volumes, average order value, regional sales, and top product lines.',
    icon: 'TrendingUp',
    category: 'Revenue & Growth',
    widgets: [
      {
        title: 'Total Revenue',
        description: 'Sum of monetary sales across all completed transactions',
        chartType: 'kpi',
        size: { colSpan: 3, height: 180 },
        suggestedTableKeywords: ['order', 'sale', 'payment', 'invoice'],
        suggestedMetricName: 'revenue',
        defaultSqlPlaceholder: 'SELECT SUM(amount) AS total_revenue FROM orders;'
      },
      {
        title: 'Total Orders',
        description: 'Count of unique order records',
        chartType: 'kpi',
        size: { colSpan: 3, height: 180 },
        suggestedTableKeywords: ['order', 'sale'],
        suggestedMetricName: 'order_count',
        defaultSqlPlaceholder: 'SELECT COUNT(*) AS total_orders FROM orders;'
      },
      {
        title: 'Average Order Value (AOV)',
        description: 'Mean monetary value per order transaction',
        chartType: 'kpi',
        size: { colSpan: 3, height: 180 },
        suggestedTableKeywords: ['order', 'sale'],
        suggestedMetricName: 'avg_order_value',
        defaultSqlPlaceholder: 'SELECT AVG(amount) AS average_order_value FROM orders;'
      },
      {
        title: 'Monthly Revenue Trend',
        description: 'Chronological sales progression over time',
        chartType: 'line',
        size: { colSpan: 6, height: 320 },
        suggestedTableKeywords: ['order', 'sale'],
        suggestedMetricName: 'monthly_revenue',
        defaultSqlPlaceholder: 'SELECT DATE_TRUNC(\'month\', created_at) AS month, SUM(amount) AS revenue FROM orders GROUP BY 1 ORDER BY 1;'
      },
      {
        title: 'Revenue by Region / Territory',
        description: 'Geographical sales contribution breakdown',
        chartType: 'bar',
        size: { colSpan: 6, height: 320 },
        suggestedTableKeywords: ['order', 'customer', 'region'],
        suggestedMetricName: 'regional_revenue',
        defaultSqlPlaceholder: 'SELECT region, SUM(amount) AS revenue FROM orders GROUP BY region ORDER BY revenue DESC LIMIT 10;'
      }
    ]
  },
  {
    id: 'customer',
    name: 'Customer Analytics Dashboard',
    description: 'Track customer counts, user acquisition, repeat buyer rates, and top customer lifetime values.',
    icon: 'Users',
    category: 'Customer Success',
    widgets: [
      {
        title: 'Total Customers',
        description: 'Total registered or active customer accounts',
        chartType: 'kpi',
        size: { colSpan: 4, height: 180 },
        suggestedTableKeywords: ['customer', 'user', 'account', 'client'],
        suggestedMetricName: 'customer_count',
        defaultSqlPlaceholder: 'SELECT COUNT(*) AS total_customers FROM customers;'
      },
      {
        title: 'New Customer Signups',
        description: 'Recent customer acquisition volume',
        chartType: 'kpi',
        size: { colSpan: 4, height: 180 },
        suggestedTableKeywords: ['customer', 'user'],
        suggestedMetricName: 'new_customers',
        defaultSqlPlaceholder: 'SELECT COUNT(*) AS new_customers FROM customers WHERE created_at >= NOW() - INTERVAL \'30 days\';'
      },
      {
        title: 'Top Customers by Spend',
        description: 'High-value customer concentration',
        chartType: 'bar',
        size: { colSpan: 8, height: 320 },
        suggestedTableKeywords: ['customer', 'order'],
        suggestedMetricName: 'top_customers',
        defaultSqlPlaceholder: 'SELECT customer_id, SUM(amount) AS total_spend FROM orders GROUP BY customer_id ORDER BY total_spend DESC LIMIT 10;'
      },
      {
        title: 'Customer Distribution by Segment',
        description: 'Breakdown of customer tier, status, or plan',
        chartType: 'pie',
        size: { colSpan: 4, height: 320 },
        suggestedTableKeywords: ['customer', 'user'],
        suggestedMetricName: 'segment_distribution',
        defaultSqlPlaceholder: 'SELECT status, COUNT(*) AS count FROM customers GROUP BY status;'
      }
    ]
  },
  {
    id: 'product',
    name: 'Product Catalog & Inventory',
    description: 'Measure product inventory counts, category distribution, top revenue generators, and catalog pricing.',
    icon: 'Package',
    category: 'Catalog & Inventory',
    widgets: [
      {
        title: 'Total Active Products',
        description: 'Count of distinct product SKUs available in catalog',
        chartType: 'kpi',
        size: { colSpan: 4, height: 180 },
        suggestedTableKeywords: ['product', 'item', 'inventory', 'sku'],
        suggestedMetricName: 'product_count',
        defaultSqlPlaceholder: 'SELECT COUNT(*) AS active_products FROM products;'
      },
      {
        title: 'Products by Category',
        description: 'Catalog depth across product classifications',
        chartType: 'donut',
        size: { colSpan: 4, height: 320 },
        suggestedTableKeywords: ['product', 'category'],
        suggestedMetricName: 'category_share',
        defaultSqlPlaceholder: 'SELECT category, COUNT(*) AS items FROM products GROUP BY category ORDER BY items DESC;'
      },
      {
        title: 'Top Products by Sales Volume',
        description: 'Best-selling product items ordered by quantity',
        chartType: 'bar',
        size: { colSpan: 8, height: 320 },
        suggestedTableKeywords: ['product', 'order_item'],
        suggestedMetricName: 'product_sales',
        defaultSqlPlaceholder: 'SELECT product_name, SUM(quantity) AS total_sold FROM order_items GROUP BY product_name ORDER BY total_sold DESC LIMIT 10;'
      }
    ]
  },
  {
    id: 'operations',
    name: 'Operations & Event Logs',
    description: 'Monitor event frequencies, status code distributions, error rates, and operational timeline metrics.',
    icon: 'Activity',
    category: 'Infrastructure & Ops',
    widgets: [
      {
        title: 'Total Events Logged',
        description: 'System event volume over observed period',
        chartType: 'kpi',
        size: { colSpan: 4, height: 180 },
        suggestedTableKeywords: ['log', 'event', 'audit', 'activity'],
        suggestedMetricName: 'total_events',
        defaultSqlPlaceholder: 'SELECT COUNT(*) AS total_events FROM audit_logs;'
      },
      {
        title: 'Events by Status / Severity',
        description: 'Breakdown of severity levels or completion statuses',
        chartType: 'bar',
        size: { colSpan: 4, height: 300 },
        suggestedTableKeywords: ['log', 'event', 'status'],
        suggestedMetricName: 'severity_breakdown',
        defaultSqlPlaceholder: 'SELECT severity, COUNT(*) AS count FROM event_logs GROUP BY severity;'
      },
      {
        title: 'Operational Event Timeline',
        description: 'Hourly or daily occurrence log frequencies',
        chartType: 'area',
        size: { colSpan: 8, height: 320 },
        suggestedTableKeywords: ['log', 'event', 'timestamp'],
        suggestedMetricName: 'event_timeline',
        defaultSqlPlaceholder: 'SELECT DATE_TRUNC(\'day\', timestamp) AS day, COUNT(*) AS count FROM event_logs GROUP BY 1 ORDER BY 1;'
      }
    ]
  },
  {
    id: 'marketing',
    name: 'Marketing Dashboard',
    description: 'Campaign tracking, customer acquisition channels, lead generation, conversions, and ad spend efficiency.',
    icon: 'Megaphone',
    category: 'Marketing & Growth',
    widgets: [
      {
        title: 'Total Campaign Spend',
        description: 'Aggregate budget spent across advertising channels',
        chartType: 'kpi',
        size: { colSpan: 3, height: 180 },
        suggestedTableKeywords: ['campaign', 'marketing', 'ad', 'spend'],
        suggestedMetricName: 'total_spend',
        defaultSqlPlaceholder: 'SELECT SUM(spend) AS total_spend FROM campaigns;'
      },
      {
        title: 'Total Leads / Clicks',
        description: 'Total prospective customers acquired through marketing touchpoints',
        chartType: 'kpi',
        size: { colSpan: 3, height: 180 },
        suggestedTableKeywords: ['lead', 'click', 'campaign', 'traffic'],
        suggestedMetricName: 'total_leads',
        defaultSqlPlaceholder: 'SELECT COUNT(*) AS total_leads FROM leads;'
      },
      {
        title: 'Customer Acquisition Cost (CAC)',
        description: 'Average advertising cost required to acquire a customer',
        chartType: 'kpi',
        size: { colSpan: 3, height: 180 },
        suggestedTableKeywords: ['campaign', 'marketing'],
        suggestedMetricName: 'cac',
        defaultSqlPlaceholder: 'SELECT (SUM(spend) / NULLIF(COUNT(DISTINCT customer_id), 0)) AS cac FROM campaign_conversions;'
      },
      {
        title: 'Conversion Rate',
        description: 'Percentage of prospects converting to paying accounts',
        chartType: 'kpi',
        size: { colSpan: 3, height: 180 },
        suggestedTableKeywords: ['campaign', 'conversion'],
        suggestedMetricName: 'conversion_rate',
        defaultSqlPlaceholder: 'SELECT (COUNT(CASE WHEN converted THEN 1 END) * 100.0 / NULLIF(COUNT(*), 0)) AS conversion_rate FROM leads;'
      },
      {
        title: 'Acquisition Channels Breakdown',
        description: 'Lead and revenue distribution across channels',
        chartType: 'bar',
        size: { colSpan: 6, height: 320 },
        suggestedTableKeywords: ['campaign', 'channel', 'lead'],
        suggestedMetricName: 'channel_distribution',
        defaultSqlPlaceholder: 'SELECT channel, COUNT(*) AS total_leads FROM campaigns GROUP BY channel ORDER BY total_leads DESC;'
      },
      {
        title: 'Campaign Performance Timeline',
        description: 'Timeline of marketing impressions, clicks, and conversions',
        chartType: 'area',
        size: { colSpan: 6, height: 320 },
        suggestedTableKeywords: ['campaign', 'marketing', 'ad'],
        suggestedMetricName: 'campaign_timeline',
        defaultSqlPlaceholder: 'SELECT DATE_TRUNC(\'week\', created_at) AS week, SUM(clicks) AS clicks FROM campaigns GROUP BY 1 ORDER BY 1;'
      }
    ]
  },
  {
    id: 'student',
    name: 'Student Analytics Dashboard',
    description: 'Academic performance monitoring for universities and schools: enrollment numbers, GPA distribution, pass rates, and course completions.',
    icon: 'GraduationCap',
    category: 'Education & Academics',
    widgets: [
      {
        title: 'Total Enrolled Students',
        description: 'Count of active enrolled student records',
        chartType: 'kpi',
        size: { colSpan: 3, height: 180 },
        suggestedTableKeywords: ['student', 'enrollment', 'user'],
        suggestedMetricName: 'student_count',
        defaultSqlPlaceholder: 'SELECT COUNT(*) AS total_students FROM students;'
      },
      {
        title: 'Average Grade / GPA',
        description: 'Mean academic GPA or test score across active cohorts',
        chartType: 'kpi',
        size: { colSpan: 3, height: 180 },
        suggestedTableKeywords: ['student', 'grade', 'score', 'gpa'],
        suggestedMetricName: 'average_gpa',
        defaultSqlPlaceholder: 'SELECT AVG(gpa) AS average_gpa FROM students;'
      },
      {
        title: 'Overall Passing Rate',
        description: 'Percentage of students meeting academic graduation or passing criteria',
        chartType: 'kpi',
        size: { colSpan: 3, height: 180 },
        suggestedTableKeywords: ['student', 'grade', 'enrollment'],
        suggestedMetricName: 'passing_rate',
        defaultSqlPlaceholder: 'SELECT (COUNT(CASE WHEN grade >= 60 THEN 1 END) * 100.0 / NULLIF(COUNT(*), 0)) AS passing_rate FROM grades;'
      },
      {
        title: 'Total Courses Offered',
        description: 'Count of academic courses or degree modules available',
        chartType: 'kpi',
        size: { colSpan: 3, height: 180 },
        suggestedTableKeywords: ['course', 'class', 'subject'],
        suggestedMetricName: 'course_count',
        defaultSqlPlaceholder: 'SELECT COUNT(*) AS total_courses FROM courses;'
      },
      {
        title: 'Grade / Score Distribution',
        description: 'Histogram of student scores across grade boundaries',
        chartType: 'histogram',
        size: { colSpan: 6, height: 320 },
        suggestedTableKeywords: ['student', 'grade', 'score'],
        suggestedMetricName: 'score_distribution',
        defaultSqlPlaceholder: 'SELECT score FROM exam_results;'
      },
      {
        title: 'Enrollment by Department / Major',
        description: 'Student distribution across academic faculties and departments',
        chartType: 'bar',
        size: { colSpan: 6, height: 320 },
        suggestedTableKeywords: ['student', 'department', 'major'],
        suggestedMetricName: 'department_enrollment',
        defaultSqlPlaceholder: 'SELECT department, COUNT(*) AS student_count FROM students GROUP BY department ORDER BY student_count DESC;'
      }
    ]
  },
  {
    id: 'empty',
    name: 'Empty Dashboard',
    description: 'A clean, blank analytics canvas ready to populate with custom charts, KPIs, tables, and insight notes.',
    icon: 'PlusSquare',
    category: 'Custom & Blank',
    widgets: []
  }
];

export class DashboardTemplateService {
  /**
   * Instantiates a template into a live Dashboard.
   * Crucially, template widgets are created with placeholder state requiring real schema mapping.
   */
  public static instantiateTemplate(
    templateId: DashboardTemplateId | string,
    discoveredTables: DiscoveredTable[]
  ): Dashboard {
    const template = DASHBOARD_TEMPLATES.find(t => t.id === templateId) || DASHBOARD_TEMPLATES[0];
    const now = new Date().toISOString();

    const widgets: DashboardWidget[] = (template.widgets || []).map((w, idx) => {
      // Look for a table that matches any of the suggested keywords
      const matchedTable = discoveredTables.find(t =>
        w.suggestedTableKeywords.some(kw => t.name.toLowerCase().includes(kw))
      );

      const tableName = matchedTable ? matchedTable.name : (discoveredTables[0]?.name || 'your_table');
      const initialSql = matchedTable
        ? `SELECT * FROM "${tableName}" LIMIT 50;`
        : `-- Configure data source: map to an existing table in your database\nSELECT * FROM "${tableName}" LIMIT 50;`;

      return {
        id: `widget-tmpl-${Date.now()}-${idx}`,
        title: w.title,
        description: w.description,
        chartType: w.chartType,
        size: w.size,
        position: {
          order: idx,
          col: 0,
          row: idx
        },
        queryRef: {
          type: 'raw_sql',
          sql: initialSql,
          sourceTable: matchedTable ? tableName : undefined,
          referencedTables: matchedTable ? [tableName] : []
        },
        chartConfig: {
          chartType: w.chartType,
          xAxis: '',
          yAxis: '',
          secondaryMeasures: [],
          aggregation: 'none',
          sortOrder: 'none',
          sortBy: 'x',
          limit: 'all',
          title: w.title,
          subtitle: w.description,
          showLegend: true,
          showDataLabels: false,
          showGrid: true,
          binCount: 20,
          treatNullAsZero: false,
          samplingEnabled: false
        },
        status: matchedTable ? 'idle' : 'schema_changed',
        schemaChangeDetails: matchedTable
          ? undefined
          : {
              description: `This template widget requires mapping to a table in your database (${w.suggestedTableKeywords.join(', ')}). Click 'Configure Data' to select your table.`
            }
      };
    });

    const created: Dashboard = {
      id: `dash-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      name: template.name,
      description: template.description,
      widgets,
      filters: [],
      layout: {
        columns: 12,
        gap: 'md',
        theme: 'dark'
      },
      createdAt: now,
      updatedAt: now,
      permissions: { role: 'owner' },
      autoRefreshInterval: 0
    };

    return DashboardService.saveDashboard(created);
  }
}
