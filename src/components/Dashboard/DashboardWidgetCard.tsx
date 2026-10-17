import React, { useState, useRef, useEffect, useCallback, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  MoreVertical,
  RefreshCw,
  Trash2,
  Maximize2,
  Minimize2,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  FileCode,
  TrendingUp,
  BarChart3,
  PieChart,
  Table as TableIcon,
  Activity,
  Layers,
  HelpCircle,
  Copy,
  Download,
  FileSpreadsheet,
  Image as ImageIcon,
  Sliders,
  Filter,
  GripVertical,
  Edit3,
  Sparkles,
  X
} from 'lucide-react';
import { DashboardWidget, WidgetColSpan, WidgetPreset } from '../../types/dashboard';
import { QueryResult } from '../../types/database';
import { ChartType, ChartConfig } from '../../types/visualization';
import { ColumnTypeDetector } from '../../services/columnTypeDetector';
import { VisualizationDataProcessor } from '../../services/visualizationDataProcessor';
import { VisualizationExportService } from '../../services/visualizationExportService';
import { ChangeWidgetTypeModal } from './ChangeWidgetTypeModal';

// Reusable Chart views
import { KpiCardView } from '../Visualization/charts/KpiCardView';
import { BarChartView } from '../Visualization/charts/BarChartView';
import { LineChartView } from '../Visualization/charts/LineChartView';
import { AreaChartView } from '../Visualization/charts/AreaChartView';
import { PieDonutView } from '../Visualization/charts/PieDonutView';
import { ScatterPlotView } from '../Visualization/charts/ScatterPlotView';
import { HistogramView } from '../Visualization/charts/HistogramView';
import { TableView } from '../Visualization/charts/TableView';
import { ComposedChartView } from '../Visualization/charts/ComposedChartView';
import { RadarChartView } from '../Visualization/charts/RadarChartView';
import { RadialBarChartView } from '../Visualization/charts/RadialBarChartView';
import { FunnelChartView } from '../Visualization/charts/FunnelChartView';
import { TreemapView } from '../Visualization/charts/TreemapView';

export interface FilterCompatibilityInfo {
  isCompatible: boolean;
  filterLabel: string;
  columnName?: string;
  reason?: string;
}

interface DashboardWidgetCardProps {
  widget: DashboardWidget;
  result?: QueryResult;
  isLoading?: boolean;
  onRefreshWidget?: (widgetId: string) => void;
  onRemoveWidget?: (widgetId: string) => void;
  onResizeWidget?: (widgetId: string, colSpan: WidgetColSpan) => void;
  onResizeCustom?: (widgetId: string, size: { colSpan: number; height?: number; preset?: WidgetPreset }) => void;
  onDuplicateWidget?: (widgetId: string) => void;
  onUpdateTitle?: (widgetId: string, newTitle: string) => void;
  onChangeWidgetType?: (widgetId: string, targetType: ChartType, adaptedConfig: ChartConfig) => void;
  onConfigureWidget?: (widget: DashboardWidget) => void;
  onMoveWidget?: (widgetId: string, direction: 'prev' | 'next') => void;
  onEditQuery?: (sql: string) => void;
  onRepairWidget?: (widget: DashboardWidget) => void;
  onCrossFilter?: (column: string, value: string) => void;
  onDragStart?: (e: React.DragEvent, widgetId: string) => void;
  onDragOver?: (e: React.DragEvent, widgetId: string) => void;
  onDragEnter?: (e: React.DragEvent, widgetId: string) => void;
  onDragLeave?: (e: React.DragEvent, widgetId: string) => void;
  onDrop?: (e: React.DragEvent, widgetId: string) => void;
  onDragEnd?: (e: React.DragEvent) => void;
  isDragging?: boolean;
  isDraggedOver?: boolean;
  filterCompatibility?: FilterCompatibilityInfo | null;
  isPresentationMode?: boolean;
}

