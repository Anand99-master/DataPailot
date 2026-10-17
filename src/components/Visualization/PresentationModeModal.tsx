import React, { useEffect } from 'react';
import { Minimize2, GraduationCap, Sparkles, Filter, RefreshCw, X } from 'lucide-react';
import { ChartConfig, DetectedColumn } from '../../types/visualization';
import { ProcessedDataPoint, VisualizationDataProcessor } from '../../services/visualizationDataProcessor';
import { EducationalExplanationService, EducationalExplanation } from '../../services/educationalExplanationService';

// Import Chart Views
import { BarChartView } from './charts/BarChartView';
import { LineChartView } from './charts/LineChartView';
import { AreaChartView } from './charts/AreaChartView';
import { PieDonutView } from './charts/PieDonutView';
import { ScatterPlotView } from './charts/ScatterPlotView';
import { HistogramView } from './charts/HistogramView';
import { KpiCardView } from './charts/KpiCardView';
import { TableView } from './charts/TableView';
import { ComposedChartView } from './charts/ComposedChartView';
import { RadarChartView } from './charts/RadarChartView';
import { RadialBarChartView } from './charts/RadialBarChartView';
import { FunnelChartView } from './charts/FunnelChartView';
import { TreemapView } from './charts/TreemapView';

interface PresentationModeModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: ChartConfig;
  data: ProcessedDataPoint[];
  columns: DetectedColumn[];
  rawRows: Record<string, unknown>[];
  sourceName?: string;
}

