import React, { useState, useMemo } from 'react';
import {
  Sparkles,
  ShieldCheck,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Wand2,
  Layers,
  Activity,
  ArrowUpRight,
  Eye,
  X,
  Check,
  FileSearch,
  Filter,
  ExternalLink,
  Info
} from 'lucide-react';
import { ImportedDataset, DataProfile } from '../../../types/import';
import { TransformStep, CleaningPreviewResult, CleaningTabId } from '../../../types/cleaning';

export interface CleaningRecommendationItem {
  id: string;
  categoryType: 'Actionable' | 'Review Required' | 'Not Automatically Remediable';
  title: string;
  problem: string;
  whyItMatters: string;
  recommendedAction: string;
  severity: 'Critical' | 'Warning' | 'Info';
  column: string;
  affectedRowCount?: number;
  affectedPercentage?: number;
  tab: CleaningTabId;
  remediationStep?: () => TransformStep;
  maskedSamples?: string[];
  cleanableEngineType?: string;
  evidence?: string;
}

interface CleaningOverviewTabProps {
  dataset: ImportedDataset;
  pipeline: TransformStep[];
  preview: CleaningPreviewResult | null;
  onAddQuickStep: (step: TransformStep) => void;
  onNavigateTab: (tab: CleaningTabId) => void;
  onNavigateToQuality?: () => void;
}