export const DashboardWidgetCard: React.FC<DashboardWidgetCardProps> = ({
  widget,
  result,
  isLoading,
  onRefreshWidget,
  onRemoveWidget,
  onResizeWidget,
  onResizeCustom,
  onDuplicateWidget,
  onUpdateTitle,
  onChangeWidgetType,
  onConfigureWidget,
  onMoveWidget,
  onEditQuery,
  onRepairWidget,
  onCrossFilter,
  onDragStart,
  onDragOver,
  onDragEnter,
  onDragLeave,
  onDrop,
  onDragEnd,
  isDragging = false,
  isDraggedOver = false,
  filterCompatibility,
  isPresentationMode = false
}) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isEditingTitleModal, setIsEditingTitleModal] = useState(false);
  const [editTitleInput, setEditTitleInput] = useState(widget.title);
  const [isChangeTypeModalOpen, setIsChangeTypeModalOpen] = useState(false);

  useEffect(() => {
    setEditTitleInput(widget.title);
  }, [widget.title]);

  // Resize drag state
  const [isResizing, setIsResizing] = useState(false);
  const [previewColSpan, setPreviewColSpan] = useState<number | null>(null);
  const [previewHeight, setPreviewHeight] = useState<number | null>(null);

  const cardRef = useRef<HTMLDivElement>(null);
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuPortalRef = useRef<HTMLDivElement>(null);

  const [menuCoords, setMenuCoords] = useState<{
    top: number;
    left: number;
    openUpward: boolean;
    maxHeight: number;
  } | null>(null);

  const activeResult = result || widget.cachedResult;

  // Viewport-aware positioning calculation for widget context menu
  const calculateMenuPosition = useCallback(() => {
    if (!menuButtonRef.current) return null;
    const buttonRect = menuButtonRef.current.getBoundingClientRect();

    // If button has scrolled completely out of view, close menu
    if (buttonRect.bottom < 0 || buttonRect.top > window.innerHeight) {
      return null;
    }

    const menuEl = menuPortalRef.current;
    const VIEWPORT_MARGIN = 10;
    const GAP = 5;

    // Use actual rendered dimensions if mounted, otherwise reliable default
    const menuWidth = menuEl ? menuEl.offsetWidth : 224;
    // Unconstrained content height (scrollHeight captures full content even when clamped by maxHeight style)
    const naturalHeight = menuEl ? (menuEl.scrollHeight + 2) : 440;

    const spaceBelow = window.innerHeight - buttonRect.bottom;
    const spaceAbove = buttonRect.top;

    // Minimum space needed below for the full menu to be visible without clipping
    const neededSpaceBelow = naturalHeight + VIEWPORT_MARGIN + GAP;

    let openUpward = false;
    if (spaceBelow >= neededSpaceBelow) {
      // Sufficient space below: open downward
      openUpward = false;
    } else if (spaceAbove >= naturalHeight + VIEWPORT_MARGIN + GAP) {
      // Insufficient space below, but sufficient space above: open upward
      openUpward = true;
    } else {
      // In very constrained viewports where neither side fits completely, open on whichever side has more space
      openUpward = spaceAbove > spaceBelow;
    }

    // Maximum height that can fit inside the viewport with safety margins
    const maxViewportHeight = Math.max(160, window.innerHeight - (2 * VIEWPORT_MARGIN));
    const maxHeight = Math.min(naturalHeight, maxViewportHeight);

    let top: number;
    if (openUpward) {
      // Position above the button: bottom of menu touches GAP above buttonRect.top
      top = buttonRect.top - GAP - naturalHeight;
      // Do not allow the top of the menu to be clipped by the top of the viewport
      if (top < VIEWPORT_MARGIN) {
        top = VIEWPORT_MARGIN;
      }
      // Keep menu within the viewport bottom
      if (top + maxHeight > window.innerHeight - VIEWPORT_MARGIN) {
        top = Math.max(VIEWPORT_MARGIN, window.innerHeight - VIEWPORT_MARGIN - maxHeight);
      }
    } else {
      // Position below the button: top of menu touches GAP below buttonRect.bottom
      top = buttonRect.bottom + GAP;
      // If bottom of menu would overflow viewport bottom, shift upward or clamp
      if (top + maxHeight > window.innerHeight - VIEWPORT_MARGIN) {
        top = Math.max(VIEWPORT_MARGIN, window.innerHeight - VIEWPORT_MARGIN - maxHeight);
      }
    }

    // Anchor horizontally to button's right edge
    let left = buttonRect.right - menuWidth;
    // Keep safe margin from right viewport edge
    if (left + menuWidth > window.innerWidth - VIEWPORT_MARGIN) {
      left = window.innerWidth - menuWidth - VIEWPORT_MARGIN;
    }
    // Keep safe margin from left viewport edge
    if (left < VIEWPORT_MARGIN) {
      left = VIEWPORT_MARGIN;
    }

    return {
      top: Math.round(top),
      left: Math.round(left),
      openUpward,
      maxHeight: Math.round(maxHeight)
    };
  }, []);

  const updateMenuPosition = useCallback(() => {
    const coords = calculateMenuPosition();
    if (!coords) {
      setIsMenuOpen(false);
      return;
    }
    setMenuCoords(prev => {
      if (
        prev &&
        prev.top === coords.top &&
        prev.left === coords.left &&
        prev.openUpward === coords.openUpward &&
        prev.maxHeight === coords.maxHeight
      ) {
        return prev;
      }
      return coords;
    });
  }, [calculateMenuPosition]);

  // Update position on open, scroll, resize, escape, outside click
  useEffect(() => {
    if (!isMenuOpen) {
      setMenuCoords(null);
      return;
    }

    updateMenuPosition();

    const handleScrollOrResize = () => {
      updateMenuPosition();
    };

    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuPortalRef.current &&
        !menuPortalRef.current.contains(target) &&
        menuButtonRef.current &&
        !menuButtonRef.current.contains(target)
      ) {
        setIsMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMenuOpen(false);
      }
    };

    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMenuOpen, updateMenuPosition]);

  // Re-measure after portal DOM render for exact layout sizing
  useLayoutEffect(() => {
    if (isMenuOpen && menuPortalRef.current) {
      updateMenuPosition();
    }
  }, [isMenuOpen, updateMenuPosition]);

  // Handle Fullscreen Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
      }
    };
    if (isFullscreen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreen]);

  // Process data for charts
  const detectedColumns = React.useMemo(() => {
    if (!activeResult || !activeResult.columns) return [];
    return ColumnTypeDetector.detect(activeResult.columns, activeResult.rows);
  }, [activeResult]);

  const processedData = React.useMemo(() => {
    if (!activeResult || !activeResult.rows) return [];
    try {
      return VisualizationDataProcessor.process(
        activeResult.rows,
        widget.chartConfig,
        detectedColumns
      );
    } catch {
      return [];
    }
  }, [activeResult, widget.chartConfig, detectedColumns]);

  const currentColSpan = previewColSpan ?? widget.size.colSpan;
  const currentHeight = previewHeight ?? widget.size.height ?? 340;

  const colSpanClasses: Record<number, string> = {
    3: 'col-span-12 sm:col-span-6 lg:col-span-3',
    4: 'col-span-12 sm:col-span-6 lg:col-span-4',
    6: 'col-span-12 lg:col-span-6',
    8: 'col-span-12 lg:col-span-8',
    9: 'col-span-12 lg:col-span-9',
    12: 'col-span-12'
  };

  const cardClass = colSpanClasses[currentColSpan] || 'col-span-12 lg:col-span-6';

  // Handle Interactive Drag Resize
  const handleResizeMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsResizing(true);

    const startX = e.clientX;
    const startY = e.clientY;
    const initialHeight = currentHeight;
    const initialColSpan = currentColSpan;

    const parentGrid = cardRef.current?.parentElement;
    const gridWidth = parentGrid ? parentGrid.clientWidth : 1200;
    const singleColWidth = gridWidth / 12;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      moveEvent.preventDefault();
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;

      // Calculate new colSpan
      const deltaCols = Math.round(deltaX / singleColWidth);
      const rawCol = initialColSpan + deltaCols;
      // Snap to standard grid spans: 3, 4, 6, 8, 9, 12
      const allowedSpans = [3, 4, 6, 8, 9, 12];
      const closestSpan = allowedSpans.reduce((prev, curr) =>
        Math.abs(curr - rawCol) < Math.abs(prev - rawCol) ? curr : prev
      );
      setPreviewColSpan(closestSpan);

      // Calculate new height, bounded [220px, 800px] and snapped in 20px increments
      const rawHeight = initialHeight + deltaY;
      const boundedHeight = Math.max(220, Math.min(800, rawHeight));
      const snappedHeight = Math.round(boundedHeight / 20) * 20;
      setPreviewHeight(snappedHeight);
    };

    const handleMouseUp = (upEvent: MouseEvent) => {
      upEvent.preventDefault();
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      setIsResizing(false);

      const deltaX = upEvent.clientX - startX;
      const deltaY = upEvent.clientY - startY;
      const deltaCols = Math.round(deltaX / singleColWidth);
      const rawCol = initialColSpan + deltaCols;
      const allowedSpans = [3, 4, 6, 8, 9, 12];
      const finalCol = allowedSpans.reduce((prev, curr) =>
        Math.abs(curr - rawCol) < Math.abs(prev - rawCol) ? curr : prev
      );

      const rawHeight = initialHeight + deltaY;
      const boundedHeight = Math.max(220, Math.min(800, rawHeight));
      const finalHeight = Math.round(boundedHeight / 20) * 20;

      setPreviewColSpan(null);
      setPreviewHeight(null);

      if (onResizeCustom) {
        onResizeCustom(widget.id, { colSpan: finalCol, height: finalHeight });
      } else if (onResizeWidget) {
        onResizeWidget(widget.id, finalCol as any);
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // Preset size handlers
  const handleApplyPreset = (preset: 'small' | 'medium' | 'large' | 'full' | 'reset') => {
    let colSpan: number = 6;
    let height: number = 340;

    switch (preset) {
      case 'small':
        colSpan = 3;
        height = 260;
        break;
      case 'medium':
        colSpan = 6;
        height = 340;
        break;
      case 'large':
        colSpan = 9;
        height = 440;
        break;
      case 'full':
        colSpan = 12;
        height = 500;
        break;
      case 'reset':
      default:
        colSpan = 6;
        height = 340;
        break;
    }

    if (onResizeCustom) {
      onResizeCustom(widget.id, { colSpan, height, preset });
    } else if (onResizeWidget) {
      onResizeWidget(widget.id, colSpan as any);
    }
    setIsMenuOpen(false);
  };

  // Export handlers
  const handleExportCsv = () => {
    if (!activeResult || !activeResult.columns || !activeResult.rows) return;
    setIsMenuOpen(false);
    VisualizationExportService.exportToCsv(
      widget.title.toLowerCase().replace(/[^a-z0-9_-]/g, '_'),
      activeResult.columns,
      activeResult.rows
    );
  };

  const handleExportPng = async () => {
    if (!chartContainerRef.current) return;
    setIsMenuOpen(false);
    setIsExporting(true);
    try {
      await VisualizationExportService.downloadChartAsPng(
        chartContainerRef.current,
        widget.title.toLowerCase().replace(/[^a-z0-9_-]/g, '_')
      );
    } catch (err) {
      console.warn('PNG export failed', err);
    } finally {
      setIsExporting(false);
    }
  };

  // Render Chart Visualization
  const renderChart = (isEnlarged = false) => {
    const chartType = widget.chartType;

    if (chartType === 'text' || chartType === 'insight') {
      const insightText =
        widget.description ||
        widget.chartConfig.notes ||
        widget.chartConfig.subtitle ||
        (activeResult?.rows?.[0] ? String(Object.values(activeResult.rows[0])[0] || '') : '') ||
        'Add analytical insights or observations for this dashboard.';

      return (
        <div className="flex-1 flex flex-col p-4 bg-slate-950/40 rounded-lg border border-slate-800/60 overflow-y-auto h-full justify-center">
          <div className="flex items-center space-x-2 text-indigo-400 mb-2">
            <TrendingUp className="w-4 h-4 text-emerald-400" />
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              {widget.title || 'Key Insight'}
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
            {insightText}
          </p>
        </div>
      );
    }

    if (!activeResult || activeResult.rows.length === 0) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-slate-400">
          <HelpCircle className="w-7 h-7 text-slate-600 mb-2" />
          <p className="text-xs font-medium text-slate-300">No data returned</p>
          <p className="text-[11px] text-slate-400 mt-1">Query returned 0 rows for this widget.</p>
        </div>
      );
    }

    const isMissingConfig =
      chartType === 'kpi'
        ? !widget.chartConfig.yAxis
        : chartType === 'histogram'
        ? !widget.chartConfig.xAxis && !widget.chartConfig.yAxis
        : chartType === 'scatter'
        ? !widget.chartConfig.xAxis || !widget.chartConfig.yAxis
        : chartType === 'table'
        ? false
        : !widget.chartConfig.xAxis || !widget.chartConfig.yAxis;

    if (isMissingConfig) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-slate-400">
          <div className="p-3 rounded-xl bg-slate-800/80 border border-slate-700/60 mb-2.5 text-amber-400">
            <Sliders className="w-6 h-6" />
          </div>
          <p className="text-xs font-semibold text-slate-200">Visualization Needs Configuration</p>
          <p className="text-[11px] text-slate-400 mt-1 max-w-xs leading-relaxed">
            Please map the required field dimensions or select another visualization type.
          </p>
          <div className="mt-3.5 flex items-center space-x-2">
            {onConfigureWidget && (
              <button
                type="button"
                onClick={() => onConfigureWidget(widget)}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-medium transition-colors flex items-center space-x-1.5 shadow-sm"
              >
                <Sliders className="w-3 h-3" />
                <span>Configure Fields</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsChangeTypeModalOpen(true)}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-lg text-xs font-medium transition-colors"
            >
              Change Type
            </button>
          </div>
        </div>
      );
    }

    switch (chartType) {
      case 'kpi':
        return <KpiCardView rows={activeResult.rows} config={widget.chartConfig} />;

      case 'table':
        return <TableView columns={activeResult.columns} rows={activeResult.rows} />;

      case 'bar':
      case 'grouped_bar':
      case 'stacked_bar':
      case 'percent_bar':
        return (
          <BarChartView
            data={processedData}
            config={widget.chartConfig}
            isHorizontal={false}
          />
        );

      case 'horizontal_bar':
        return (
          <BarChartView
            data={processedData}
            config={widget.chartConfig}
            isHorizontal={true}
          />
        );

      case 'line':
        return <LineChartView data={processedData} config={widget.chartConfig} />;

      case 'area':
      case 'stacked_area':
        return <AreaChartView data={processedData} config={widget.chartConfig} />;

      case 'pie':
      case 'donut':
        return (
          <PieDonutView
            data={processedData}
            config={widget.chartConfig}
            isDonut={chartType === 'donut'}
          />
        );

      case 'scatter':
        return <ScatterPlotView data={processedData} config={widget.chartConfig} />;

      case 'histogram':
        return <HistogramView rows={activeResult.rows} config={widget.chartConfig} />;

      case 'composed':
        return <ComposedChartView data={processedData} config={widget.chartConfig} />;

      case 'radar':
        return <RadarChartView data={processedData} config={widget.chartConfig} />;

      case 'radial_bar':
        return <RadialBarChartView data={processedData} config={widget.chartConfig} />;

      case 'funnel':
        return <FunnelChartView data={processedData} config={widget.chartConfig} />;

      case 'treemap':
        return <TreemapView data={processedData} config={widget.chartConfig} />;

      default:
        return (
          <BarChartView
            data={processedData}
            config={widget.chartConfig}
            isHorizontal={false}
          />
        );
    }
  };

  return (
    <>
      {/* Widget Card on Grid */}
      <div
        ref={cardRef}
        data-widget-id={widget.id}
        onDragOver={e => {
          e.preventDefault();
          onDragOver?.(e, widget.id);
        }}
        onDragEnter={e => {
          e.preventDefault();
          onDragEnter?.(e, widget.id);
        }}
        onDragLeave={e => {
          onDragLeave?.(e, widget.id);
        }}
        onDrop={e => {
          e.preventDefault();
          onDrop?.(e, widget.id);
        }}
        className={`${cardClass} bg-slate-900 border rounded-xl overflow-hidden flex flex-col shadow-lg transition-all relative group print:break-inside-avoid print:shadow-none print:border-slate-300 print:bg-white ${
          isDragging
            ? 'opacity-40 border-dashed border-emerald-500/80 bg-slate-900/40 scale-[0.99] ring-1 ring-emerald-500/30'
            : isDraggedOver
            ? 'border-emerald-500 ring-2 ring-emerald-500/60 shadow-2xl shadow-emerald-950/60 bg-emerald-950/20'
            : isResizing
            ? 'border-emerald-500/80 ring-1 ring-emerald-500/40 shadow-2xl'
            : 'border-slate-800/90 hover:border-slate-700/80'
        }`}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => {
          setIsHovered(false);
          if (!isMenuOpen) setIsMenuOpen(false);
        }}
        style={{ minHeight: `${currentHeight}px`, height: `${currentHeight}px` }}
      >
        {/* Drop Target Indicator Overlay */}
        {isDraggedOver && !isDragging && (
          <div className="absolute inset-0 z-30 pointer-events-none rounded-xl border-2 border-emerald-500 bg-emerald-500/10 backdrop-blur-[1px] flex flex-col items-center justify-center animate-in fade-in duration-100">
            <div className="bg-emerald-600 text-white text-xs font-semibold px-3 py-1.5 rounded-lg shadow-xl flex items-center space-x-2 border border-emerald-400/40">
              <GripVertical className="w-3.5 h-3.5" />
              <span>Move widget here</span>
            </div>
          </div>
        )}

        {/* Widget Header (Drag Handle) */}
        <div
          draggable={!isPresentationMode && !isResizing}
          onDragStart={e => {
            const target = e.target as HTMLElement;
            if (target.closest('button') || target.closest('select') || target.closest('input')) {
              e.preventDefault();
              return;
            }
            onDragStart?.(e, widget.id);
          }}
          onDragEnd={onDragEnd}
          className="px-3.5 py-2.5 border-b border-slate-800/80 flex items-center justify-between bg-slate-950/40 select-none print:bg-white print:border-slate-200 cursor-grab active:cursor-grabbing"
        >
          <div className="flex items-center space-x-2 min-w-0 pr-2">
            {!isPresentationMode && (
              <span title="Drag to reorder widget" aria-label="Drag to reorder widget" className="cursor-grab active:cursor-grabbing flex-shrink-0">
                <GripVertical className="w-3.5 h-3.5 text-slate-600 group-hover:text-slate-400 flex-shrink-0" />
              </span>
            )}
            <span className="w-2 h-2 rounded-full bg-emerald-500/80 flex-shrink-0 print:bg-emerald-600" />
            <div className="truncate group/title flex items-center space-x-1.5">
              <div className="truncate">
                <h4
                  className="text-xs font-semibold text-slate-100 truncate tracking-wide print:text-slate-900 cursor-pointer hover:text-emerald-400 transition-colors"
                  onClick={e => {
                    e.stopPropagation();
                    if (!isPresentationMode) {
                      setEditTitleInput(widget.title);
                      setIsEditingTitleModal(true);
                    }
                  }}
                  title="Click to rename widget"
                >
                  {widget.title}
                </h4>
                {widget.description && (
                  <p className="text-[11px] text-slate-400 truncate print:text-slate-600">
                    {widget.description}
                  </p>
                )}
              </div>
              {!isPresentationMode && (
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    setEditTitleInput(widget.title);
                    setIsEditingTitleModal(true);
                  }}
                  className="opacity-0 group-hover/title:opacity-100 p-0.5 text-slate-400 hover:text-emerald-400 rounded transition-opacity"
                  title="Rename widget"
                  aria-label="Rename widget"
                >
                  <Edit3 className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Filter Compatibility Indicator */}
            {filterCompatibility && (
              <span
                className={`inline-flex items-center space-x-1 px-1.5 py-0.5 rounded text-[10px] font-medium flex-shrink-0 ${
                  filterCompatibility.isCompatible
                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                    : 'bg-slate-800/80 text-slate-400 border border-slate-700/50'
                }`}
                title={filterCompatibility.reason}
              >
                {filterCompatibility.isCompatible ? (
                  <>
                    <Filter className="w-2.5 h-2.5" />
                    <span>Filtered</span>
                  </>
                ) : (
                  <span>Unaffected</span>
                )}
              </span>
            )}
          </div>

          {/* Header Right Actions */}
          {!isPresentationMode && (
            <div className="flex items-center space-x-1 flex-shrink-0 print:hidden">
              {/* Move Prev/Next Controls on hover */}
              {onMoveWidget && isHovered && (
                <div className="hidden sm:flex items-center space-x-0.5 bg-slate-800/70 rounded p-0.5 border border-slate-700/50">
                  <button
                    type="button"
                    onClick={() => onMoveWidget(widget.id, 'prev')}
                    className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-700"
                    title="Move widget left / up"
                  >
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMoveWidget(widget.id, 'next')}
                    className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-700"
                    title="Move widget right / down"
                  >
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              )}

              {/* Refresh Button */}
              {onRefreshWidget && (
                <button
                  type="button"
                  onClick={() => onRefreshWidget(widget.id)}
                  className="p-1.5 text-slate-400 hover:text-white rounded-md hover:bg-slate-800 transition-colors"
                  title="Refresh this widget"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-emerald-400' : ''}`}
                  />
                </button>
              )}

              {/* Fullscreen Button */}
              <button
                type="button"
                onClick={() => setIsFullscreen(true)}
                className="p-1.5 text-slate-400 hover:text-white rounded-md hover:bg-slate-800 transition-colors"
                title="Fullscreen mode"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>

              {/* Dropdown Menu Trigger */}
              <div className="relative">
                <button
                  ref={menuButtonRef}
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    if (!isMenuOpen) {
                      const coords = calculateMenuPosition();
                      if (coords) {
                        setMenuCoords(coords);
                      }
                      setIsMenuOpen(true);
                    } else {
                      setIsMenuOpen(false);
                    }
                  }}
                  className={`p-1.5 rounded-md transition-colors ${
                    isMenuOpen
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800'
                  }`}
                  title="More actions"
                  aria-label="More actions"
                  aria-expanded={isMenuOpen}
                  aria-haspopup="true"
                >
                  <MoreVertical className="w-3.5 h-3.5" />
                </button>

                {/* Viewport-aware Portal Dropdown Menu */}
                {isMenuOpen && menuCoords && typeof document !== 'undefined' && createPortal(
                  <div
                    ref={menuPortalRef}
                    data-testid="widget-context-menu"
                    style={{
                      position: 'fixed',
                      top: `${menuCoords.top}px`,
                      left: `${menuCoords.left}px`,
                      maxHeight: `${menuCoords.maxHeight}px`,
                      zIndex: 9999
                    }}
                    className={`w-56 bg-slate-900 border border-slate-700/80 rounded-lg shadow-2xl py-1.5 text-xs divide-y divide-slate-800 overflow-y-auto animate-in fade-in zoom-in-95 pointer-events-auto transition-transform ${
                      menuCoords.openUpward ? 'origin-bottom-right' : 'origin-top-right'
                    }`}
                    onClick={e => e.stopPropagation()}
                  >
                    {/* Size Presets */}
                    <div className="p-2">
                      <div className="text-[10px] uppercase font-semibold text-slate-400 tracking-wider mb-1.5 px-1">
                        Widget Size Preset
                      </div>
                      <div className="grid grid-cols-2 gap-1 text-[11px]">
                        <button
                          type="button"
                          onClick={() => handleApplyPreset('small')}
                          className="px-2 py-1 rounded text-left text-slate-300 hover:bg-slate-800 hover:text-white flex items-center justify-between"
                        >
                          <span>Small</span>
                          <span className="text-[10px] text-slate-400">3 col</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyPreset('medium')}
                          className="px-2 py-1 rounded text-left text-slate-300 hover:bg-slate-800 hover:text-white flex items-center justify-between"
                        >
                          <span>Medium</span>
                          <span className="text-[10px] text-slate-400">6 col</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyPreset('large')}
                          className="px-2 py-1 rounded text-left text-slate-300 hover:bg-slate-800 hover:text-white flex items-center justify-between"
                        >
                          <span>Large</span>
                          <span className="text-[10px] text-slate-400">9 col</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyPreset('full')}
                          className="px-2 py-1 rounded text-left text-slate-300 hover:bg-slate-800 hover:text-white flex items-center justify-between"
                        >
                          <span>Full Width</span>
                          <span className="text-[10px] text-slate-400">12 col</span>
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleApplyPreset('reset')}
                        className="w-full mt-1 text-center py-1 text-[10px] text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 rounded"
                      >
                        Reset Size (Default)
                      </button>
                    </div>

                    {/* Visualization Configuration Actions */}
                    <div className="py-1">
                      <button
                        type="button"
                        onClick={() => {
                          setIsMenuOpen(false);
                          setIsChangeTypeModalOpen(true);
                        }}
                        className="w-full text-left px-3 py-1.5 text-slate-200 hover:bg-slate-800 flex items-center space-x-2 transition-colors"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                        <span>Change Widget Type</span>
                      </button>

                      {onConfigureWidget && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsMenuOpen(false);
                            onConfigureWidget(widget);
                          }}
                          className="w-full text-left px-3 py-1.5 text-slate-200 hover:bg-slate-800 flex items-center space-x-2 transition-colors"
                        >
                          <Sliders className="w-3.5 h-3.5 text-indigo-400" />
                          <span>Configure Visualization</span>
                        </button>
                      )}
                    </div>

                    {/* Widget Operations */}
                    <div className="py-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditTitleInput(widget.title);
                          setIsEditingTitleModal(true);
                          setIsMenuOpen(false);
                        }}
                        className="w-full text-left px-3 py-1.5 text-slate-200 hover:bg-slate-800 flex items-center space-x-2"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Rename Widget</span>
                      </button>

                      {onDuplicateWidget && (
                        <button
                          type="button"
                          onClick={() => {
                            onDuplicateWidget(widget.id);
                            setIsMenuOpen(false);
                          }}
                          className="w-full text-left px-3 py-1.5 text-slate-200 hover:bg-slate-800 flex items-center space-x-2"
                        >
                          <Copy className="w-3.5 h-3.5 text-indigo-400" />
                          <span>Duplicate Widget</span>
                        </button>
                      )}

                      {onEditQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            onEditQuery(widget.queryRef.sql);
                            setIsMenuOpen(false);
                          }}
                          className="w-full text-left px-3 py-1.5 text-slate-200 hover:bg-slate-800 flex items-center space-x-2"
                        >
                          <FileCode className="w-3.5 h-3.5 text-indigo-400" />
                          <span>Edit Query in SQL Editor</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setIsFullscreen(true);
                          setIsMenuOpen(false);
                        }}
                        className="w-full text-left px-3 py-1.5 text-slate-200 hover:bg-slate-800 flex items-center space-x-2"
                      >
                        <Maximize2 className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Fullscreen</span>
                      </button>
                    </div>

                    {/* Export Actions */}
                    <div className="py-1">
                      <button
                        type="button"
                        onClick={handleExportCsv}
                        className="w-full text-left px-3 py-1.5 text-slate-200 hover:bg-slate-800 flex items-center space-x-2"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Export as CSV</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleExportPng}
                        disabled={isExporting}
                        className="w-full text-left px-3 py-1.5 text-slate-200 hover:bg-slate-800 flex items-center space-x-2"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-blue-400" />
                        <span>{isExporting ? 'Exporting PNG...' : 'Export as PNG'}</span>
                      </button>
                    </div>

                    {/* Delete Widget Action */}
                    {onRemoveWidget && (
                      <div className="py-1">
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveWidget(widget.id);
                            setIsMenuOpen(false);
                          }}
                          className="w-full text-left px-3 py-1.5 text-rose-300 hover:bg-rose-950/40 hover:text-rose-200 flex items-center space-x-2"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                          <span>Delete Widget</span>
                        </button>
                      </div>
                    )}
                  </div>,
                  document.body
                )}
              </div>
            </div>
          )}
        </div>

        {/* Widget Body */}
        <div
          ref={chartContainerRef}
          draggable={false}
          onDragStart={e => {
            e.preventDefault();
            e.stopPropagation();
          }}
          className="flex-1 p-3.5 flex flex-col justify-center relative overflow-hidden widget-chart-body"
        >
          {/* Loading overlay */}
          {isLoading && (
            <div className="absolute inset-0 bg-slate-950/80 z-20 flex flex-col items-center justify-center space-y-2 backdrop-blur-[2px]">
              <div className="w-6 h-6 rounded-full border-2 border-emerald-500/20 border-t-emerald-500 animate-spin" />
              <p className="text-xs font-medium text-slate-300">Refreshing query data...</p>
            </div>
          )}

          {/* State 1: Schema Changed */}
          {widget.status === 'schema_changed' ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-amber-300 bg-amber-950/20 rounded-lg border border-amber-900/50">
              <AlertTriangle className="w-8 h-8 text-amber-400 mb-2" />
              <h5 className="text-xs font-semibold text-amber-200">Data source changed</h5>
              <p className="text-[11px] text-amber-300/80 mt-1 max-w-sm">
                {widget.schemaChangeDetails?.description ||
                  widget.errorMessage ||
                  'The underlying table or columns for this widget have been modified.'}
              </p>
              <div className="flex items-center space-x-2 mt-4">
                {onRepairWidget && (
                  <button
                    type="button"
                    onClick={() => onRepairWidget(widget)}
                    className="flex items-center space-x-1.5 px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 rounded-lg text-xs font-medium transition-colors"
                  >
                    <span>Repair Query</span>
                  </button>
                )}
                {onEditQuery && (
                  <button
                    type="button"
                    onClick={() => onEditQuery(widget.queryRef.sql)}
                    className="flex items-center space-x-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-medium transition-colors"
                  >
                    <FileCode className="w-3.5 h-3.5" />
                    <span>Edit Query</span>
                  </button>
                )}
              </div>
            </div>
          ) : widget.status === 'error' ? (
            /* State 2: Query Execution Error */
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-rose-300 bg-rose-950/20 rounded-lg border border-rose-900/50">
              <AlertTriangle className="w-8 h-8 text-rose-400 mb-2" />
              <h5 className="text-xs font-semibold text-rose-200">Unable to load visualization</h5>
              <p className="text-[11px] text-rose-300/80 mt-1 max-w-sm">
                {widget.errorMessage || 'The query failed to execute against the active connection.'}
              </p>
              <div className="flex items-center space-x-2 mt-4">
                {onRefreshWidget && (
                  <button
                    type="button"
                    onClick={() => onRefreshWidget(widget.id)}
                    className="flex items-center space-x-1.5 px-3 py-1.5 bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/40 rounded-lg text-xs font-medium transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry</span>
                  </button>
                )}
                {onEditQuery && (
                  <button
                    type="button"
                    onClick={() => onEditQuery(widget.queryRef.sql)}
                    className="flex items-center space-x-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-medium transition-colors"
                  >
                    <FileCode className="w-3.5 h-3.5" />
                    <span>Edit Query</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            /* State 3: Normal Visualization */
            <div className="flex-1 w-full h-full min-h-[180px] relative">
              {renderChart(false)}
            </div>
          )}
        </div>

        {/* Widget Footer */}
        {activeResult && (
          <div className="px-3.5 py-1.5 border-t border-slate-800/50 flex items-center justify-between text-[10px] text-slate-400 bg-slate-950/20 select-none">
            <span className="truncate">
              {activeResult.rowCount.toLocaleString()} rows
              {activeResult.executionTimeMs !== undefined && ` • ${activeResult.executionTimeMs}ms`}
            </span>
            <div className="flex items-center space-x-2 text-slate-400">
              <span className="font-mono text-[9px] uppercase tracking-wider">
                {currentColSpan} col • {currentHeight}px
              </span>
            </div>
          </div>
        )}

        {/* Free Grid Resize Handle (bottom-right) */}
        {!isPresentationMode && (
          <div
            draggable={false}
            onDragStart={e => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onMouseDown={handleResizeMouseDown}
            className="absolute bottom-0 right-0 w-4 h-4 cursor-se-resize flex items-end justify-end p-0.5 text-slate-600 hover:text-emerald-400 group-hover:opacity-100 opacity-60 transition-opacity select-none z-10 widget-resize-handle"
            title="Drag to resize widget horizontally and vertically"
          >
            <svg viewBox="0 0 6 6" className="w-2.5 h-2.5 fill-current">
              <circle cx="5" cy="5" r="0.8" />
              <circle cx="5" cy="2.5" r="0.8" />
              <circle cx="2.5" cy="5" r="0.8" />
            </svg>
          </div>
        )}
      </div>

      {/* Fullscreen Modal View */}
      {isFullscreen && (
        <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex flex-col p-6 animate-in fade-in duration-150">
          {/* Fullscreen Header */}
          <div className="flex items-center justify-between pb-4 border-b border-slate-800 select-none">
            <div className="flex items-center space-x-3">
              <span className="w-3 h-3 rounded-full bg-emerald-500" />
              <div>
                <h3 className="text-base font-semibold text-white tracking-wide">
                  {widget.title}
                </h3>
                {widget.description && (
                  <p className="text-xs text-slate-400 mt-0.5">{widget.description}</p>
                )}
              </div>
              {filterCompatibility && (
                <span
                  className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded text-xs font-medium ml-4 ${
                    filterCompatibility.isCompatible
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                      : 'bg-slate-800 text-slate-400 border border-slate-700'
                  }`}
                >
                  <Filter className="w-3 h-3" />
                  <span>
                    {filterCompatibility.isCompatible ? 'Filtered by Active Filter' : 'Unaffected'}
                  </span>
                </span>
              )}
            </div>

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={handleExportCsv}
                className="flex items-center space-x-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-medium transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={() => setIsFullscreen(false)}
                className="flex items-center space-x-1.5 px-3 py-1.5 bg-slate-800 hover:bg-rose-950/60 hover:text-rose-200 text-slate-300 rounded-lg text-xs font-medium transition-colors"
                title="Exit Fullscreen (Esc)"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Exit Fullscreen</span>
              </button>
            </div>
          </div>

          {/* Fullscreen Body */}
          <div className="flex-1 w-full h-full min-h-[400px] py-6 relative">
            {renderChart(true)}
          </div>

          {/* Fullscreen Footer */}
          {activeResult && (
            <div className="pt-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
              <span>{activeResult.rowCount.toLocaleString()} total rows</span>
              {activeResult.executionTimeMs !== undefined && (
                <span>Query execution: {activeResult.executionTimeMs}ms</span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Edit Widget Title Modal */}
      {isEditingTitleModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={e => {
            e.stopPropagation();
            setEditTitleInput(widget.title);
            setIsEditingTitleModal(false);
          }}
        >
          <div
            className="bg-slate-900 border border-slate-700 rounded-xl p-5 max-w-md w-full shadow-2xl space-y-4 animate-in zoom-in-95 duration-150"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center space-x-2">
                <Edit3 className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-white">Edit Widget Title</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditTitleInput(widget.title);
                  setIsEditingTitleModal(false);
                }}
                className="p-1 text-slate-400 hover:text-white rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">Widget Title</label>
              <input
                type="text"
                value={editTitleInput}
                onChange={e => setEditTitleInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    const trimmed = editTitleInput.trim();
                    if (trimmed) {
                      onUpdateTitle?.(widget.id, trimmed);
                      setIsEditingTitleModal(false);
                    }
                  }
                  if (e.key === 'Escape') {
                    setEditTitleInput(widget.title);
                    setIsEditingTitleModal(false);
                  }
                }}
                autoFocus
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 font-medium"
                placeholder="Enter widget title..."
              />
            </div>

            <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setEditTitleInput(widget.title);
                  setIsEditingTitleModal(false);
                }}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const trimmed = editTitleInput.trim();
                  if (trimmed) {
                    onUpdateTitle?.(widget.id, trimmed);
                    setIsEditingTitleModal(false);
                  }
                }}
                disabled={!editTitleInput.trim()}
                className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg text-xs font-medium transition-colors shadow-lg shadow-emerald-950"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Widget Type Modal */}
      {isChangeTypeModalOpen && (
        <ChangeWidgetTypeModal
          isOpen={isChangeTypeModalOpen}
          widget={widget}
          result={activeResult}
          onClose={() => setIsChangeTypeModalOpen(false)}
          onChangeType={(targetType, adaptedConfig) => {
            onChangeWidgetType?.(widget.id, targetType, adaptedConfig);
          }}
          onOpenConfigure={onConfigureWidget ? () => onConfigureWidget(widget) : undefined}
        />
      )}
    </>
  );
};
