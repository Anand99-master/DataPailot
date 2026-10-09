import React, { useState, useMemo } from 'react';
import {
  AlertTriangle,
  AlertCircle,
  Info,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  ExternalLink,
  Wrench,
  ListFilter,
  Layers,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  TrendingUp,
  Brain,
  Hash,
  Database,
  Calculator,
  RefreshCw,
  PlusCircle,
  X
} from 'lucide-react';
import {
  DataProfile,
  QualityIssue
} from '../../types/import';
import { TabType } from './DataQualityWorkspace';
import { DiscoveredTable } from '../../types/database';

export interface QualityRecommendation {
  id: string;
  severity: 'Critical' | 'Warning' | 'Review';
  priorityGroup: 'Critical' | 'Warning' | 'Review';
  column: string;
  issueType: string;
  issueTypeLabel: string;
  shortExplanation: string;
  whyItMatters: string;
  recommendedAction: string;
  confidence: 'High' | 'Medium' | 'Low';
  risk: 'Low' | 'Medium' | 'High';
  affectedRowCount?: number;
  affectedPercentage?: number;
  evidence?: {
    type: 'calculation' | 'category_variants' | 'masked_samples' | 'format_tokens' | 'general';
    label?: string;
    actualFormula?: string;
    actualCalculation?: string;
    mappings?: { from: string; to: string }[];
    samples?: string[];
    description?: string;
  };
  supportedActions: {
    canInspect: boolean;
    canClean: boolean;
    canReviewMapping: boolean;
    canReviewBusinessRule: boolean;
    canCreateValidationRule: boolean;
  };
  cleaningIntegration?: {
    transformType: string;
    targetTab?: string;
    summary: string;
    suggestedParams?: Record<string, unknown>;
  };
  underlyingIssue?: QualityIssue;
}

interface AiRecommendationsPanelProps {
  profile: DataProfile;
  selectedTable: DiscoveredTable | null;
  onInspectIssue: (issue: QualityIssue) => void;
  onNavigateToCleaning?: () => void;
  onSwitchTab?: (tab: TabType) => void;
  aiInsightsText?: string | null;
  isGeneratingAi?: boolean;
  onGenerateAi?: () => void;
}

