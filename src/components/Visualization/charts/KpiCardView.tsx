import React from 'react';
import { TrendingUp, TrendingDown, Minus, DollarSign, Activity } from 'lucide-react';
import { ChartConfig } from '../../../types/visualization';
import { VisualizationDataProcessor, KpiMetricSummary } from '../../../services/visualizationDataProcessor';

interface KpiCardViewProps {
  rows: Record<string, unknown>[];
  config: ChartConfig;
}

export const KpiCardView: React.FC<KpiCardViewProps> = ({ rows, config }) => {
  const metric = VisualizationDataProcessor.computeKpi(rows, config.yAxis, config);

  const isPositive = (metric.changePercent ?? 0) > 0;
  const isNegative = (metric.changePercent ?? 0) < 0;
  const isZero = (metric.changePercent ?? 0) === 0;

  const aggregationLabel = config.aggregation && config.aggregation !== 'none'
    ? config.aggregation.toUpperCase()
    : null;

  return (
    <div id="kpi-card-container" className="flex flex-col items-center justify-center h-full w-full p-4 sm:p-6 overflow-hidden">
      <div className="max-w-md w-full bg-slate-900/90 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl flex flex-col items-center text-center relative overflow-hidden">
        {/* Subtle background glow */}
        <div className="absolute -top-24 -right-24 w-48 h-48 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-48 h-48 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

        {/* Top Badges: Aggregation & Icon */}
        <div className="flex items-center space-x-2 mb-3">
          <div className="w-8 h-8 rounded-lg bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
            <Activity className="w-4 h-4" />
          </div>
          {aggregationLabel && (
            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-800 text-slate-300 border border-slate-700/60 uppercase">
              {aggregationLabel}
            </span>
          )}
        </div>

        <div className="text-xs font-semibold tracking-wider text-slate-400 uppercase mb-1">
          {config.title || metric.metricLabel}
        </div>

        {config.subtitle && (
          <div className="text-[11px] text-slate-400 mb-2 max-w-xs truncate">{config.subtitle}</div>
        )}

        {/* Primary Formatted Value */}
        <div id="kpi-primary-value" className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight my-1">
          {metric.formattedCurrent}
        </div>

        {/* Target Progress Bar (if target value is provided) */}
        {metric.targetValue !== undefined && metric.targetValue !== null && (
          <div className="w-full mt-3 pt-3 border-t border-slate-800/60 flex flex-col space-y-1">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Target: <strong className="text-slate-200">{metric.formattedTarget}</strong></span>
              {metric.targetProgressPercent !== null && (
                <span className="font-semibold text-emerald-400">
                  {metric.targetProgressPercent.toFixed(1)}%
                </span>
              )}
            </div>
            {metric.targetProgressPercent !== null && (
              <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(Math.max(metric.targetProgressPercent, 0), 100)}%` }}
                />
              </div>
            )}
          </div>
        )}

        {/* Verified Comparison (Only shown if comparison exists in data, no invented values) */}
        {metric.hasComparison && (
          <div className="mt-4 pt-4 border-t border-slate-800/80 w-full grid grid-cols-2 gap-3 text-left">
            <div className="flex flex-col items-center">
              <span className="text-[10px] text-slate-400 uppercase font-medium">Previous</span>
              <span className="text-xs sm:text-sm font-semibold text-slate-200 mt-0.5">
                {metric.formattedPrevious}
              </span>
            </div>

            <div className="flex flex-col items-center">
              <span className="text-[10px] text-slate-400 uppercase font-medium">Change</span>
              <div
                className={`flex items-center space-x-1 mt-0.5 text-xs font-bold px-2 py-0.5 rounded-full ${
                  isPositive
                    ? 'text-emerald-400 bg-emerald-500/10 border border-emerald-500/20'
                    : isNegative
                    ? 'text-rose-400 bg-rose-500/10 border border-rose-500/20'
                    : 'text-slate-400 bg-slate-800'
                }`}
              >
                {isPositive ? (
                  <TrendingUp className="w-3 h-3" />
                ) : isNegative ? (
                  <TrendingDown className="w-3 h-3" />
                ) : (
                  <Minus className="w-3 h-3" />
                )}
                <span>
                  {metric.changePercent !== null
                    ? `${metric.changePercent > 0 ? '+' : ''}${metric.changePercent.toFixed(1)}%`
                    : '—'}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
