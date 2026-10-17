import React, { useState, useMemo } from 'react';
import {
  X,
  Search,
  Check,
  AlertCircle,
  BarChart2,
  BarChartHorizontal,
  LineChart,
  Layers,
  PieChart,
  ScatterChart,
  Compass,
  Percent,
  Grid,
  Activity,
  TrendingUp,
  Table as TableIcon,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  ArrowRight,
  Info
} from 'lucide-react';
import { DashboardWidget } from '../../types/dashboard';
import { QueryResult } from '../../types/database';
import { ChartType, ChartConfig } from '../../types/visualization';
import { ColumnTypeDetector } from '../../services/columnTypeDetector';
import {
  WidgetTypeSwitchService,
  WidgetTypeDefinition,
  WidgetTypeCategory,
  SUPPORTED_WIDGET_TYPES
} from '../../services/widgetTypeSwitchService';

interface ChangeWidgetTypeModalProps {
  isOpen: boolean;
  widget: DashboardWidget | null;
  result?: QueryResult;
  onClose: () => void;
  onChangeType: (targetType: ChartType, adaptedConfig: ChartConfig) => void;
  onOpenConfigure?: () => void;
}

const CATEGORIES: ('All' | WidgetTypeCategory)[] = [
  'All',
  'Basic',
  'Comparison',
  'Trend',
  'Distribution',
  'Relationship',
  'Part-to-whole',
  'Other'
];