export const PresentationModeModal: React.FC<PresentationModeModalProps> = ({
  isOpen,
  onClose,
  config,
  data,
  columns,
  rawRows,
  sourceName
}) => {
  const [showEducational, setShowEducational] = React.useState<boolean>(Boolean(config.educationalMode));

  // Educational explanation
  const explanation = React.useMemo<EducationalExplanation>(() => {
    return EducationalExplanationService.getExplanation(config, columns);
  }, [config, columns]);

  // Handle ESC key press
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const renderChart = () => {
    switch (config.chartType) {
      case 'bar':
      case 'horizontal_bar':
      case 'grouped_bar':
      case 'stacked_bar':
      case 'percent_bar':
        return <BarChartView data={data} config={config} isHorizontal={config.chartType === 'horizontal_bar'} />;
      case 'line':
        return <LineChartView data={data} config={config} />;
      case 'area':
      case 'stacked_area':
        return <AreaChartView data={data} config={config} />;
      case 'pie':
      case 'donut':
        return <PieDonutView data={data} config={config} isDonut={config.chartType === 'donut'} />;
      case 'scatter':
        return <ScatterPlotView data={data} config={config} />;
      case 'histogram':
        return <HistogramView rows={rawRows} config={config} />;
      case 'kpi':
        return <KpiCardView rows={rawRows} config={config} />;
      case 'composed':
        return <ComposedChartView data={data} config={config} />;
      case 'radar':
        return <RadarChartView data={data} config={config} />;
      case 'radial_bar':
        return <RadialBarChartView data={data} config={config} />;
      case 'funnel':
        return <FunnelChartView data={data} config={config} />;
      case 'treemap':
        return <TreemapView data={data} config={config} />;
      case 'table':
      default:
        const tableCols = columns.map(c => ({ name: c.name, dataType: c.dataType }));
        return <TableView columns={tableCols} rows={rawRows} />;
    }
  };


  return (
    <div className="fixed inset-0 z-[100] bg-slate-950 text-slate-100 flex flex-col font-sans overflow-hidden select-none">
      {/* Top Header */}
      <div className="flex items-center justify-between px-8 py-4 bg-slate-900/90 backdrop-blur-md border-b border-slate-800">
        <div className="flex items-center space-x-4">
          <div className="p-2 bg-indigo-600/20 border border-indigo-500/30 rounded-xl text-indigo-400">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h1 className="text-xl font-bold tracking-tight text-white">{config.title || 'Data Analytics Presentation'}</h1>
              {sourceName && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 font-medium">
                  {sourceName}
                </span>
              )}
            </div>
            {config.subtitle && <p className="text-sm text-slate-400 mt-0.5">{config.subtitle}</p>}
          </div>
        </div>

        <div className="flex items-center space-x-3">
          {/* Educational Explanation Toggle */}
          <button
            onClick={() => setShowEducational(!showEducational)}
            className={`flex items-center space-x-2 px-3.5 py-1.5 rounded-lg border text-xs font-medium transition-all ${
              showEducational
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-300 shadow-sm'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <GraduationCap className="w-4 h-4" />
            <span>Educational Explanations</span>
          </button>

          {/* Exit Fullscreen */}
          <button
            onClick={onClose}
            className="flex items-center space-x-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs transition-colors shadow-lg"
          >
            <Minimize2 className="w-4 h-4" />
            <span>Exit Presentation (Esc)</span>
          </button>
        </div>
      </div>

      {/* Main Fullscreen Stage */}
      <div className="flex-1 flex overflow-hidden p-6 gap-6">
        {/* Main Chart Area */}
        <div className="flex-1 flex flex-col bg-slate-900/60 border border-slate-800 rounded-2xl p-6 shadow-2xl relative overflow-hidden">
          {/* Active Annotations Notes Banner */}
          {config.annotations?.notes && (
            <div className="mb-4 p-3 bg-indigo-950/40 border border-indigo-800/40 rounded-xl text-xs text-indigo-200 flex items-center space-x-2">
              <span className="font-semibold text-indigo-400">Note:</span>
              <span>{config.annotations.notes}</span>
            </div>
          )}

          {/* Chart Stage */}
          <div className="flex-1 w-full h-full min-h-[350px] relative">
            {renderChart()}
          </div>

          {/* Footer Stats / Legend Metadata */}
          <div className="mt-4 pt-3 border-t border-slate-800/60 flex items-center justify-between text-xs text-slate-400">
            <div className="flex items-center space-x-4">
              <span><strong>Total Points:</strong> {data.length.toLocaleString()}</span>
              <span><strong>Aggregation:</strong> {(config.aggregation || 'NONE').toUpperCase()}</span>
              {config.seriesGroup && <span><strong>Breakdown:</strong> {config.seriesGroup}</span>}
            </div>
            <div>
              <span>Press <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono text-[10px]">Esc</kbd> anytime to return to workspace</span>
            </div>
          </div>
        </div>

        {/* Student Educational Sidebar Panel */}
        {showEducational && (
          <div className="w-96 flex flex-col bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-2xl overflow-y-auto space-y-4">
            <div className="flex items-center space-x-2 pb-3 border-b border-slate-800">
              <GraduationCap className="w-5 h-5 text-amber-400" />
              <h2 className="text-sm font-semibold text-white">Student Educational Guide</h2>
            </div>

            <div className="space-y-3 text-xs">
              <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-3.5">
                <h3 className="font-semibold text-amber-300 mb-1">💡 Why this chart?</h3>
                <p className="text-slate-300 leading-relaxed">{explanation.whySelected}</p>
              </div>

              <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-3.5">
                <h3 className="font-semibold text-indigo-300 mb-1">📐 X-Axis Dimension</h3>
                <p className="text-slate-300 leading-relaxed">{explanation.xAxisExplanation}</p>
              </div>

              <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-3.5">
                <h3 className="font-semibold text-emerald-300 mb-1">📊 Y-Axis Measure</h3>
                <p className="text-slate-300 leading-relaxed">{explanation.yAxisExplanation}</p>
              </div>

              <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-3.5">
                <h3 className="font-semibold text-cyan-300 mb-1">🧮 Aggregation Method</h3>
                <p className="text-slate-300 leading-relaxed">{explanation.aggregationExplanation}</p>
              </div>

              <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-3.5">
                <h3 className="font-semibold text-purple-300 mb-1">🔍 How to Interpret</h3>
                <p className="text-slate-300 leading-relaxed">{explanation.interpretationGuide}</p>
              </div>

              {explanation.studentTips.length > 0 && (
                <div className="bg-amber-950/30 border border-amber-800/30 rounded-xl p-3.5">
                  <h3 className="font-semibold text-amber-400 mb-1">🎓 Academic Tip</h3>
                  <ul className="list-disc list-inside text-slate-300 space-y-1">
                    {explanation.studentTips.map((tip, i) => (
                      <li key={i}>{tip}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
