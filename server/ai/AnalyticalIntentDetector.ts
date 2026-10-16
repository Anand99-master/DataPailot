/**
 * AnalyticalIntentDetector.ts
 * Lightweight, deterministic intent detection for DataPilot V2 AI pipeline
 */

export type AnalyticalIntentType =
  | 'aggregation'
  | 'ranking'
  | 'comparison'
  | 'trend'
  | 'top_n'
  | 'segmentation'
  | 'business_insight'
  | 'multi_step';

export interface AnalyticalIntentResult {
  primaryIntent: AnalyticalIntentType;
  detectedIntents: AnalyticalIntentType[];
  secondaryIntents: AnalyticalIntentType[];
  confidence: number;
  requiresCteOrSubquery: boolean;
  suggestedPlanSteps: string[];
  metricsFocus: string[];
}

export class AnalyticalIntentDetector {
  /**
   * Analyzes user question and returns structured analytical intents
   */
  public static detect(question: string): AnalyticalIntentResult {
    const raw = (question || '').trim();
    const lower = raw.toLowerCase();
    const detected: AnalyticalIntentType[] = [];
    const metrics: string[] = [];

    // 1. Business Insight: why, root cause, underperforming, need attention, high sales low profit
    const hasBusinessInsight =
      /\b(why|reason|reasons|root\s*cause|need\s*attention|underperform\w*|lagging|outlier|driver|drivers|bottleneck|churn|risk)\b/i.test(lower) ||
      /\b(high\s+sales\s+but\s+low\s+profit|low\s+margin\s+high\s+volume|unprofitable)\b/i.test(lower);
    if (hasBusinessInsight) {
      detected.push('business_insight');
    }

    // 2. Top-N: top 5, top 10, bottom 3, highest 10, lowest 5
    const hasTopN =
      /\b(top\s*\d+|bottom\s*\d+|highest\s*\d+|lowest\s*\d+|first\s*\d+|last\s*\d+)\b/i.test(lower);
    if (hasTopN) {
      detected.push('top_n');
    }

    // 3. Ranking: rank, ranked, top, bottom, highest, lowest, best, worst, leader, leading
    const hasRanking =
      hasTopN ||
      /\b(rank|ranked|ranking|highest|lowest|best|worst|top|bottom|leader|leading|order\s+by|descending|ascending)\b/i.test(lower);
    if (hasRanking && !detected.includes('ranking')) {
      detected.push('ranking');
    }

    // 4. Comparison: compare, comparison, vs, versus, difference, higher than, lower than
    const hasComparison =
      /\b(compare|comparison|vs|versus|difference|diff|diff\b|higher\s+than|lower\s+than|greater\s+than|less\s+than|against|ratio|relative\s+to|minus)\b/i.test(lower);
    if (hasComparison) {
      detected.push('comparison');
    }

    // 5. Trend: over time, monthly, daily, yearly, by year, by month, trend, historical, growth
    const hasTrend =
      /\b(trend|trends|over\s+time|monthly|daily|yearly|weekly|quarterly|by\s+month|by\s+year|by\s+day|growth|trajectory|timeline|seasonal|historical)\b/i.test(lower);
    if (hasTrend) {
      detected.push('trend');
    }

    // 6. Segmentation: segment, cohort, cluster, category, bucket, group by, tier, classify, distribution, by status, by region
    const hasSegmentation =
      /\b(segment|segments|segmentation|cohort|cohorts|bucket|buckets|category|categories|tier|tiers|distribution|breakdown\s+by|grouped\s+by|group\s+by|by\s+region|by\s+status|by\s+type)\b/i.test(lower);
    if (hasSegmentation) {
      detected.push('segmentation');
    }

    // 7. Multi-step Analysis: CTE, subquery, first calculate... then, difference between highest and lowest, profit margin difference
    const hasMultiStep =
      /\b(first\s+calculate|then\s+calculate|difference\s+between\s+(the\s+)?(highest|most)\s+and\s+(the\s+)?(lowest|least)|profit\s+margin\s+difference|highest\s+minus\s+lowest|percent\s+of\s+total|share\s+of\s+total|subquery|cte|window\s+function|ratio\s+of)\b/i.test(lower) ||
      (detected.includes('comparison') && detected.includes('ranking')) ||
      (detected.includes('business_insight') && (detected.includes('comparison') || detected.includes('ranking')));
    if (hasMultiStep) {
      detected.push('multi_step');
    }

    // 8. Aggregation: sum, total, count, average, avg, min, max, aggregate, breakdown
    const hasAggregation =
      /\b(sum|total|totals|count|average|avg|mean|median|min|minimum|max|maximum|aggregate|overall)\b/i.test(lower) ||
      hasTrend ||
      hasTopN;
    if (hasAggregation || detected.length === 0) {
      detected.push('aggregation');
    }

    // Extract potential metrics focus
    const metricKeywords = ['sales', 'revenue', 'profit', 'margin', 'cost', 'quantity', 'orders', 'users', 'customers', 'price', 'discount'];
    for (const kw of metricKeywords) {
      if (lower.includes(kw)) {
        metrics.push(kw);
      }
    }

    // Prioritize primary intent
    let primaryIntent: AnalyticalIntentType = 'aggregation';
    if (detected.includes('business_insight')) primaryIntent = 'business_insight';
    else if (detected.includes('multi_step')) primaryIntent = 'multi_step';
    else if (detected.includes('comparison')) primaryIntent = 'comparison';
    else if (detected.includes('top_n')) primaryIntent = 'top_n';
    else if (detected.includes('ranking')) primaryIntent = 'ranking';
    else if (detected.includes('trend')) primaryIntent = 'trend';
    else if (detected.includes('segmentation')) primaryIntent = 'segmentation';
    else primaryIntent = 'aggregation';

    // Formulate suggested plan steps
    const suggestedPlanSteps: string[] = [];
    if (primaryIntent === 'business_insight') {
      suggestedPlanSteps.push('Identify relevant entity dimension and key metrics (sales, profit, margin)');
      suggestedPlanSteps.push('Aggregate performance metrics per entity');
      suggestedPlanSteps.push('Filter entities meeting condition (e.g., high sales with low profit/margin)');
      suggestedPlanSteps.push('Order by sales descending to highlight highest-impact opportunities');
    } else if (primaryIntent === 'top_n' || primaryIntent === 'ranking') {
      suggestedPlanSteps.push('Aggregate target metrics by primary category/entity');
      suggestedPlanSteps.push('Sort descending by metric');
      suggestedPlanSteps.push('Apply limit to top N records');
    } else if (primaryIntent === 'comparison') {
      suggestedPlanSteps.push('Aggregate metrics for each comparison cohort or dimension');
      suggestedPlanSteps.push('Calculate comparative differences or variance');
    } else if (primaryIntent === 'trend') {
      suggestedPlanSteps.push('Truncate or group timestamps into temporal buckets');
      suggestedPlanSteps.push('Aggregate metric per temporal bucket and order chronologically');
    } else {
      suggestedPlanSteps.push('Aggregate metrics grouped by dimension attributes');
    }

    return {
      primaryIntent,
      detectedIntents: detected,
      secondaryIntents: detected.filter(i => i !== primaryIntent),
      confidence: 0.95,
      requiresCteOrSubquery: hasMultiStep || primaryIntent === 'business_insight',
      suggestedPlanSteps,
      metricsFocus: metrics
    };
  }
}