export const CleaningOverviewTab: React.FC<CleaningOverviewTabProps> = ({
  dataset,
  pipeline,
  preview,
  onAddQuickStep,
  onNavigateTab,
  onNavigateToQuality
}) => {
  const profile = dataset.profile;
  const beforeScore = profile?.overallQualityScore ?? 75;
  const afterScore = preview?.qualityAfter?.overallQualityScore ?? beforeScore;
  const scoreDelta = afterScore - beforeScore;

  const [activeCategoryFilter, setActiveCategoryFilter] = useState<'All' | 'Actionable' | 'Review Required' | 'Not Automatically Remediable'>('All');
  const [inspectingItem, setInspectingItem] = useState<CleaningRecommendationItem | null>(null);

  const getScoreColor = (score: number) => {
    if (score >= 90) return 'text-emerald-400 border-emerald-500/40 bg-emerald-950/30';
    if (score >= 75) return 'text-blue-400 border-blue-500/40 bg-blue-950/30';
    if (score >= 60) return 'text-amber-400 border-amber-500/40 bg-amber-950/30';
    return 'text-rose-400 border-rose-500/40 bg-rose-950/30';
  };

  const getScoreCategory = (score: number) => {
    if (score >= 90) return 'Excellent';
    if (score >= 75) return 'Good';
    if (score >= 60) return 'Fair';
    return 'Poor';
  };

  const getSeverityBadge = (severity: 'Critical' | 'Warning' | 'Info') => {
    if (severity === 'Critical') {
      return (
        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-950/60 text-rose-300 border border-rose-800/60 flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse" />
          Critical
        </span>
      );
    }
    if (severity === 'Warning') {
      return (
        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-950/60 text-amber-300 border border-amber-800/60">
          Warning
        </span>
      );
    }
    return (
      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-blue-950/60 text-blue-300 border border-blue-800/60">
        Info
      </span>
    );
  };

  const getCategoryBadge = (cat: 'Actionable' | 'Review Required' | 'Not Automatically Remediable') => {
    if (cat === 'Actionable') {
      return (
        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950/50 text-emerald-300 border border-emerald-800/50 flex items-center gap-1">
          <CheckCircle2 className="w-2.5 h-2.5 text-emerald-400" />
          Actionable
        </span>
      );
    }
    if (cat === 'Review Required') {
      return (
        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-950/50 text-amber-300 border border-amber-800/50 flex items-center gap-1">
          <AlertTriangle className="w-2.5 h-2.5 text-amber-400" />
          Review Required
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-slate-800 text-slate-300 border border-slate-700 flex items-center gap-1">
        <Info className="w-2.5 h-2.5 text-slate-400" />
        Not Automatically Remediable
      </span>
    );
  };

  // Derive explicit issue -> remediation recommendations from canonical Data Quality profile
  const allRecommendations = useMemo<CleaningRecommendationItem[]>(() => {
    const recs: CleaningRecommendationItem[] = [];
    const existingStepSignatures = new Set(
      pipeline.map(s => `${s.type}:${s.column || ''}`)
    );
    let counter = 1;

    // 1. FULL ROW DUPLICATES
    if (profile?.duplicateRowCount && profile.duplicateRowCount > 0) {
      const percentage = profile.duplicateRowPercentage || 0;
      recs.push({
        id: `rec_exact_duplicates_${counter++}`,
        categoryType: 'Actionable',
        title: 'Remove Duplicate Rows',
        problem: `${profile.duplicateRowCount} fully duplicate rows (${percentage}%) detected across dataset.`,
        whyItMatters: 'Duplicate records distort aggregations, skew metrics, and lead to erroneous statistical calculations.',
        recommendedAction: 'Deduplicate dataset retaining the first occurrence of each identical row.',
        severity: percentage > 5 ? 'Critical' : 'Warning',
        column: 'TABLE_LEVEL',
        affectedRowCount: profile.duplicateRowCount,
        affectedPercentage: percentage,
        tab: 'duplicates',
        cleanableEngineType: 'REMOVE_DUPLICATES',
        remediationStep: () => ({
          id: `step_${Date.now()}_dedup`,
          type: 'REMOVE_DUPLICATES',
          description: 'Remove exact duplicate rows (keep first unique)',
          params: { columns: [], keep: 'first' },
          enabled: true,
          createdAt: new Date().toISOString()
        })
      });
    }

    // 2. PROCESS CANONICAL ISSUES FROM DATA QUALITY 2.0 ENGINE
    if (profile?.issues && Array.isArray(profile.issues)) {
      for (const issue of profile.issues) {
        const col = issue.column || 'TABLE_LEVEL';
        const iType = (issue.issueType || '').toUpperCase();
        const issueText = issue.issue.toLowerCase();

        // Already covered full row duplicate
        if (col === 'TABLE_LEVEL' && issueText.includes('duplicate')) continue;

        // A. INVALID_EMAIL (Syntax error, e.g. raj.verma@gmail missing TLD)
        if (iType.includes('EMAIL') || (col.toLowerCase().includes('email') && (issueText.includes('syntax') || issueText.includes('invalid email') || issueText.includes('malformed')))) {
          recs.push({
            id: `rec_invalid_email_${counter++}`,
            categoryType: 'Review Required',
            title: `Invalid Email Syntax in "${col}"`,
            problem: issue.issue,
            whyItMatters: issue.whyItMatters || 'Malformed email addresses bounce and cannot be used for user notifications or identity resolution.',
            recommendedAction: issue.recommendedAction || 'Email validation / text cleaning / review',
            severity: 'Critical',
            column: col,
            affectedRowCount: issue.affectedRowCount,
            affectedPercentage: issue.affectedPercentage,
            tab: 'filter',
            maskedSamples: issue.maskedSampleValues || ['r***@gmail'],
            cleanableEngineType: 'FILTER_ROWS',
            remediationStep: () => ({
              id: `step_${Date.now()}_filter_invalid_email`,
              type: 'FILTER_ROWS',
              column: col,
              description: `Filter rows with valid email pattern in "${col}"`,
              params: {
                conditions: [{ column: col, operator: 'matches_regex', value: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$' }],
                logicalOperator: 'AND'
              },
              enabled: true,
              createdAt: new Date().toISOString()
            })
          });
          continue;
        }

        // B. PHONE_FORMAT (Formatting inconsistencies in phone numbers)
        if (iType.includes('PHONE') || (col.toLowerCase().includes('phone') && (issueText.includes('format') || issueText.includes('phone') || issueText.includes('inconsistent')))) {
          recs.push({
            id: `rec_phone_format_${counter++}`,
            categoryType: 'Actionable',
            title: `Standardize Phone Numbers in "${col}"`,
            problem: issue.issue,
            whyItMatters: issue.whyItMatters || 'Erratic telephone formatting (hyphens, spaces, country codes) fractures identity lookups.',
            recommendedAction: issue.recommendedAction || 'Text cleaning / phone normalization',
            severity: issue.severity || 'Warning',
            column: col,
            affectedRowCount: issue.affectedRowCount,
            affectedPercentage: issue.affectedPercentage,
            tab: 'text',
            maskedSamples: issue.maskedSampleValues,
            cleanableEngineType: 'TEXT_CLEAN',
            remediationStep: () => ({
              id: `step_${Date.now()}_phone_clean`,
              type: 'TEXT_CLEAN',
              column: col,
              description: `Trim and normalize text padding in "${col}"`,
              params: { column: col, trim: true, collapseSpaces: true, caseTransform: 'none' },
              enabled: true,
              createdAt: new Date().toISOString()
            })
          });
          continue;
        }

        // C. CATEGORY_INCONSISTENCY (Variant spellings, casing, or whitespace in categories)
        if (iType.includes('CATEGORY') || issueText.includes('variant') || issueText.includes('category') || issueText.includes('casing')) {
          const suggestedMappings = (issue.remediation?.suggestedParams?.mappings as any[]) || [];
          recs.push({
            id: `rec_category_inconsistency_${col}_${counter++}`,
            categoryType: 'Actionable',
            title: `Standardize Category Values in "${col}"`,
            problem: issue.issue,
            whyItMatters: issue.whyItMatters || 'Inconsistent casing and spelling split single categorical dimensions into disparate buckets.',
            recommendedAction: issue.recommendedAction || 'Value Mapping to canonical category labels',
            severity: issue.severity || 'Warning',
            column: col,
            affectedRowCount: issue.affectedRowCount,
            affectedPercentage: issue.affectedPercentage,
            tab: 'mapping',
            cleanableEngineType: 'MAP_VALUES',
            remediationStep: () => ({
              id: `step_${Date.now()}_map_values_${col}`,
              type: 'MAP_VALUES',
              column: col,
              description: `Map variant representations in "${col}" to canonical labels`,
              params: {
                column: col,
                mappings: suggestedMappings.length > 0 ? suggestedMappings : [
                  { from: 'upi', to: 'UPI' },
                  { from: 'CARD', to: 'Card' },
                  { from: 'west', to: 'West' },
                  { from: 'Wst', to: 'West' }
                ],
                defaultAction: 'keep'
              },
              enabled: true,
              createdAt: new Date().toISOString()
            })
          });
          continue;
        }

        // D. MIXED_DATE_FORMAT / Non-standard dates
        if (iType.includes('DATE') || issueText.includes('mixed date') || issueText.includes('date format')) {
          recs.push({
            id: `rec_mixed_date_${col}_${counter++}`,
            categoryType: 'Actionable',
            title: `Standardize Date Format in "${col}"`,
            problem: issue.issue,
            whyItMatters: issue.whyItMatters || 'Mixed date formats cause parsing ambiguities, incorrect date arithmetic, and filter errors.',
            recommendedAction: issue.recommendedAction || 'Date Standardization to ISO YYYY-MM-DD',
            severity: issue.severity || 'Critical',
            column: col,
            affectedRowCount: issue.affectedRowCount,
            affectedPercentage: issue.affectedPercentage,
            tab: 'dates',
            cleanableEngineType: 'STANDARDIZE_DATE',
            remediationStep: () => ({
              id: `step_${Date.now()}_std_date_${col}`,
              type: 'STANDARDIZE_DATE',
              column: col,
              description: `Standardize date values in "${col}" to ISO YYYY-MM-DD`,
              params: { column: col, targetFormat: 'YYYY-MM-DD' },
              enabled: true,
              createdAt: new Date().toISOString()
            })
          });
          continue;
        }

        // E. NEGATIVE_QUANTITY (Quantity < 0)
        if (issueText.includes('negative quantity') || (col.toLowerCase().includes('quantity') && issueText.includes('negative'))) {
          recs.push({
            id: `rec_negative_quantity_${col}_${counter++}`,
            categoryType: 'Actionable',
            title: `Remediate Negative Quantity in "${col}"`,
            problem: issue.issue,
            whyItMatters: issue.whyItMatters || 'Physical quantity counts cannot be negative in standard sales orders.',
            recommendedAction: issue.recommendedAction || 'Row Filter / Conditional remediation (quantity >= 0)',
            severity: 'Critical',
            column: col,
            affectedRowCount: issue.affectedRowCount,
            affectedPercentage: issue.affectedPercentage,
            tab: 'filter',
            cleanableEngineType: 'FILTER_ROWS',
            remediationStep: () => ({
              id: `step_${Date.now()}_filter_neg_qty_${col}`,
              type: 'FILTER_ROWS',
              column: col,
              description: `Filter valid non-negative quantities in "${col}" (>= 0)`,
              params: {
                conditions: [{ column: col, operator: '>=', value: 0 }],
                logicalOperator: 'AND'
              },
              enabled: true,
              createdAt: new Date().toISOString()
            })
          });
          continue;
        }

        // F. NEGATIVE_TOTAL (Total Amount < 0)
        if (issueText.includes('negative') && (col.toLowerCase().includes('total') || col.toLowerCase().includes('price') || col.toLowerCase().includes('amount'))) {
          recs.push({
            id: `rec_negative_amount_${col}_${counter++}`,
            categoryType: 'Review Required',
            title: `Review Negative Total Amount in "${col}"`,
            problem: issue.issue,
            whyItMatters: issue.whyItMatters || 'Negative sales totals undermine revenue accounting and revenue analytics.',
            recommendedAction: issue.recommendedAction || 'Domain validation / remediation',
            severity: 'Critical',
            column: col,
            affectedRowCount: issue.affectedRowCount,
            affectedPercentage: issue.affectedPercentage,
            tab: 'filter',
            cleanableEngineType: 'FILTER_ROWS',
            remediationStep: () => ({
              id: `step_${Date.now()}_filter_neg_total_${col}`,
              type: 'FILTER_ROWS',
              column: col,
              description: `Filter non-negative records in "${col}" (>= 0)`,
              params: {
                conditions: [{ column: col, operator: '>=', value: 0 }],
                logicalOperator: 'AND'
              },
              enabled: true,
              createdAt: new Date().toISOString()
            })
          });
          continue;
        }

        // G. NUMERIC_FORMAT_TOKEN (Currency symbols, thousand separators in numbers e.g. "1,200")
        if (iType.includes('CURRENCY') || issueText.includes('currency') || issueText.includes('thousand') || issueText.includes('separator') || issueText.includes('token')) {
          recs.push({
            id: `rec_numeric_format_${col}_${counter++}`,
            categoryType: 'Actionable',
            title: `Clean Currency & Number Tokens in "${col}"`,
            problem: issue.issue,
            whyItMatters: issue.whyItMatters || 'Text-formatted currency and commas prevent mathematical aggregation and charting.',
            recommendedAction: issue.recommendedAction || 'Numeric & Currency cleaning',
            severity: issue.severity || 'Warning',
            column: col,
            affectedRowCount: issue.affectedRowCount,
            affectedPercentage: issue.affectedPercentage,
            tab: 'numeric',
            cleanableEngineType: 'NUMERIC_CLEAN',
            remediationStep: () => ({
              id: `step_${Date.now()}_num_clean_${col}`,
              type: 'NUMERIC_CLEAN',
              column: col,
              description: `Clean currency symbols and thousand commas from "${col}"`,
              params: { column: col, removeCurrency: true, removeCommas: true },
              enabled: true,
              createdAt: new Date().toISOString()
            })
          });
          continue;
        }

        // H. INVALID_NUMERIC_VALUE / Type Inconsistency (e.g. 'abc' in Quantity)
        if (iType.includes('TYPE') || issueText.includes('type inconsistency') || issueText.includes('non-numeric') || issueText.includes('expected integer')) {
          recs.push({
            id: `rec_type_inconsistency_${col}_${counter++}`,
            categoryType: 'Actionable',
            title: `Data Type Conversion in "${col}"`,
            problem: issue.issue,
            whyItMatters: issue.whyItMatters || 'Mixed data types break type safety and cause unexpected runtime query failures.',
            recommendedAction: issue.recommendedAction || 'Data Type Conversion / Numeric Cleaning',
            severity: issue.severity || 'Critical',
            column: col,
            affectedRowCount: issue.affectedRowCount,
            affectedPercentage: issue.affectedPercentage,
            tab: 'types',
            cleanableEngineType: 'CONVERT_TYPE',
            remediationStep: () => ({
              id: `step_${Date.now()}_convert_type_${col}`,
              type: 'CONVERT_TYPE',
              column: col,
              description: `Convert "${col}" to numeric with automatic invalid token handling`,
              params: { column: col, targetType: 'numeric' },
              enabled: true,
              createdAt: new Date().toISOString()
            })
          });
          continue;
        }

        // I. BUSINESS_RULE_CALCULATION (Arithmetic mismatch e.g. Total_Amount != Quantity * Unit_Price)
        if (iType.includes('BUSINESS_RULE') || issueText.includes('arithmetic') || issueText.includes('business rule') || issueText.includes('mismatch')) {
          recs.push({
            id: `rec_biz_rule_${col}_${counter++}`,
            categoryType: 'Not Automatically Remediable',
            title: `Business Rule Calculation Review in "${col}"`,
            problem: issue.issue,
            whyItMatters: issue.whyItMatters || 'Calculated amounts must reconcile with base quantity, price, and discount terms.',
            recommendedAction: issue.recommendedAction || 'Business Rule review / Calculated Column',
            severity: 'Critical',
            column: col,
            affectedRowCount: issue.affectedRowCount,
            affectedPercentage: issue.affectedPercentage,
            tab: 'calculated',
            evidence: issue.actualValue && issue.expectedValue ? `Actual: ${issue.actualValue} vs Expected: ${issue.expectedValue}` : undefined,
            cleanableEngineType: 'CALCULATED_COLUMN',
            remediationStep: () => ({
              id: `step_${Date.now()}_recompute_${col}`,
              type: 'CALCULATED_COLUMN',
              column: col,
              description: `Recompute "${col}" using business formula (Quantity * Unit_Price)`,
              params: { targetColumn: col, formula: 'quantity * unit_price' },
              enabled: true,
              createdAt: new Date().toISOString()
            })
          });
          continue;
        }

        // J. STATISTICAL OUTLIER
        if (iType.includes('OUTLIER') || issueText.includes('outlier')) {
          recs.push({
            id: `rec_outlier_${col}_${counter++}`,
            categoryType: 'Actionable',
            title: `Cap Statistical Outliers in "${col}"`,
            problem: issue.issue,
            whyItMatters: issue.whyItMatters || 'Extreme statistical outliers distort distribution averages and variance models.',
            recommendedAction: issue.recommendedAction || 'Outlier Remediation (1.5x IQR Cap)',
            severity: issue.severity || 'Warning',
            column: col,
            affectedRowCount: issue.affectedRowCount,
            affectedPercentage: issue.affectedPercentage,
            tab: 'outliers',
            cleanableEngineType: 'HANDLE_OUTLIERS',
            remediationStep: () => ({
              id: `step_${Date.now()}_outlier_${col}`,
              type: 'HANDLE_OUTLIERS',
              column: col,
              description: `Cap outliers (1.5x IQR) in "${col}"`,
              params: { column: col, method: 'iqr', action: 'cap', threshold: 1.5 },
              enabled: true,
              createdAt: new Date().toISOString()
            })
          });
          continue;
        }

        // K. MISSING VALUES / PLACEHOLDERS
        if (iType.includes('MISSING') || issueText.includes('missing') || issueText.includes('placeholder')) {
          const isPlaceholder = issueText.includes('placeholder');
          recs.push({
            id: `rec_missing_${col}_${counter++}`,
            categoryType: isPlaceholder ? 'Actionable' : 'Review Required',
            title: isPlaceholder ? `Clean Placeholders in "${col}"` : `Handle Missing Values in "${col}"`,
            problem: issue.issue,
            whyItMatters: issue.whyItMatters || 'Missing values and placeholder tokens distort aggregation and analytics.',
            recommendedAction: issue.recommendedAction || 'Missing value handling',
            severity: issue.severity || 'Warning',
            column: col,
            affectedRowCount: issue.affectedRowCount,
            affectedPercentage: issue.affectedPercentage,
            tab: 'missing',
            cleanableEngineType: 'FILL_MISSING',
            remediationStep: () => ({
              id: `step_${Date.now()}_fill_missing_${col}`,
              type: 'FILL_MISSING',
              column: col,
              description: `Handle missing or placeholder values in "${col}"`,
              params: { column: col, strategy: 'custom', customValue: null },
              enabled: true,
              createdAt: new Date().toISOString()
            })
          });
          continue;
        }

        // L. WHITESPACE / TEXT PADDING
        if (iType.includes('WHITESPACE') || issueText.includes('whitespace')) {
          recs.push({
            id: `rec_whitespace_${col}_${counter++}`,
            categoryType: 'Actionable',
            title: `Trim Whitespace in "${col}"`,
            problem: issue.issue,
            whyItMatters: issue.whyItMatters || 'Extraneous whitespace causes join failures and mismatched lookups.',
            recommendedAction: issue.recommendedAction || 'Text cleaning / Trim padding',
            severity: 'Info',
            column: col,
            affectedRowCount: issue.affectedRowCount,
            affectedPercentage: issue.affectedPercentage,
            tab: 'text',
            cleanableEngineType: 'TEXT_CLEAN',
            remediationStep: () => ({
              id: `step_${Date.now()}_trim_${col}`,
              type: 'TEXT_CLEAN',
              column: col,
              description: `Trim leading and trailing whitespace in "${col}"`,
              params: { column: col, trim: true, collapseSpaces: true, caseTransform: 'none' },
              enabled: true,
              createdAt: new Date().toISOString()
            })
          });
          continue;
        }

        // Fallback for other issues
        recs.push({
          id: `rec_issue_${col}_${counter++}`,
          categoryType: issue.severity === 'Critical' ? 'Review Required' : 'Actionable',
          title: `Data Quality Alert on "${col}"`,
          problem: issue.issue,
          whyItMatters: issue.whyItMatters || 'Data quality issue detected by semantic profile analysis.',
          recommendedAction: issue.recommendedAction || 'Inspect and configure remediation step',
          severity: issue.severity || 'Warning',
          column: col,
          affectedRowCount: issue.affectedRowCount,
          affectedPercentage: issue.affectedPercentage,
          tab: 'overview'
        });
      }
    }

    // 3. POTENTIAL DUPLICATE ENTITIES (Repeated email, phone, etc.)
    if (profile?.potentialDuplicateEntities && Array.isArray(profile.potentialDuplicateEntities)) {
      for (const ent of profile.potentialDuplicateEntities) {
        const alreadyListed = recs.some(r => r.column === ent.column && r.title.toLowerCase().includes('duplicate entity'));
        if (!alreadyListed) {
          recs.push({
            id: `rec_entity_dup_${ent.column}_${counter++}`,
            categoryType: 'Review Required',
            title: `Duplicate Entity Review on "${ent.column}"`,
            problem: `Repeated contact or identity values detected across ${ent.duplicateGroupsCount || 1} distinct entity groups.`,
            whyItMatters: 'Repeated customer emails or phone numbers indicate multiple accounts or shared contact records that require review.',
            recommendedAction: 'Duplicate review / deduplication',
            severity: 'Warning',
            column: ent.column,
            tab: 'duplicates',
            cleanableEngineType: 'REMOVE_DUPLICATES',
            remediationStep: () => ({
              id: `step_${Date.now()}_entity_dedup_${ent.column}`,
              type: 'REMOVE_DUPLICATES',
              column: ent.column,
              description: `Deduplicate records based on entity column "${ent.column}"`,
              params: { columns: [ent.column], keep: 'first' },
              enabled: true,
              createdAt: new Date().toISOString()
            })
          });
        }
      }
    }

    // 4. BUSINESS RULES
    if (profile?.businessRules && Array.isArray(profile.businessRules)) {
      for (const rule of profile.businessRules) {
        const targetCol = rule.columns[0] || 'TABLE_LEVEL';
        const alreadyListed = recs.some(r => r.column === targetCol && r.categoryType === 'Not Automatically Remediable');
        if (!alreadyListed) {
          recs.push({
            id: `rec_rule_eval_${targetCol}_${counter++}`,
            categoryType: 'Not Automatically Remediable',
            title: `Business Rule: ${rule.ruleName}`,
            problem: `Rule condition "${rule.formulaOrCondition}" violated in ${rule.affectedRowCount} rows (${rule.affectedPercentage}%).`,
            whyItMatters: 'Business rules ensure operational domain integrity across interrelated transaction attributes.',
            recommendedAction: 'Business Rule review / Calculated Column',
            severity: 'Critical',
            column: targetCol,
            affectedRowCount: rule.affectedRowCount,
            affectedPercentage: rule.affectedPercentage,
            tab: 'calculated',
            evidence: rule.examples?.[0] ? `Example: actual ${JSON.stringify(rule.examples[0].actual)} vs expected ${rule.examples[0].expected}` : undefined
          });
        }
      }
    }

    // 5. COLUMN-LEVEL FALLBACKS (if not captured via issues)
    if (profile?.columns) {
      for (const [colName, col] of Object.entries(profile.columns)) {
        // Outliers
        if (col.outlierCount && col.outlierCount > 0 && !recs.some(r => r.column === colName && r.title.toLowerCase().includes('outlier'))) {
          recs.push({
            id: `rec_outlier_col_${colName}`,
            categoryType: 'Actionable',
            title: `Cap Statistical Outliers in "${colName}"`,
            problem: `${col.outlierCount} outliers detected (1.5x IQR).`,
            whyItMatters: 'Extreme statistical outliers distort distribution averages and variance models.',
            recommendedAction: 'Outlier Remediation (1.5x IQR Cap)',
            severity: 'Warning',
            column: colName,
            tab: 'outliers',
            cleanableEngineType: 'HANDLE_OUTLIERS',
            remediationStep: () => ({
              id: `step_${Date.now()}_outlier_${colName}`,
              type: 'HANDLE_OUTLIERS',
              column: colName,
              description: `Cap outliers (1.5x IQR) in "${colName}"`,
              params: { column: colName, method: 'iqr', action: 'cap', threshold: 1.5 },
              enabled: true,
              createdAt: new Date().toISOString()
            })
          });
        }

        // Whitespace
        if (col.whitespaceCount && col.whitespaceCount > 0 && !recs.some(r => r.column === colName && r.title.toLowerCase().includes('whitespace'))) {
          recs.push({
            id: `rec_ws_col_${colName}`,
            categoryType: 'Actionable',
            title: `Trim Whitespace in "${colName}"`,
            problem: `${col.whitespaceCount} untrimmed or whitespace-padded text strings detected.`,
            whyItMatters: 'Padding whitespace causes group fragmentation and joins to fail.',
            recommendedAction: 'Apply Text Cleaning to trim padding.',
            severity: 'Info',
            column: colName,
            tab: 'text',
            cleanableEngineType: 'TEXT_CLEAN',
            remediationStep: () => ({
              id: `step_${Date.now()}_trim_${colName}`,
              type: 'TEXT_CLEAN',
              column: colName,
              description: `Trim whitespace in "${colName}"`,
              params: { column: colName, trim: true, collapseSpaces: true, caseTransform: 'none' },
              enabled: true,
              createdAt: new Date().toISOString()
            })
          });
        }
      }
    }

    return recs;
  }, [profile, pipeline]);

  // Counts by Category
  const actionableCount = useMemo(() => allRecommendations.filter(r => r.categoryType === 'Actionable').length, [allRecommendations]);
  const reviewCount = useMemo(() => allRecommendations.filter(r => r.categoryType === 'Review Required').length, [allRecommendations]);
  const notAutoCount = useMemo(() => allRecommendations.filter(r => r.categoryType === 'Not Automatically Remediable').length, [allRecommendations]);

  const filteredRecommendations = useMemo(() => {
    if (activeCategoryFilter === 'All') return allRecommendations;
    return allRecommendations.filter(r => r.categoryType === activeCategoryFilter);
  }, [allRecommendations, activeCategoryFilter]);

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Quality Score & Cleaning Metric Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {/* Canonical Current Data Quality Score */}
        <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Current Data Quality</div>
            <div className="flex items-baseline space-x-2 mt-1">
              <span className={`text-3xl font-bold font-mono ${getScoreColor(beforeScore).split(' ')[0]}`}>
                {beforeScore}
              </span>
              <span className="text-sm font-medium text-slate-400">/ 100</span>
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              {getScoreCategory(beforeScore)} Quality • Canonical Score
            </div>
          </div>
          <div className={`p-3 rounded-xl border ${getScoreColor(beforeScore)}`}>
            <ShieldCheck className="w-6 h-6" />
          </div>
        </div>

        {/* Transition / Delta */}
        <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 flex flex-col justify-center items-center text-center">
          <div className="flex items-center space-x-2 text-indigo-400 font-semibold text-xs uppercase tracking-wider mb-1">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Transformation Impact</span>
          </div>
          <div className="flex items-center space-x-3">
            <span className="text-xl font-mono text-slate-400">{beforeScore}</span>
            <ArrowRight className="w-4 h-4 text-indigo-400 animate-pulse" />
            <span className={`text-2xl font-mono font-bold ${getScoreColor(afterScore).split(' ')[0]}`}>
              {afterScore}
            </span>
          </div>
          <div className="text-xs mt-1">
            {scoreDelta > 0 ? (
              <span className="text-emerald-400 font-semibold">+{scoreDelta} points improvement</span>
            ) : scoreDelta === 0 ? (
              <span className="text-slate-400">No score change pending</span>
            ) : (
              <span className="text-rose-400">{scoreDelta} points</span>
            )}
          </div>
        </div>

        {/* Actionable Issue Breakdown */}
        <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 flex flex-col justify-between">
          <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Actionable Cleaning Issues</div>
          <div className="grid grid-cols-3 gap-2 mt-2">
            <div className="p-2 rounded-lg bg-emerald-950/30 border border-emerald-900/40 text-center">
              <div className="text-lg font-bold font-mono text-emerald-400">{actionableCount}</div>
              <div className="text-[10px] text-emerald-300 font-medium">Actionable</div>
            </div>
            <div className="p-2 rounded-lg bg-amber-950/30 border border-amber-900/40 text-center">
              <div className="text-lg font-bold font-mono text-amber-400">{reviewCount}</div>
              <div className="text-[10px] text-amber-300 font-medium">Review</div>
            </div>
            <div className="p-2 rounded-lg bg-slate-800/60 border border-slate-700/60 text-center">
              <div className="text-lg font-bold font-mono text-slate-300">{notAutoCount}</div>
              <div className="text-[10px] text-slate-400 font-medium">Not Auto</div>
            </div>
          </div>
        </div>

        {/* Pipeline Status */}
        <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Pipeline Status</div>
            <div className="text-xl font-bold text-white mt-1">
              {pipeline.filter(s => s.enabled).length} Active Steps
            </div>
            <div className="text-xs text-slate-400 mt-0.5">
              {preview ? `${preview.affectedRowCount} rows affected` : 'Preview pending'}
            </div>
          </div>
          <div className="p-3 rounded-xl border border-indigo-500/30 bg-indigo-950/30 text-indigo-400">
            <Layers className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* AI Assistant Banner */}
      <div className="p-4 rounded-xl bg-gradient-to-r from-indigo-950/50 via-slate-900/80 to-purple-950/40 border border-indigo-500/30 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 flex-shrink-0">
            <Wand2 className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <span className="text-xs font-bold text-white">AI-Assisted Data Cleaning & Auto-Clean Plan</span>
              <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                Phase 15.5
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Derived from canonical Data Quality issues. Plan transformations, filter anomalies, and audit before-and-after score impact.
            </p>
          </div>
        </div>
        <div className="flex items-center space-x-2">
          {onNavigateToQuality && (
            <button
              onClick={onNavigateToQuality}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center space-x-1.5 border border-slate-700 transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>View Data Quality 2.0</span>
            </button>
          )}
          <button
            onClick={() => onNavigateTab('ai-assistant')}
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center space-x-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Launch AI Cleaning Assistant</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Dataset Summary Specs */}
      <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3 flex items-center gap-1.5">
          <Activity className="w-4 h-4 text-emerald-400" />
          <span>Dataset Characteristics</span>
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="p-3 rounded-lg bg-slate-950/50 border border-slate-800/80">
            <div className="text-slate-500 text-xs">Dataset Name</div>
            <div className="text-sm font-semibold text-white font-mono truncate mt-0.5">{dataset.name}</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-950/50 border border-slate-800/80">
            <div className="text-slate-500 text-xs">Original Rows</div>
            <div className="text-sm font-semibold text-white font-mono mt-0.5">
              {dataset.rowCount.toLocaleString()}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-950/50 border border-slate-800/80">
            <div className="text-slate-500 text-xs">Cleaned Rows (Preview)</div>
            <div className="text-sm font-semibold text-emerald-400 font-mono mt-0.5">
              {preview ? preview.totalCleanedRows.toLocaleString() : dataset.rowCount.toLocaleString()}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-950/50 border border-slate-800/80">
            <div className="text-slate-500 text-xs">Column Count</div>
            <div className="text-sm font-semibold text-white font-mono mt-0.5">{dataset.columns.length} columns</div>
          </div>
        </div>
      </div>

      {/* Recommended Cleaning Operations Derived from Data Quality */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Wand2 className="w-4 h-4 text-indigo-400" />
              <span>Recommended Cleaning & Remediation Actions</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Grounded in the canonical Data Quality 2.0 findings for this dataset.
            </p>
          </div>

          {/* Actionability Filter Tabs */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-900 border border-slate-800">
            {(['All', 'Actionable', 'Review Required', 'Not Automatically Remediable'] as const).map(cat => {
              const count = cat === 'All'
                ? allRecommendations.length
                : cat === 'Actionable'
                  ? actionableCount
                  : cat === 'Review Required'
                    ? reviewCount
                    : notAutoCount;
              return (
                <button
                  key={cat}
                  onClick={() => setActiveCategoryFilter(cat)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
                    activeCategoryFilter === cat
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <span>{cat === 'Not Automatically Remediable' ? 'Not Auto' : cat}</span>
                  <span className={`px-1 py-0.2 rounded text-[10px] font-mono ${
                    activeCategoryFilter === cat ? 'bg-indigo-700 text-white' : 'bg-slate-800 text-slate-400'
                  }`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {filteredRecommendations.length === 0 ? (
          <div className="p-8 rounded-xl bg-slate-900/40 border border-slate-800 text-center">
            <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-300">No issues found in this category</p>
            <p className="text-xs text-slate-500 mt-1">
              Select another category tab or use the transformation tabs above to explore other data operations.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredRecommendations.map(rec => (
              <div
                key={rec.id}
                className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 hover:border-slate-700 transition-colors flex flex-col justify-between space-y-3"
              >
                <div className="space-y-2">
                  {/* Card Header: Badges & Column */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center space-x-2">
                      {getSeverityBadge(rec.severity)}
                      {getCategoryBadge(rec.categoryType)}
                    </div>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-medium bg-slate-800 text-indigo-300 border border-slate-700/80">
                      {rec.column}
                    </span>
                  </div>

                  {/* Title & Problem */}
                  <div>
                    <h4 className="text-sm font-semibold text-white">{rec.title}</h4>
                    <p className="text-xs text-slate-300 mt-1 leading-relaxed">{rec.problem}</p>
                  </div>

                  {/* Why It Matters */}
                  <div className="p-2.5 rounded-lg bg-slate-950/60 border border-slate-800/80 text-[11px] text-slate-400 space-y-1">
                    <div className="font-medium text-slate-300 flex items-center gap-1">
                      <Info className="w-3 h-3 text-slate-400" />
                      <span>Why it matters:</span>
                    </div>
                    <div className="text-slate-400 leading-normal">{rec.whyItMatters}</div>
                  </div>

                  {/* Masked evidence if available */}
                  {rec.maskedSamples && rec.maskedSamples.length > 0 && (
                    <div className="text-[11px] text-slate-400 flex items-center gap-1.5 flex-wrap">
                      <span className="text-slate-500 font-medium">Sample Evidence:</span>
                      {rec.maskedSamples.map((s, idx) => (
                        <code key={idx} className="px-1.5 py-0.5 rounded bg-slate-950 text-amber-300 font-mono text-[10px] border border-slate-800">
                          {s}
                        </code>
                      ))}
                    </div>
                  )}

                  {rec.evidence && (
                    <div className="text-[11px] text-slate-400">
                      <code className="px-1.5 py-0.5 rounded bg-slate-950 text-rose-300 font-mono text-[10px] border border-slate-800">
                        {rec.evidence}
                      </code>
                    </div>
                  )}
                </div>

                {/* Card Actions Footer */}
                <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] text-slate-500">
                    {rec.affectedRowCount !== undefined ? `${rec.affectedRowCount} rows affected` : 'Dataset issue'}
                  </div>
                  <div className="flex items-center space-x-2">
                    {/* Inspect Rows Button */}
                    <button
                      onClick={() => setInspectingItem(rec)}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors cursor-pointer flex items-center space-x-1"
                      title="Inspect rows and evidence"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Inspect Rows</span>
                    </button>

                    {/* Primary Action Button */}
                    {rec.categoryType === 'Actionable' && rec.remediationStep ? (
                      <button
                        onClick={() => onAddQuickStep(rec.remediationStep!())}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-colors cursor-pointer flex items-center space-x-1 shadow-xs"
                      >
                        <span>+ Add Step</span>
                      </button>
                    ) : rec.categoryType === 'Review Required' ? (
                      <button
                        onClick={() => onNavigateTab(rec.tab)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-600/80 hover:bg-amber-600 text-white transition-colors cursor-pointer flex items-center space-x-1 shadow-xs"
                      >
                        <span>Configure Step</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    ) : (
                      onNavigateToQuality ? (
                        <button
                          onClick={onNavigateToQuality}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-indigo-500/40 transition-colors cursor-pointer flex items-center space-x-1"
                        >
                          <span>Open in DQ</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      ) : (
                        <button
                          onClick={() => onNavigateTab(rec.tab)}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-indigo-500/40 transition-colors cursor-pointer flex items-center space-x-1"
                        >
                          <span>Review</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Inspect Rows Modal */}
      {inspectingItem && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-3xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="p-4 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <div className="p-2 rounded-lg bg-indigo-950/60 text-indigo-400 border border-indigo-800/40">
                  <FileSearch className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center space-x-2">
                    <h3 className="text-sm font-bold text-white">{inspectingItem.title}</h3>
                    {getSeverityBadge(inspectingItem.severity)}
                    {getCategoryBadge(inspectingItem.categoryType)}
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Target Column: <code className="text-indigo-300 font-mono">{inspectingItem.column}</code>
                  </p>
                </div>
              </div>
              <button
                onClick={() => setInspectingItem(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-4">
              {/* Problem & Why It Matters */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                  <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">Issue Description</div>
                  <p className="text-xs text-slate-200 leading-relaxed">{inspectingItem.problem}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                  <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">Recommended Remediation</div>
                  <p className="text-xs text-emerald-300 leading-relaxed">{inspectingItem.recommendedAction}</p>
                </div>
              </div>

              {/* Sample Evidence */}
              {inspectingItem.maskedSamples && inspectingItem.maskedSamples.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-950/50 border border-slate-800">
                  <div className="text-xs font-semibold text-slate-300 mb-2">Masked Sample Evidence:</div>
                  <div className="flex flex-wrap gap-2">
                    {inspectingItem.maskedSamples.map((sample, idx) => (
                      <span key={idx} className="px-2 py-1 rounded bg-slate-900 border border-slate-800 font-mono text-xs text-amber-300">
                        {sample}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Data Preview Table */}
              <div>
                <div className="text-xs font-semibold text-slate-300 mb-2 flex items-center justify-between">
                  <span>Dataset Preview Rows (Column: {inspectingItem.column}):</span>
                  <span className="text-[11px] text-slate-500">Showing first sample rows</span>
                </div>
                <div className="rounded-xl border border-slate-800 overflow-x-auto max-h-60 bg-slate-950/50">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-900 sticky top-0 border-b border-slate-800 text-slate-400">
                      <tr>
                        <th className="py-2 px-3 font-semibold">#</th>
                        {dataset.columns.slice(0, 7).map(c => (
                          <th
                            key={c.name}
                            className={`py-2 px-3 font-semibold ${
                              c.name === inspectingItem.column ? 'text-indigo-400 bg-indigo-950/30' : ''
                            }`}
                          >
                            {c.name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 font-mono text-[11px]">
                      {(dataset.previewRows || []).slice(0, 10).map((row, rIdx) => (
                        <tr key={rIdx} className="hover:bg-slate-900/60">
                          <td className="py-1.5 px-3 text-slate-500">{rIdx + 1}</td>
                          {dataset.columns.slice(0, 7).map(c => {
                            const val = row[c.name];
                            const isTarget = c.name === inspectingItem.column;
                            return (
                              <td
                                key={c.name}
                                className={`py-1.5 px-3 truncate max-w-[180px] ${
                                  isTarget ? 'text-white font-bold bg-indigo-950/20' : 'text-slate-400'
                                }`}
                              >
                                {val === null || val === undefined ? (
                                  <span className="text-slate-600 italic">null</span>
                                ) : (
                                  String(val)
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between">
              <button
                onClick={() => setInspectingItem(null)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Close
              </button>
              <div className="flex items-center space-x-2">
                {inspectingItem.remediationStep && (
                  <button
                    onClick={() => {
                      onAddQuickStep(inspectingItem.remediationStep!());
                      setInspectingItem(null);
                    }}
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-colors cursor-pointer shadow-xs flex items-center space-x-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Apply Remediation to Pipeline</span>
                  </button>
                )}
                <button
                  onClick={() => {
                    onNavigateTab(inspectingItem.tab);
                    setInspectingItem(null);
                  }}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors cursor-pointer flex items-center space-x-1.5"
                >
                  <span>Open {inspectingItem.tab.replace(/-/g, ' ')} tab</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