export const ChangeWidgetTypeModal: React.FC<ChangeWidgetTypeModalProps> = ({
  isOpen,
  widget,
  result,
  onClose,
  onChangeType,
  onOpenConfigure
}) => {
  if (!isOpen || !widget) return null;

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'All' | WidgetTypeCategory>('All');
  const [previewType, setPreviewType] = useState<ChartType | null>(widget.chartType);

  const activeResult = result || widget.cachedResult;

  const detectedColumns = useMemo(() => {
    if (!activeResult || !activeResult.columns) return [];
    return ColumnTypeDetector.detect(activeResult.columns, activeResult.rows);
  }, [activeResult]);

  // Compute compatibility for all supported types
  const compatibilityMap = useMemo(() => {
    const map = new Map<ChartType, ReturnType<typeof WidgetTypeSwitchService.checkCompatibility>>();
    SUPPORTED_WIDGET_TYPES.forEach(item => {
      map.set(item.type, WidgetTypeSwitchService.checkCompatibility(item.type, detectedColumns));
    });
    return map;
  }, [detectedColumns]);

  // Filter types by category & search query
  const filteredTypes = useMemo(() => {
    return SUPPORTED_WIDGET_TYPES.filter(item => {
      const matchesCategory = selectedCategory === 'All' || item.category === selectedCategory;
      if (!matchesCategory) return false;

      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q)
      );
    });
  }, [selectedCategory, searchQuery]);

  // Group types by category for structured display when "All" is active and not searching
  const groupedTypes = useMemo(() => {
    if (selectedCategory !== 'All' || searchQuery.trim()) {
      return null;
    }
    const groups: { category: WidgetTypeCategory; items: WidgetTypeDefinition[] }[] = [];
    CATEGORIES.filter((c): c is WidgetTypeCategory => c !== 'All').forEach(cat => {
      const items = SUPPORTED_WIDGET_TYPES.filter(t => t.category === cat);
      if (items.length > 0) {
        groups.push({ category: cat, items });
      }
    });
    return groups;
  }, [selectedCategory, searchQuery]);

  const getIcon = (type: ChartType) => {
    switch (type) {
      case 'table':
        return <TableIcon className="w-5 h-5 text-emerald-400" />;
      case 'kpi':
        return <TrendingUp className="w-5 h-5 text-emerald-400" />;
      case 'bar':
      case 'grouped_bar':
      case 'stacked_bar':
        return <BarChart2 className="w-5 h-5 text-indigo-400" />;
      case 'horizontal_bar':
        return <BarChartHorizontal className="w-5 h-5 text-indigo-400" />;
      case 'percent_bar':
        return <Percent className="w-5 h-5 text-indigo-400" />;
      case 'line':
        return <LineChart className="w-5 h-5 text-cyan-400" />;
      case 'area':
      case 'stacked_area':
      case 'composed':
        return <Layers className="w-5 h-5 text-cyan-400" />;
      case 'histogram':
        return <BarChart2 className="w-5 h-5 text-violet-400" />;
      case 'scatter':
        return <ScatterChart className="w-5 h-5 text-violet-400" />;
      case 'pie':
      case 'donut':
        return <PieChart className="w-5 h-5 text-amber-400" />;
      case 'treemap':
        return <Grid className="w-5 h-5 text-amber-400" />;
      case 'radial_bar':
        return <Activity className="w-5 h-5 text-amber-400" />;
      case 'radar':
        return <Compass className="w-5 h-5 text-pink-400" />;
      case 'funnel':
        return <Sliders className="w-5 h-5 text-rose-400" />;
      default:
        return <BarChart2 className="w-5 h-5 text-slate-400" />;
    }
  };

  const handleSelectType = (targetType: ChartType) => {
    const { adaptedConfig } = WidgetTypeSwitchService.adaptChartConfig(
      widget.chartType,
      targetType,
      widget.chartConfig,
      detectedColumns
    );
    onChangeType(targetType, adaptedConfig);
    onClose();
  };

  const currentDef = WidgetTypeSwitchService.getTypeDefinition(widget.chartType);
  const activePreviewDef = previewType ? WidgetTypeSwitchService.getTypeDefinition(previewType) : null;
  const activeCompatibility = previewType ? compatibilityMap.get(previewType) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        className="w-full max-w-3xl bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh] animate-in zoom-in-95 duration-150 text-slate-100"
        onClick={e => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-800 bg-slate-950/50 flex items-center justify-between">
          <div>
            <div className="flex items-center space-x-2">
              <Sparkles className="w-4 h-4 text-emerald-400" />
              <h3 className="text-base font-semibold text-white">Change Widget Visualization Type</h3>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Widget: <span className="text-slate-200 font-medium">"{widget.title}"</span> · Current Type:{' '}
              <span className="text-emerald-400 font-medium">{currentDef?.label || widget.chartType}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
            title="Close dialog"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Category Filter Toolbar */}
        <div className="px-6 py-3 border-b border-slate-800/80 bg-slate-900/60 space-y-3">
          {/* Search Box */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search visualization types (e.g. Bar, Line, KPI, Pie, Scatter)..."
              className="w-full pl-9 pr-8 py-2 bg-slate-950/70 border border-slate-700 rounded-lg text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition-colors"
              autoFocus
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Category Filter Pills */}
          <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 text-xs scrollbar-thin">
            {CATEGORIES.map(cat => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  selectedCategory === cat
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'bg-slate-800/70 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {groupedTypes ? (
            // Grouped view by category
            groupedTypes.map(group => (
              <div key={group.category} className="space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-400 uppercase tracking-wider px-1">
                  <span>{group.category}</span>
                  <span className="text-[10px] text-slate-400 font-normal">{group.items.length} types</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {group.items.map(item => {
                    const isCurrent = widget.chartType === item.type;
                    const compat = compatibilityMap.get(item.type);
                    const isCompatible = compat?.isCompatible ?? true;

                    return (
                      <div
                        key={item.type}
                        onClick={() => handleSelectType(item.type)}
                        onMouseEnter={() => setPreviewType(item.type)}
                        className={`p-3 rounded-xl border text-left cursor-pointer transition-all flex flex-col justify-between group relative ${
                          isCurrent
                            ? 'bg-emerald-950/20 border-emerald-500/70 ring-1 ring-emerald-500/30'
                            : previewType === item.type
                            ? 'bg-slate-800/80 border-slate-600 shadow-md scale-[1.01]'
                            : 'bg-slate-950/40 border-slate-800 hover:bg-slate-800/50 hover:border-slate-700'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <div className="p-1.5 rounded-lg bg-slate-800/80 group-hover:bg-slate-800 border border-slate-700/50">
                              {getIcon(item.type)}
                            </div>
                            <div className="flex items-center space-x-1.5">
                              {isCurrent && (
                                <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                                  <Check className="w-2.5 h-2.5" />
                                  <span>Current</span>
                                </span>
                              )}
                              {!isCompatible && (
                                <span
                                  className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/10 text-amber-300 border border-amber-500/20"
                                  title={compat?.reason}
                                >
                                  <AlertCircle className="w-2.5 h-2.5" />
                                  <span>Setup needed</span>
                                </span>
                              )}
                            </div>
                          </div>
                          <h4 className="text-xs font-semibold text-slate-100 group-hover:text-emerald-400 transition-colors">
                            {item.label}
                          </h4>
                          <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2 leading-relaxed">
                            {item.description}
                          </p>
                        </div>

                        {/* Compatibility hint */}
                        {compat?.reason && !isCompatible && (
                          <div className="mt-2 text-[10px] text-amber-400/90 flex items-start space-x-1">
                            <Info className="w-3 h-3 flex-shrink-0 mt-0.5 text-amber-400" />
                            <span className="line-clamp-1">{compat.reason}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          ) : (
            // Filtered / Search Results
            <div>
              {filteredTypes.length === 0 ? (
                <div className="text-center py-12">
                  <BarChart2 className="w-10 h-10 text-slate-600 mx-auto mb-2 opacity-50" />
                  <p className="text-sm text-slate-400 font-medium">No visualization types match your search</p>
                  <p className="text-xs text-slate-400 mt-1">Try another keyword or select "All" categories.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {filteredTypes.map(item => {
                    const isCurrent = widget.chartType === item.type;
                    const compat = compatibilityMap.get(item.type);
                    const isCompatible = compat?.isCompatible ?? true;

                    return (
                      <div
                        key={item.type}
                        onClick={() => handleSelectType(item.type)}
                        onMouseEnter={() => setPreviewType(item.type)}
                        className={`p-3 rounded-xl border text-left cursor-pointer transition-all flex flex-col justify-between group relative ${
                          isCurrent
                            ? 'bg-emerald-950/20 border-emerald-500/70 ring-1 ring-emerald-500/30'
                            : previewType === item.type
                            ? 'bg-slate-800/80 border-slate-600 shadow-md scale-[1.01]'
                            : 'bg-slate-950/40 border-slate-800 hover:bg-slate-800/50 hover:border-slate-700'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <div className="p-1.5 rounded-lg bg-slate-800/80 group-hover:bg-slate-800 border border-slate-700/50">
                              {getIcon(item.type)}
                            </div>
                            <div className="flex items-center space-x-1.5">
                              {isCurrent && (
                                <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                                  <Check className="w-2.5 h-2.5" />
                                  <span>Current</span>
                                </span>
                              )}
                              {!isCompatible && (
                                <span
                                  className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/10 text-amber-300 border border-amber-500/20"
                                  title={compat?.reason}
                                >
                                  <AlertCircle className="w-2.5 h-2.5" />
                                  <span>Setup needed</span>
                                </span>
                              )}
                            </div>
                          </div>
                          <h4 className="text-xs font-semibold text-slate-100 group-hover:text-emerald-400 transition-colors">
                            {item.label}
                          </h4>
                          <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2 leading-relaxed">
                            {item.description}
                          </p>
                        </div>

                        {compat?.reason && !isCompatible && (
                          <div className="mt-2 text-[10px] text-amber-400/90 flex items-start space-x-1">
                            <Info className="w-3 h-3 flex-shrink-0 mt-0.5 text-amber-400" />
                            <span className="line-clamp-1">{compat.reason}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between">
          <div className="flex items-center space-x-2 text-xs text-slate-400">
            {activePreviewDef && (
              <>
                <span>Target:</span>
                <span className="text-slate-200 font-semibold">{activePreviewDef.label}</span>
                <span className="text-slate-600">·</span>
                <span className="text-[11px] text-slate-400">{activePreviewDef.category}</span>
              </>
            )}
          </div>

          <div className="flex items-center space-x-2.5">
            {onOpenConfigure && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenConfigure();
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors flex items-center space-x-1.5"
                title="Open detailed chart configuration panel"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-400" />
                <span>Configure in Detail</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-300 hover:text-white transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