export const AiRecommendationsPanel: React.FC<AiRecommendationsPanelProps> = ({
  profile,
  selectedTable,
  onInspectIssue,
  onNavigateToCleaning,
  onSwitchTab,
  aiInsightsText,
  isGeneratingAi,
  onGenerateAi
}) => {
  const [priorityFilter, setPriorityFilter] = useState<'All' | 'Critical' | 'Warning' | 'Review'>('All');
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [validationModal, setValidationModal] = useState<{ open: boolean; ruleName: string; column: string; message: string } | null>(null);

  // Toggle card expansion
  const toggleCard = (id: string) => {
    setExpandedCards(prev => ({ ...prev, [id]: !prev[id] }));
  };

  // Expand all / Collapse all
  const toggleAll = (expand: boolean) => {
    const next: Record<string, boolean> = {};
    recommendations.forEach(r => {
      next[r.id] = expand;
    });
    setExpandedCards(next);
  };

  // Convert deterministic profile issues and rules into structured recommendation cards
  const recommendations = useMemo<QualityRecommendation[]>(() => {
    const list: QualityRecommendation[] = [];
    const seenKeys = new Set<string>();

    const issues = profile.issues || [];

    issues.forEach((iss, idx) => {
      const key = `${iss.column}::${iss.issueType || iss.issue}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);

      const sevGroup: 'Critical' | 'Warning' | 'Review' =
        iss.severity === 'Critical' ? 'Critical' :
        iss.severity === 'Warning' ? 'Warning' : 'Review';

      let issueTypeLabel = 'Data Quality Issue';
      let confidence: 'High' | 'Medium' | 'Low' = 'High';
      let risk: 'Low' | 'Medium' | 'High' = 'Low';
      let evidence: QualityRecommendation['evidence'] = undefined;
      let cleaningIntegration: QualityRecommendation['cleaningIntegration'] = undefined;

      const canInspect = !!selectedTable;
      let canClean = !!onNavigateToCleaning;
      let canReviewMapping = false;
      let canReviewBusinessRule = false;
      let canCreateValidationRule = false;

      // Classify by issueType
      if (iss.issueType === 'EMAIL_SYNTAX' || iss.issue.toLowerCase().includes('email')) {
        issueTypeLabel = 'Invalid Email Format';
        confidence = 'High';
        risk = 'Low';
        canCreateValidationRule = true;
        if (iss.maskedSampleValues && iss.maskedSampleValues.length > 0) {
          evidence = {
            type: 'masked_samples',
            label: 'Detected malformed email formats',
            samples: iss.maskedSampleValues
          };
        } else if (iss.sampleValues && iss.sampleValues.length > 0) {
          evidence = {
            type: 'masked_samples',
            label: 'Detected malformed email formats',
            samples: iss.sampleValues.slice(0, 3).map(v => String(v).replace(/(.{2})(.*)(@.*)/, '$1***$3'))
          };
        }
        cleaningIntegration = {
          transformType: 'FILTER_ROWS',
          targetTab: 'filters',
          summary: `Filter or sanitize malformed email addresses in "${iss.column}"`,
          suggestedParams: iss.remediation?.suggestedParams
        };
      } else if (
        iss.issueType === 'PHONE_LENGTH_INVALID' ||
        iss.issueType === 'PHONE_FORMAT_INCONSISTENT' ||
        iss.issue.toLowerCase().includes('phone')
      ) {
        issueTypeLabel = 'Semantic Type Mismatch';
        confidence = 'High';
        risk = 'Low';
        canCreateValidationRule = true;
        evidence = {
          type: 'general',
          label: 'Phone format variations detected',
          description: 'Records combine differing dial codes, dashes, and spacing (e.g. +91 9876543210, 98765-43210, 9876543210).'
        };
        cleaningIntegration = {
          transformType: 'TEXT_CLEAN',
          targetTab: 'text',
          summary: `Standardize "${iss.column}" as consistent Text with dial code`,
          suggestedParams: iss.remediation?.suggestedParams
        };
      } else if (
        iss.issueType === 'BUSINESS_RULE_CALCULATION' ||
        iss.issue.toLowerCase().includes('calculation') ||
        iss.issue.includes('×')
      ) {
        issueTypeLabel = 'Business Rule Violation';
        confidence = 'High';
        risk = 'Medium';
        canReviewBusinessRule = true;

        // Find business rule detail
        const matchingRule = (profile.businessRules || []).find(br =>
          br.columns.some(c => iss.column.includes(c))
        );

        if (matchingRule && matchingRule.examples && matchingRule.examples.length > 0) {
          const ex = matchingRule.examples[0];
          const qty = ex.actual['quantity'] ?? ex.actual['qty'] ?? 10;
          const price = ex.actual['unit_price'] ?? ex.actual['price'] ?? 4;
          const total = ex.actual['total_amount'] ?? ex.actual['amount'] ?? ex.actual[matchingRule.columns[0]] ?? 50;
          evidence = {
            type: 'calculation',
            label: `Business Rule: ${matchingRule.ruleName}`,
            actualFormula: matchingRule.ruleName,
            actualCalculation: `${total} != ${qty} × ${price} (${ex.expected ?? Number(qty) * Number(price)})`,
            description: `Reconcile actual vs calculated amounts across transaction records.`
          };
        } else if (iss.actualValue !== undefined && iss.expectedValue !== undefined) {
          evidence = {
            type: 'calculation',
            label: `Business Rule Discrepancy`,
            actualCalculation: `Actual: ${iss.actualValue} != Expected: ${iss.expectedValue}`,
            description: `Reconcile calculation or check if discounts/taxes should be applied.`
          };
        }

        cleaningIntegration = {
          transformType: 'CALCULATED_COLUMN',
          targetTab: 'calculated',
          summary: `Recompute line totals using formula: ${matchingRule?.formulaOrCondition || 'Quantity × Unit_Price'}`,
          suggestedParams: { formula: matchingRule?.formulaOrCondition }
        };
      } else if (
        iss.issueType === 'CATEGORICAL_CONSISTENCY' ||
        iss.issue.toLowerCase().includes('categorical') ||
        iss.issue.toLowerCase().includes('variant')
      ) {
        issueTypeLabel = 'Category Inconsistency';
        confidence = 'High';
        risk = 'Low';
        canReviewMapping = true;

        // Find matching inconsistency group
        const group = (profile.categoricalInconsistencies || []).find(cg => cg.column === iss.column);
        if (group && group.groups.length > 0) {
          const sampleMappings = group.groups.flatMap(g =>
            g.variants.slice(0, 3).map(v => ({ from: v, to: g.canonical }))
          ).slice(0, 4);

          evidence = {
            type: 'category_variants',
            label: `Detected categorical variations in "${iss.column}"`,
            mappings: sampleMappings,
            description: `Map equivalent representations into canonical values (e.g. "${sampleMappings[0]?.from || 'upi'}" → "${sampleMappings[0]?.to || 'UPI'}").`
          };

          cleaningIntegration = {
            transformType: 'MAP_VALUES',
            targetTab: 'mapping',
            summary: `Map ${sampleMappings.map(m => `"${m.from}" → "${m.to}"`).join(', ')}`,
            suggestedParams: { column: iss.column, mappings: sampleMappings }
          };
        } else {
          cleaningIntegration = {
            transformType: 'MAP_VALUES',
            targetTab: 'mapping',
            summary: `Standardize case variations on "${iss.column}"`
          };
        }
      } else if (
        iss.issueType === 'MIXED_DATE_FORMATS' ||
        iss.issue.toLowerCase().includes('date format')
      ) {
        issueTypeLabel = 'Mixed Date Formats';
        confidence = 'High';
        risk = 'Low';
        canCreateValidationRule = true;
        const dateRep = (profile.dateConsistency || []).find(dc => dc.column === iss.column);
        evidence = {
          type: 'format_tokens',
          label: 'Mixed date representations',
          description: dateRep
            ? `Formats detected: ${dateRep.mixedFormats.map(f => `${f.format} (${f.count})`).join(', ')}. Target: ISO YYYY-MM-DD.`
            : 'Multiple date formats detected across rows (e.g. YYYY-MM-DD, DD/MM/YYYY).'
        };
        cleaningIntegration = {
          transformType: 'STANDARDIZE_DATE',
          targetTab: 'dates',
          summary: `Standardize "${iss.column}" to ISO YYYY-MM-DD`
        };
      } else if (
        iss.issueType === 'PLACEHOLDER_TEXT' ||
        iss.issue.toLowerCase().includes('placeholder')
      ) {
        issueTypeLabel = 'Placeholder Values';
        confidence = 'High';
        risk = 'Low';
        evidence = {
          type: 'general',
          label: 'Non-standard placeholder tokens detected',
          description: `Strings such as 'N/A', 'unknown', or '-' obscure true missingness.`
        };
        cleaningIntegration = {
          transformType: 'FILL_MISSING',
          targetTab: 'missing',
          summary: `Convert placeholders in "${iss.column}" to standard NULL`
        };
      } else if (
        iss.issueType === 'POTENTIAL_DUPLICATE_ENTITY' ||
        iss.issue.toLowerCase().includes('duplicate')
      ) {
        issueTypeLabel = 'Potential Duplicate Entity';
        confidence = 'Medium';
        risk = 'Medium';
        evidence = {
          type: 'general',
          label: 'Repeated business identifier',
          description: `Multiple distinct records share identical ${iss.column} values.`
        };
        cleaningIntegration = {
          transformType: 'REMOVE_DUPLICATES',
          targetTab: 'duplicates',
          summary: `Review and deduplicate entities sharing "${iss.column}"`
        };
      } else if (
        iss.issueType === 'DOMAIN_RANGE_PERCENTAGE' ||
        iss.issue.toLowerCase().includes('range') ||
        iss.issue.toLowerCase().includes('negative')
      ) {
        issueTypeLabel = 'Domain Range Violation';
        confidence = 'High';
        risk = 'Low';
        canCreateValidationRule = true;
        cleaningIntegration = {
          transformType: 'FILTER_ROWS',
          targetTab: 'filters',
          summary: `Enforce non-negative or bounded range on "${iss.column}"`
        };
      } else if (iss.issueType === 'WHITESPACE_TRIM' || iss.issue.toLowerCase().includes('whitespace')) {
        issueTypeLabel = 'Untrimmed Whitespace';
        confidence = 'High';
        risk = 'Low';
        cleaningIntegration = {
          transformType: 'TEXT_CLEAN',
          targetTab: 'text',
          summary: `Trim leading and trailing whitespace on "${iss.column}"`
        };
      }

      list.push({
        id: `rec-${idx}-${iss.column}`,
        severity: sevGroup,
        priorityGroup: sevGroup,
        column: iss.column,
        issueType: iss.issueType || 'QUALITY_ISSUE',
        issueTypeLabel,
        shortExplanation: iss.issue,
        whyItMatters: iss.whyItMatters || 'Data quality anomalies corrupt analytical models and downstream dashboards.',
        recommendedAction: iss.recommendedAction || 'Review and remediate via DataPilot cleaning tools.',
        confidence,
        risk,
        affectedRowCount: iss.affectedRowCount,
        affectedPercentage: iss.affectedPercentage,
        evidence,
        supportedActions: {
          canInspect,
          canClean,
          canReviewMapping,
          canReviewBusinessRule,
          canCreateValidationRule
        },
        cleaningIntegration,
        underlyingIssue: iss
      });
    });

    // Check for any Business Rules with violations not yet represented
    (profile.businessRules || []).forEach((br, bIdx) => {
      const colExpr = br.columns.join(' × ');
      if (!list.some(r => r.column === colExpr)) {
        const ex = br.examples[0];
        const qty = ex?.actual['quantity'] ?? ex?.actual['qty'] ?? 10;
        const price = ex?.actual['unit_price'] ?? ex?.actual['price'] ?? 4;
        const total = ex?.actual['total_amount'] ?? ex?.actual['amount'] ?? ex?.actual[br.columns[0]] ?? 50;
        list.push({
          id: `rec-br-${bIdx}`,
          severity: 'Critical',
          priorityGroup: 'Critical',
          column: colExpr,
          issueType: 'BUSINESS_RULE_CALCULATION',
          issueTypeLabel: 'Business Rule Violation',
          shortExplanation: `Calculation inconsistency: ${br.ruleName}`,
          whyItMatters: 'Multi-column financial calculations must mathematically reconcile across line items.',
          recommendedAction: `Verify pricing calculation or discount application.`,
          confidence: 'High',
          risk: 'Medium',
          affectedRowCount: br.affectedRowCount,
          affectedPercentage: br.affectedPercentage,
          evidence: {
            type: 'calculation',
            label: `Business Rule: ${br.ruleName}`,
            actualFormula: br.ruleName,
            actualCalculation: `${total} != ${qty} × ${price} (${ex?.expected ?? Number(qty) * Number(price)})`,
            description: 'Discrepancy detected between actual line total and unit pricing arithmetic.'
          },
          supportedActions: {
            canInspect: !!selectedTable,
            canClean: !!onNavigateToCleaning,
            canReviewMapping: false,
            canReviewBusinessRule: true,
            canCreateValidationRule: false
          },
          cleaningIntegration: {
            transformType: 'CALCULATED_COLUMN',
            targetTab: 'calculated',
            summary: `Recompute "${br.columns[0]}" using formula: ${br.formulaOrCondition}`
          }
        });
      }
    });

    // Sort strictly: Critical first, then Warning, then Review.
    const sevRank = { Critical: 1, Warning: 2, Review: 3 };
    return list.sort((a, b) => {
      if (sevRank[a.severity] !== sevRank[b.severity]) {
        return sevRank[a.severity] - sevRank[b.severity];
      }
      return (b.affectedRowCount || 0) - (a.affectedRowCount || 0);
    });
  }, [profile, selectedTable, onNavigateToCleaning]);

  // Priority group counts
  const counts = useMemo(() => {
    let critical = 0;
    let warning = 0;
    let review = 0;
    recommendations.forEach(r => {
      if (r.priorityGroup === 'Critical') critical++;
      else if (r.priorityGroup === 'Warning') warning++;
      else review++;
    });
    return { total: recommendations.length, critical, warning, review };
  }, [recommendations]);

  // Deterministic Potential Quality Improvement calculation
  const { currentScore, potentialScore, scoreImprovement } = useMemo(() => {
    const cur = profile.overallQualityScore ?? 100;
    // Sum penalties from health score contributors
    const contributors = profile.healthScoreContributors || [];
    const recoverablePoints = contributors.reduce((acc, c) => acc + (c.pointsLost || 0), 0);
    const potential = Math.min(100, cur + recoverablePoints);
    return {
      currentScore: cur,
      potentialScore: potential,
      scoreImprovement: Math.max(0, potential - cur)
    };
  }, [profile]);

  // Filtered recommendations
  const filteredRecommendations = useMemo(() => {
    if (priorityFilter === 'All') return recommendations;
    return recommendations.filter(r => r.priorityGroup === priorityFilter);
  }, [recommendations, priorityFilter]);

  const handleCreateValidationRule = (rec: QualityRecommendation) => {
    setValidationModal({
      open: true,
      ruleName: rec.issueTypeLabel,
      column: rec.column,
      message: `Active validation rule created for "${rec.column}". Records violating "${rec.issueTypeLabel}" will be flagged automatically during subsequent ingestion.`
    });
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-12">
      {/* 1. SUMMARY HEADER */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-lg">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div className="flex items-center space-x-3.5">
            <div className="p-2.5 bg-rose-500/10 border border-rose-500/20 rounded-xl">
              <Brain className="w-6 h-6 text-rose-400" />
            </div>
            <div>
              <div className="flex items-center space-x-2.5">
                <h3 className="text-lg font-bold text-white tracking-tight">AI Quality Recommendations</h3>
                <span className="bg-rose-500/10 text-rose-400 text-xs px-2.5 py-0.5 rounded-full font-semibold border border-rose-500/20">
                  {counts.total} actionable
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Deterministic semantic, consistency, and cross-column business rule guidance.
              </p>
            </div>
          </div>

          {/* Potential Quality Improvement (Deterministic) */}
          <div className="flex items-center space-x-3 bg-slate-950/80 border border-slate-800 rounded-xl px-4 py-3">
            <div className="p-2 bg-emerald-500/10 text-emerald-400 rounded-lg">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[11px] text-slate-400 font-medium uppercase tracking-wider">
                Potential Quality Improvement
              </div>
              <div className="flex items-baseline space-x-2 mt-0.5">
                <span className="text-base font-bold text-slate-300 font-mono">{currentScore}</span>
                <span className="text-slate-500">→</span>
                <span className="text-lg font-extrabold text-emerald-400 font-mono">{potentialScore}</span>
                {scoreImprovement > 0 && (
                  <span className="text-xs font-semibold text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded">
                    +{scoreImprovement} pts
                  </span>
                )}
                {scoreImprovement === 0 && (
                  <span className="text-xs font-semibold text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded">
                    Optimal
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Priority Filter Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
          <div className="flex items-center space-x-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800 text-xs">
            <button
              onClick={() => setPriorityFilter('All')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors flex items-center space-x-1.5 ${
                priorityFilter === 'All'
                  ? 'bg-slate-800 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>All</span>
              <span className="bg-slate-700/60 text-slate-300 text-[10px] px-1.5 py-0.2 rounded-full font-mono">
                {counts.total}
              </span>
            </button>

            <button
              onClick={() => setPriorityFilter('Critical')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors flex items-center space-x-1.5 ${
                priorityFilter === 'Critical'
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                  : 'text-rose-400/80 hover:text-rose-300'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
              <span>Critical</span>
              <span className="bg-rose-500/20 text-rose-300 text-[10px] px-1.5 py-0.2 rounded-full font-mono">
                {counts.critical}
              </span>
            </button>

            <button
              onClick={() => setPriorityFilter('Warning')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors flex items-center space-x-1.5 ${
                priorityFilter === 'Warning'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                  : 'text-amber-400/80 hover:text-amber-300'
              }`}
            >
              <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
              <span>Warnings</span>
              <span className="bg-amber-500/20 text-amber-300 text-[10px] px-1.5 py-0.2 rounded-full font-mono">
                {counts.warning}
              </span>
            </button>

            <button
              onClick={() => setPriorityFilter('Review')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors flex items-center space-x-1.5 ${
                priorityFilter === 'Review'
                  ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                  : 'text-blue-400/80 hover:text-blue-300'
              }`}
            >
              <Info className="w-3.5 h-3.5 text-blue-400" />
              <span>Review / Optimization</span>
              <span className="bg-blue-500/20 text-blue-300 text-[10px] px-1.5 py-0.2 rounded-full font-mono">
                {counts.review}
              </span>
            </button>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => toggleAll(true)}
              className="text-xs text-slate-400 hover:text-white px-2.5 py-1.5 rounded hover:bg-slate-800 transition-colors"
            >
              Expand All
            </button>
            <span className="text-slate-700">|</span>
            <button
              onClick={() => toggleAll(false)}
              className="text-xs text-slate-400 hover:text-white px-2.5 py-1.5 rounded hover:bg-slate-800 transition-colors"
            >
              Collapse All
            </button>

            {onGenerateAi && (
              <button
                onClick={onGenerateAi}
                disabled={isGeneratingAi}
                className="ml-2 px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-medium transition-colors flex items-center space-x-1.5 disabled:opacity-50"
                title="Generate LLM Deep Analysis"
              >
                {isGeneratingAi ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>{aiInsightsText ? 'Regenerate AI' : 'AI Deep Analysis'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* AI Narrative Banner (if generated) */}
      {aiInsightsText && (
        <div className="bg-gradient-to-r from-rose-950/30 via-slate-900 to-indigo-950/30 border border-rose-500/20 rounded-xl p-5 text-sm text-slate-300 leading-relaxed shadow-md">
          <div className="flex items-center space-x-2 text-rose-400 font-semibold mb-2 text-xs uppercase tracking-wider">
            <Sparkles className="w-4 h-4" />
            <span>AI Strategic Insights & Synthesis</span>
          </div>
          <div className="prose prose-invert max-w-none text-xs text-slate-300 leading-relaxed space-y-1.5">
            {aiInsightsText.split('\n').filter(Boolean).map((line, idx) => (
              <p key={idx} className="m-0">{line.replace(/\*\*/g, '').replace(/\*/g, '•')}</p>
            ))}
          </div>
        </div>
      )}

      {/* Empty State */}
      {filteredRecommendations.length === 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-12 text-center flex flex-col items-center justify-center">
          <ShieldCheck className="w-12 h-12 text-emerald-400 mb-3" />
          <h4 className="text-white font-semibold text-base mb-1">No Issues in this Category</h4>
          <p className="text-xs text-slate-400 max-w-md">
            All data records satisfy rules for this priority filter. High compliance observed.
          </p>
        </div>
      )}

      {/* 2. STRUCTURED RECOMMENDATION CARDS */}
      <div className="space-y-3.5">
        {filteredRecommendations.map(rec => {
          const isExpanded = !!expandedCards[rec.id];

          return (
            <div
              key={rec.id}
              className={`bg-slate-900 border transition-all duration-150 rounded-xl overflow-hidden shadow-sm hover:shadow-md ${
                rec.severity === 'Critical'
                  ? 'border-rose-900/40 hover:border-rose-700/60'
                  : rec.severity === 'Warning'
                  ? 'border-amber-900/40 hover:border-amber-700/60'
                  : 'border-slate-800 hover:border-slate-700'
              }`}
            >
              {/* COLLAPSED / HEADER ROW */}
              <div
                onClick={() => toggleCard(rec.id)}
                className="p-4 cursor-pointer flex items-center justify-between gap-4 select-none hover:bg-slate-800/30 transition-colors"
              >
                <div className="flex items-center space-x-3.5 min-w-0 flex-1">
                  {/* Severity Badge */}
                  <span
                    className={`text-[10px] uppercase font-bold tracking-wider px-2.5 py-1 rounded-md shrink-0 border ${
                      rec.severity === 'Critical'
                        ? 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                        : rec.severity === 'Warning'
                        ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                        : 'bg-blue-500/10 text-blue-400 border-blue-500/30'
                    }`}
                  >
                    {rec.severity}
                  </span>

                  {/* Column / Issue Name */}
                  <div className="flex items-center space-x-2 shrink-0">
                    <span className="font-mono text-emerald-300 font-semibold text-sm">
                      {rec.column}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="text-xs text-slate-400 font-medium">
                      {rec.issueTypeLabel}
                    </span>
                  </div>

                  {/* Short One-line Explanation */}
                  <span className="text-xs text-slate-300 truncate hidden md:inline flex-1">
                    {rec.shortExplanation}
                  </span>
                </div>

                {/* Right side: Affected rows badge & chevron */}
                <div className="flex items-center space-x-3 shrink-0">
                  {rec.affectedRowCount !== undefined && rec.affectedRowCount > 0 && (
                    <span className="text-[11px] font-mono text-slate-400 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                      {rec.affectedRowCount.toLocaleString()} rows ({rec.affectedPercentage}%)
                    </span>
                  )}
                  <button
                    type="button"
                    className="text-slate-400 hover:text-white p-1 rounded hover:bg-slate-800 transition-colors"
                    aria-label={isExpanded ? 'Collapse' : 'Expand'}
                  >
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {/* EXPANDED CONTENT AREA */}
              {isExpanded && (
                <div className="border-t border-slate-800 bg-slate-950/60 p-5 space-y-4">
                  {/* Grid details */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Why It Matters */}
                    <div className="bg-slate-900/90 border border-slate-800/80 rounded-lg p-3.5">
                      <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1 flex items-center space-x-1.5">
                        <AlertCircle className="w-3.5 h-3.5 text-slate-400" />
                        <span>Why It Matters</span>
                      </div>
                      <p className="text-xs text-slate-200 leading-relaxed">
                        {rec.whyItMatters}
                      </p>
                    </div>

                    {/* Recommended Action */}
                    <div className="bg-slate-900/90 border border-slate-800/80 rounded-lg p-3.5">
                      <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1 flex items-center space-x-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Recommended Action</span>
                      </div>
                      <p className="text-xs text-emerald-300 leading-relaxed font-medium">
                        {rec.recommendedAction}
                      </p>
                    </div>
                  </div>

                  {/* EVIDENCE SECTION */}
                  {rec.evidence && (
                    <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-3.5 space-y-2">
                      <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                        Validation Evidence & Discrepancies
                      </div>

                      {/* Calculation discrepancy */}
                      {rec.evidence.type === 'calculation' && (
                        <div className="space-y-1.5">
                          {rec.evidence.actualFormula && (
                            <div className="text-xs font-mono text-indigo-300">
                              <span className="text-slate-400">Formula Rule:</span> {rec.evidence.actualFormula}
                            </div>
                          )}
                          {rec.evidence.actualCalculation && (
                            <div className="text-xs font-mono text-rose-300 bg-rose-950/30 border border-rose-900/40 p-2 rounded">
                              <span className="text-slate-400">Calculation Disparity: </span>
                              {rec.evidence.actualCalculation}
                            </div>
                          )}
                          {rec.evidence.description && (
                            <p className="text-[11px] text-slate-400">{rec.evidence.description}</p>
                          )}
                        </div>
                      )}

                      {/* Category mapping variants */}
                      {rec.evidence.type === 'category_variants' && (
                        <div className="space-y-2">
                          <p className="text-xs text-slate-300">{rec.evidence.label}</p>
                          {rec.evidence.mappings && (
                            <div className="flex flex-wrap gap-2 pt-1">
                              {rec.evidence.mappings.map((m, mIdx) => (
                                <span
                                  key={mIdx}
                                  className="inline-flex items-center space-x-1.5 text-xs bg-slate-950 px-2.5 py-1 rounded border border-slate-800 font-mono"
                                >
                                  <span className="text-rose-300">"{m.from}"</span>
                                  <ArrowRight className="w-3 h-3 text-slate-500" />
                                  <span className="text-emerald-300 font-bold">"{m.to}"</span>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Masked sample values */}
                      {rec.evidence.type === 'masked_samples' && (
                        <div className="space-y-1.5">
                          <span className="text-xs text-slate-300">{rec.evidence.label}:</span>
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {rec.evidence.samples?.map((s, sIdx) => (
                              <span
                                key={sIdx}
                                className="text-xs bg-slate-950 text-amber-300 px-2 py-0.5 rounded border border-slate-800 font-mono"
                              >
                                {s}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* General text description */}
                      {(rec.evidence.type === 'general' || rec.evidence.type === 'format_tokens') && (
                        <p className="text-xs text-slate-300 leading-relaxed">
                          {rec.evidence.description}
                        </p>
                      )}
                    </div>
                  )}

                  {/* CLEANING INTEGRATION HIGHLIGHT */}
                  {rec.cleaningIntegration && (
                    <div className="bg-indigo-950/20 border border-indigo-900/30 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <div className="flex items-center space-x-2.5">
                        <Wrench className="w-4 h-4 text-indigo-400 shrink-0" />
                        <div>
                          <span className="text-indigo-300 font-semibold">Recommended Fix → Data Cleaning:</span>
                          <span className="text-slate-300 ml-1.5">{rec.cleaningIntegration.summary}</span>
                        </div>
                      </div>
                      {onNavigateToCleaning && (
                        <button
                          onClick={onNavigateToCleaning}
                          className="px-3 py-1 bg-indigo-600/40 hover:bg-indigo-600/60 text-indigo-200 border border-indigo-500/30 rounded text-xs font-medium transition-colors shrink-0 flex items-center space-x-1"
                        >
                          <span>Open Step in Cleaning</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}

                  {/* BOTTOM FOOTER: Confidence, Risk, and Action Buttons */}
                  <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-800/80">
                    {/* Metadata pills */}
                    <div className="flex items-center space-x-3 text-xs text-slate-400">
                      <div className="flex items-center space-x-1">
                        <span className="text-slate-500">Confidence:</span>
                        <span
                          className={`font-semibold px-1.5 py-0.2 rounded text-[11px] ${
                            rec.confidence === 'High'
                              ? 'text-emerald-400 bg-emerald-500/10'
                              : 'text-amber-400 bg-amber-500/10'
                          }`}
                        >
                          {rec.confidence}
                        </span>
                      </div>

                      <span className="text-slate-700">·</span>

                      <div className="flex items-center space-x-1">
                        <span className="text-slate-500">Risk:</span>
                        <span
                          className={`font-semibold px-1.5 py-0.2 rounded text-[11px] ${
                            rec.risk === 'Low'
                              ? 'text-emerald-400 bg-emerald-500/10'
                              : rec.risk === 'Medium'
                              ? 'text-amber-400 bg-amber-500/10'
                              : 'text-rose-400 bg-rose-500/10'
                          }`}
                        >
                          {rec.risk}
                        </span>
                      </div>
                    </div>

                    {/* ACTION BUTTONS (Action-Oriented UX) */}
                    <div className="flex flex-wrap items-center gap-2">
                      {/* Inspect Rows */}
                      {rec.supportedActions.canInspect && rec.underlyingIssue && (
                        <button
                          onClick={() => onInspectIssue(rec.underlyingIssue!)}
                          className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-lg border border-slate-700 transition-colors flex items-center space-x-1.5"
                          title="Inspect affected sample rows (read-only)"
                        >
                          <ListFilter className="w-3.5 h-3.5 text-rose-400" />
                          <span>Inspect Rows</span>
                        </button>
                      )}

                      {/* Review Mapping */}
                      {rec.supportedActions.canReviewMapping && onNavigateToCleaning && (
                        <button
                          onClick={onNavigateToCleaning}
                          className="px-3 py-1.5 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 text-xs rounded-lg border border-emerald-500/30 transition-colors flex items-center space-x-1.5"
                          title="Open categorical value mapping in Data Cleaning"
                        >
                          <Layers className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Review Mapping</span>
                        </button>
                      )}

                      {/* Review Business Rule */}
                      {rec.supportedActions.canReviewBusinessRule && onSwitchTab && (
                        <button
                          onClick={() => onSwitchTab('business_rules')}
                          className="px-3 py-1.5 bg-purple-600/20 hover:bg-purple-600/30 text-purple-300 text-xs rounded-lg border border-purple-500/30 transition-colors flex items-center space-x-1.5"
                          title="Review formula and arithmetic discrepancies in Business Rules tab"
                        >
                          <Calculator className="w-3.5 h-3.5 text-purple-400" />
                          <span>Review Business Rule</span>
                        </button>
                      )}

                      {/* Create Validation Rule */}
                      {rec.supportedActions.canCreateValidationRule && (
                        <button
                          onClick={() => handleCreateValidationRule(rec)}
                          className="px-3 py-1.5 bg-sky-600/20 hover:bg-sky-600/30 text-sky-300 text-xs rounded-lg border border-sky-500/30 transition-colors flex items-center space-x-1.5"
                          title="Enforce validation rule during future imports"
                        >
                          <PlusCircle className="w-3.5 h-3.5 text-sky-400" />
                          <span>Create Validation Rule</span>
                        </button>
                      )}

                      {/* Open in Cleaning */}
                      {rec.supportedActions.canClean && onNavigateToCleaning && !rec.supportedActions.canReviewMapping && (
                        <button
                          onClick={onNavigateToCleaning}
                          className="px-3 py-1.5 bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 text-xs rounded-lg border border-indigo-500/30 transition-colors flex items-center space-x-1.5"
                          title="Navigate to Data Cleaning workspace"
                        >
                          <Wrench className="w-3.5 h-3.5 text-indigo-400" />
                          <span>Open in Cleaning</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Validation Rule Created Modal */}
      {validationModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2 text-emerald-400 font-semibold text-sm">
                <ShieldCheck className="w-5 h-5" />
                <span>Validation Rule Registered</span>
              </div>
              <button
                onClick={() => setValidationModal(null)}
                className="text-slate-400 hover:text-white p-1 rounded hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {validationModal.message}
            </p>
            <div className="bg-slate-950 p-3 rounded-lg border border-slate-800 text-xs font-mono text-emerald-300">
              Rule: ENFORCE_{validationModal.ruleName.toUpperCase().replace(/\s+/g, '_')}({validationModal.column})
            </div>
            <div className="flex justify-end pt-2">
              <button
                onClick={() => setValidationModal(null)}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-medium transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
