import React, { useState } from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  AlertOctagon,
  CheckCircle2,
  XCircle,
  Eye,
  Check,
  X,
  Table as TableIcon,
  Layers,
  ArrowUpRight,
  BarChart3,
  Calendar,
  FileText,
  Sliders,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Info
} from 'lucide-react';
import { AiSqlGenerationResult, CleaningRecommendationSummary } from '../../types/database';

interface DatasetAnalysisResponseViewProps {
  sqlResult: AiSqlGenerationResult;
  onNavigateToCleaning?: () => void;
}

export const DatasetAnalysisResponseView: React.FC<DatasetAnalysisResponseViewProps> = ({
  sqlResult,
  onNavigateToCleaning
}) => {
  const recommendations = sqlResult.cleaningRecommendations || [];
  const qualityIssues = sqlResult.qualityIssues || [];
  const explanation = sqlResult.explanation || '';

  // Local interaction states for recommendations
  const [approvedRecIds, setApprovedRecIds] = useState<Set<string>>(new Set());
  const [rejectedRecIds, setRejectedRecIds] = useState<Set<string>>(new Set());
  const [expandedRecId, setExpandedRecId] = useState<string | null>(null);

  // Extract structured metrics from explanation or fallback to data lengths
  const datasetNameMatch = explanation.match(/\*\*Dataset\*\*:\s*`([^`]+)`/);
  const datasetName = datasetNameMatch ? datasetNameMatch[1] : (sqlResult.tablesUsed?.[0] || 'Dataset');

  const rowsMatch = explanation.match(/\(([0-9,]+)\s*rows/i);
  const rowsCount = rowsMatch ? rowsMatch[1] : (sqlResult.qualityIssues?.[0]?.affectedRowCount ? String(sqlResult.qualityIssues[0].affectedRowCount) : '—');

  const colsMatch = explanation.match(/([0-9]+)\s*columns/i);
  const colsCount = colsMatch ? colsMatch[1] : '—';

  const currentScoreMatch = explanation.match(/Current Data Quality Score\*\*:\s*(?:\*\*)?([0-9]+)\/100/i);
  const currentScore = currentScoreMatch ? parseInt(currentScoreMatch[1], 10) : 100;

  const estimatedScoreMatch = explanation.match(/Estimated Score After Remediation\*\*:\s*(?:\*\*)?([0-9]+)\/100/i);
  const estimatedScore = estimatedScoreMatch ? parseInt(estimatedScoreMatch[1], 10) : currentScore;

  const scoreDiff = Math.max(0, estimatedScore - currentScore);

  // Extract explicit metric counts from profile summary in explanation if present
  const dupMatch = explanation.match(/Duplicate Rows\*\*:\s*(?:\*\*)?(\d+)/i);
  const dupCount = dupMatch ? parseInt(dupMatch[1], 10) : 0;

  const missingMatch = explanation.match(/Missing Values\*\*:\s*(?:\*\*)?(\d+)/i);
  const missingCount = missingMatch ? parseInt(missingMatch[1], 10) : 0;

  const typeMatch = explanation.match(/Inconsistent Text \/ Data Types\*\*:\s*(?:\*\*)?(\d+)/i);
  const typeCount = typeMatch ? parseInt(typeMatch[1], 10) : 0;

  const dateMatch = explanation.match(/Date Formatting\*\*:\s*(?:\*\*)?(\d+)/i);
  const dateCount = dateMatch ? parseInt(dateMatch[1], 10) : 0;

  const outlierMatch = explanation.match(/Numeric Outliers \(Statistical IQR\)\*\*:\s*(?:\*\*)?(\d+)/i);
  const outlierCount = outlierMatch ? parseInt(outlierMatch[1], 10) : 0;

  const domainMatch = explanation.match(/Domain & Numeric Rule Violations\*\*:\s*(.+)/i);
  const hasDomainIssues = domainMatch && !domainMatch[1].includes('No domain rule violations');

  const critMatch = explanation.match(/(\d+)\s*Critical Issues/i);
  const criticalCount = critMatch
    ? parseInt(critMatch[1], 10)
    : (qualityIssues.filter(i => i.severity === 'Critical' || i.severity === 'High').length ||
       recommendations.filter(r => r.priority === 'Critical' || r.priority === 'High').length);

  const dqCount = (missingCount + dupCount) > 0
    ? (missingCount + dupCount)
    : (recommendations.filter(r => r.category === 'missing' || r.category === 'duplicates').length ||
       qualityIssues.filter(i => i.issue?.toLowerCase().includes('missing') || i.issue?.toLowerCase().includes('duplicate')).length);

  const standardizationCount = (typeCount + dateCount) > 0
    ? (typeCount + dateCount)
    : (recommendations.filter(r => r.category === 'dates' || r.category === 'text' || r.category === 'mapping').length ||
       qualityIssues.filter(i => i.issue?.toLowerCase().includes('date') || i.issue?.toLowerCase().includes('whitespace') || i.issue?.toLowerCase().includes('format')).length);

  const statisticalCount = (outlierCount + (hasDomainIssues ? 1 : 0)) > 0
    ? (outlierCount + (hasDomainIssues ? 1 : 0))
    : (recommendations.filter(r => r.category === 'outliers' || r.category === 'numeric').length ||
       qualityIssues.filter(i => i.issue?.toLowerCase().includes('outlier') || i.issue?.toLowerCase().includes('negative') || i.issue?.toLowerCase().includes('numeric')).length);

  const handleApprove = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setRejectedRecIds(prev => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setApprovedRecIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleReject = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setApprovedRecIds(prev => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setRejectedRecIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleReview = (id: string) => {
    setExpandedRecId(prev => (prev === id ? null : id));
  };

  return (
    <div className="space-y-3.5 text-slate-200 font-sans" role="region" aria-label="Dataset Health and Cleaning Analysis">
      {/* 1. DATASET HEALTH CARD */}
      <div className="rounded-lg bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/40 border border-slate-800 p-3 shadow-sm">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center space-x-2 min-w-0">
            <div className="w-6 h-6 rounded-md bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center flex-shrink-0">
              <TableIcon className="w-3.5 h-3.5 text-indigo-400" />
            </div>
            <div className="min-w-0">
              <h4 className="text-xs font-semibold text-slate-100 truncate" title={datasetName}>
                {datasetName}
              </h4>
              <div className="flex items-center space-x-2 text-[10px] text-slate-400 font-mono">
                <span>{rowsCount} rows</span>
                <span>•</span>
                <span>{colsCount} cols</span>
              </div>
            </div>
          </div>

          {/* Health Score Pill */}
          <div className="flex items-center space-x-2 bg-slate-950/80 px-2.5 py-1 rounded-md border border-slate-800 flex-shrink-0">
            <div className="text-right">
              <div className="text-[9px] text-slate-400 uppercase tracking-wider font-semibold">Health Score</div>
              <div className="text-xs font-bold font-mono">
                <span className={currentScore >= 75 ? 'text-emerald-400' : currentScore >= 50 ? 'text-amber-400' : 'text-rose-400'}>
                  {currentScore}
                </span>
                <span className="text-slate-500 text-[10px]">/100</span>
              </div>
            </div>

            {scoreDiff > 0 && (
              <div className="pl-2 border-l border-slate-800 text-left">
                <div className="text-[9px] text-slate-400 uppercase tracking-wider font-semibold">Est. Target</div>
                <div className="text-[11px] font-bold text-emerald-400 font-mono flex items-center">
                  <span>{estimatedScore}</span>
                  <span className="text-[9px] text-emerald-500 ml-0.5">+{scoreDiff}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Health Score Progress Bar */}
        <div className="space-y-1">
          <div className="w-full bg-slate-800/80 h-1.5 rounded-full overflow-hidden flex">
            <div
              className={`h-full transition-all duration-500 ${
                currentScore >= 75 ? 'bg-emerald-500' : currentScore >= 50 ? 'bg-amber-500' : 'bg-rose-500'
              }`}
              style={{ width: `${Math.min(100, Math.max(5, currentScore))}%` }}
            />
            {scoreDiff > 0 && (
              <div
                className="h-full bg-emerald-500/40 transition-all duration-500"
                style={{ width: `${Math.min(100 - currentScore, scoreDiff)}%` }}
              />
            )}
          </div>
        </div>
      </div>

      {/* 2. ISSUES FOUND SUMMARY (4 Compact Metric Cards) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-slate-300 uppercase tracking-wider text-[10px]">
            Issues Detected ({qualityIssues.length || recommendations.length})
          </span>
          <span className="text-[10px] text-slate-400 font-mono">Deterministic Profiler</span>
        </div>

        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
          {/* Critical Issues */}
          <div className="p-2 rounded-md bg-rose-950/20 border border-rose-900/40 flex items-center justify-between">
            <div className="flex items-center space-x-1.5">
              <AlertOctagon className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />
              <span className="text-slate-300 text-[10px]">Critical</span>
            </div>
            <span className="font-mono font-bold text-xs text-rose-300">{criticalCount || 0}</span>
          </div>

          {/* Data Quality */}
          <div className="p-2 rounded-md bg-amber-950/20 border border-amber-900/40 flex items-center justify-between">
            <div className="flex items-center space-x-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
              <span className="text-slate-300 text-[10px]">Data Quality</span>
            </div>
            <span className="font-mono font-bold text-xs text-amber-300">{dqCount || 0}</span>
          </div>

          {/* Standardization */}
          <div className="p-2 rounded-md bg-sky-950/20 border border-sky-900/40 flex items-center justify-between">
            <div className="flex items-center space-x-1.5">
              <Calendar className="w-3.5 h-3.5 text-sky-400 flex-shrink-0" />
              <span className="text-slate-300 text-[10px]">Standardization</span>
            </div>
            <span className="font-mono font-bold text-xs text-sky-300">{standardizationCount || 0}</span>
          </div>

          {/* Statistical / Numeric */}
          <div className="p-2 rounded-md bg-purple-950/20 border border-purple-900/40 flex items-center justify-between">
            <div className="flex items-center space-x-1.5">
              <BarChart3 className="w-3.5 h-3.5 text-purple-400 flex-shrink-0" />
              <span className="text-slate-300 text-[10px]">Numeric / Outliers</span>
            </div>
            <span className="font-mono font-bold text-xs text-purple-300">{statisticalCount || 0}</span>
          </div>
        </div>
      </div>

      {/* 3. RECOMMENDED ACTIONS LIST */}
      <div className="space-y-2 pt-1">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-slate-300 uppercase tracking-wider text-[10px]">
            Recommended Actions ({recommendations.length})
          </span>
          <span className="text-[10px] text-slate-400">Explicit Approval Required</span>
        </div>

        {recommendations.length === 0 ? (
          <div className="p-3 rounded-md bg-slate-900/60 border border-slate-800 text-center text-slate-400 text-[11px]">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 mx-auto mb-1" />
            <span>No urgent remediation required. Dataset is in good analytical health.</span>
          </div>
        ) : (
          <div className="space-y-2">
            {recommendations.map((rec, idx) => {
              const isApproved = approvedRecIds.has(rec.id);
              const isRejected = rejectedRecIds.has(rec.id);
              const isExpanded = expandedRecId === rec.id;

              const priorityColor =
                rec.priority === 'Critical'
                  ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                  : rec.priority === 'High'
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  : rec.priority === 'Medium'
                  ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                  : 'bg-slate-700/30 text-slate-300 border-slate-700/50';

              return (
                <div
                  key={rec.id || idx}
                  className={`rounded-lg border transition-all ${
                    isApproved
                      ? 'bg-emerald-950/20 border-emerald-800/60'
                      : isRejected
                      ? 'bg-slate-950/40 border-slate-800/50 opacity-60'
                      : 'bg-slate-900/90 border-slate-800 hover:border-slate-700'
                  } p-2.5 space-y-2`}
                >
                  {/* Card Header: Priority, Title, Target Column */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex items-center flex-wrap gap-1.5">
                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-semibold border ${priorityColor}`}>
                          {rec.priority || 'Medium'}
                        </span>
                        {rec.column && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] bg-slate-800 text-indigo-300 border border-slate-700/80 font-mono flex items-center gap-1">
                            <span>col:</span>
                            <span className="font-semibold">{rec.column}</span>
                          </span>
                        )}
                        {rec.estimatedRowsAffected !== undefined && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] bg-slate-800 text-slate-300 border border-slate-700/60 font-mono">
                            ~{rec.estimatedRowsAffected} rows
                          </span>
                        )}
                      </div>

                      <h5 className="text-[11px] font-semibold text-slate-100 leading-snug">
                        {rec.proposedTransformation || `Clean ${rec.column || 'dataset'}`}
                      </h5>
                    </div>

                    {/* Status Badge if Approved/Rejected */}
                    {isApproved && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold flex items-center gap-1 flex-shrink-0">
                        <Check className="w-2.5 h-2.5" /> Approved
                      </span>
                    )}
                    {isRejected && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] bg-slate-800 text-slate-400 border border-slate-700 font-semibold flex items-center gap-1 flex-shrink-0">
                        <X className="w-2.5 h-2.5" /> Rejected
                      </span>
                    )}
                  </div>

                  {/* Problem & Impact Description */}
                  <p className="text-[10.5px] text-slate-300 leading-relaxed">
                    {rec.problem}
                  </p>

                  {/* Confidence & Risk Pills */}
                  <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono pt-0.5">
                    <span>Confidence: <strong className="text-slate-200">{rec.confidence || 'High'}</strong></span>
                    <span>Risk: <strong className="text-slate-200">{rec.risk || 'Low'}</strong></span>
                  </div>

                  {/* Expandable Review Details */}
                  {isExpanded && (
                    <div className="pt-2 border-t border-slate-800/80 space-y-1.5 text-[10px] text-slate-300">
                      {rec.why && (
                        <div>
                          <strong className="text-slate-400 block">Why this matters:</strong>
                          <p className="text-slate-300 leading-relaxed">{rec.why}</p>
                        </div>
                      )}

                      {rec.whatCouldChange && (
                        <div>
                          <strong className="text-slate-400 block">Remediation effect:</strong>
                          <p className="text-slate-300 leading-relaxed">{rec.whatCouldChange}</p>
                        </div>
                      )}

                      {/* Sample Before / After Values */}
                      {Array.isArray(rec.sampleBefore) && rec.sampleBefore.length > 0 && (
                        <div className="p-1.5 rounded bg-slate-950 border border-slate-800/80 space-y-1 font-mono text-[9.5px]">
                          <div className="text-slate-400">
                            <span className="text-rose-400/80 font-semibold">Sample Before:</span>{' '}
                            <span className="text-slate-200">{rec.sampleBefore.join(', ')}</span>
                          </div>
                          {Array.isArray(rec.sampleAfter) && rec.sampleAfter.length > 0 && (
                            <div className="text-slate-400">
                              <span className="text-emerald-400/80 font-semibold">Sample After:</span>{' '}
                              <span className="text-slate-200">{rec.sampleAfter.join(', ')}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Action Buttons: [Review], [Approve], [Reject] */}
                  <div className="flex items-center space-x-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => toggleReview(rec.id)}
                      className="flex-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-slate-100 border border-slate-700 text-[10px] font-medium transition-colors flex items-center justify-center gap-1"
                      title="Inspect transformation parameters and sample before/after"
                    >
                      <Eye className="w-3 h-3 text-sky-400" />
                      <span>{isExpanded ? 'Hide Details' : 'Review'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => handleApprove(rec.id, e)}
                      className={`px-2.5 py-1 rounded text-[10px] font-semibold border transition-colors flex items-center gap-1 ${
                        isApproved
                          ? 'bg-emerald-600 text-white border-emerald-500'
                          : 'bg-emerald-950/40 hover:bg-emerald-900/60 text-emerald-300 border-emerald-700/60'
                      }`}
                      title="Approve this transformation step for staging"
                    >
                      <Check className="w-3 h-3" />
                      <span>{isApproved ? 'Approved' : 'Approve'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => handleReject(rec.id, e)}
                      className={`px-2 py-1 rounded text-[10px] font-semibold border transition-colors flex items-center gap-1 ${
                        isRejected
                          ? 'bg-rose-900/60 text-rose-200 border-rose-700'
                          : 'bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200 border-slate-700'
                      }`}
                      title="Reject or dismiss this recommendation"
                    >
                      <X className="w-3 h-3" />
                      <span>Reject</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 4. SUMMARY & CONCLUSION CARD */}
      <div className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 text-[11px] space-y-1">
        <div className="flex items-center space-x-1.5 text-indigo-400 font-semibold text-[10px] uppercase tracking-wider">
          <Sparkles className="w-3 h-3" />
          <span>Analyst Summary & Staging</span>
        </div>
        <p className="text-[10.5px] text-slate-300 leading-relaxed">
          {approvedRecIds.size > 0
            ? `${approvedRecIds.size} recommendation${approvedRecIds.size > 1 ? 's' : ''} approved for staging. Click below to view and apply in the Data Cleaning workspace.`
            : `Remediating these ${recommendations.length} items will eliminate data entry skew and improve dataset health score from ${currentScore} to ${estimatedScore} (+${scoreDiff} pts).`}
        </p>

        {onNavigateToCleaning && (
          <button
            type="button"
            onClick={onNavigateToCleaning}
            className="w-full mt-2 py-1.5 px-3 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-[11px] transition-colors flex items-center justify-center gap-1.5 shadow-sm"
          >
            <span>Open in Data Cleaning Workspace</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
