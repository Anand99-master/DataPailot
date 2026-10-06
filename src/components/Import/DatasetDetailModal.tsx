import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  FileSpreadsheet,
  FileText,
  FileCode,
  Download,
  Trash2,
  Edit2,
  Check,
  BarChart2,
  Eye,
  Sparkles,
  Info,
  Wand2,
  ChevronDown
} from 'lucide-react';
import { ImportedDataset, ExportFormat } from '../../types/import';
import { ImportApiClient } from '../../services/importApi';
import { ConfirmDialog } from '../common/ConfirmDialog';

interface DatasetDetailModalProps {
  dataset: ImportedDataset | null;
  isOpen: boolean;
  onClose: () => void;
  onDatasetDeleted: (datasetId: string) => void;
  onDatasetRenamed: (dataset: ImportedDataset) => void;
  onAnalyzeDataset?: (dataset: ImportedDataset) => void;
  onCleanDataset?: (dataset: ImportedDataset) => void;
}

export const DatasetDetailModal: React.FC<DatasetDetailModalProps> = ({
  dataset,
  isOpen,
  onClose,
  onDatasetDeleted,
  onDatasetRenamed,
  onAnalyzeDataset,
  onCleanDataset
}) => {
  const [activeTab, setActiveTab] = useState<'preview' | 'profile'>('preview');
  const [isEditingName, setIsEditingName] = useState(false);
  const [editedName, setEditedName] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isConfirmDeleteOpen, setIsConfirmDeleteOpen] = useState(false);

  const exportMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isExportOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setIsExportOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isExportOpen]);

  if (!isOpen || !dataset) return null;

  const handleStartRename = () => {
    setEditedName(dataset.name);
    setIsEditingName(true);
  };

  const handleSaveRename = async () => {
    if (!editedName.trim() || editedName === dataset.name) {
      setIsEditingName(false);
      return;
    }
    try {
      const updated = await ImportApiClient.renameDataset(dataset.datasetId, editedName.trim());
      onDatasetRenamed(updated);
      setIsEditingName(false);
    } catch (err: any) {
      alert(err.message || 'Failed to rename dataset');
    }
  };

  const handleDelete = () => {
    setIsConfirmDeleteOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (isDeleting) return;
    setIsDeleting(true);
    try {
      await ImportApiClient.removeDataset(dataset.datasetId);
      onDatasetDeleted(dataset.datasetId);
      setIsConfirmDeleteOpen(false);
      onClose();
    } catch (err: any) {
      alert(err.message || 'Failed to delete dataset');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExport = async (format: ExportFormat) => {
    setIsExporting(true);
    try {
      await ImportApiClient.exportDataset(dataset.datasetId, format);
    } catch (err: any) {
      alert(err.message || 'Export failed');
    } finally {
      setIsExporting(false);
    }
  };

  const getFormatIcon = () => {
    switch (dataset.fileType) {
      case 'CSV':
        return <FileText className="w-5 h-5 text-emerald-400" />;
      case 'XLSX':
        return <FileSpreadsheet className="w-5 h-5 text-green-400" />;
      case 'JSON':
        return <FileCode className="w-5 h-5 text-amber-400" />;
    }
  };

  return (
    <div
      id="modal-dataset-details"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4 overflow-y-auto"
    >
      <div className="bg-slate-900 border border-slate-700/80 rounded-xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden text-slate-200">
        {/* Header */}
        <div className="px-6 py-3.5 border-b border-slate-800 flex items-center justify-between bg-slate-900/90 gap-4 flex-wrap">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-slate-800 border border-slate-700/80 flex items-center justify-center flex-shrink-0">
              {getFormatIcon()}
            </div>
            <div className="min-w-0">
              {isEditingName ? (
                <div className="flex items-center space-x-2">
                  <input
                    type="text"
                    value={editedName}
                    onChange={e => setEditedName(e.target.value)}
                    className="px-2 py-0.5 text-sm bg-slate-950 border border-emerald-500 rounded text-white font-medium focus:outline-hidden"
                    autoFocus
                  />
                  <button
                    onClick={handleSaveRename}
                    className="p-1 rounded bg-emerald-600 text-white hover:bg-emerald-500"
                    title="Save name"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setIsEditingName(false)}
                    className="p-1 rounded bg-slate-800 text-slate-400 hover:text-white"
                    title="Cancel edit"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center space-x-2">
                  <h3 className="font-semibold text-base text-white truncate">{dataset.name}</h3>
                  <button
                    onClick={handleStartRename}
                    className="text-slate-500 hover:text-slate-300 p-0.5"
                    title="Rename dataset"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Compact Metadata Chips */}
              <div className="flex items-center flex-wrap gap-1.5 mt-1 text-xs">
                <span className="text-[11px] font-mono text-slate-400 mr-0.5">
                  table: <strong className="text-slate-200 font-semibold">{dataset.tableName}</strong>
                </span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  {dataset.fileType}
                </span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono text-slate-300 bg-slate-800 border border-slate-700/60">
                  {dataset.rowCount.toLocaleString()} Rows
                </span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono text-slate-300 bg-slate-800 border border-slate-700/60">
                  {dataset.columns.length} Columns
                </span>
              </div>
            </div>
          </div>

          {/* Action Hierarchy: Primary > Secondary Export ▾ > Destructive Delete */}
          <div className="flex items-center space-x-2 flex-shrink-0">
            {/* Primary Action 1: Clean & Transform */}
            {onCleanDataset && (
              <button
                type="button"
                onClick={() => {
                  onCleanDataset(dataset);
                  onClose();
                }}
                className="px-3 py-1.5 text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white rounded-lg flex items-center gap-1.5 shadow-xs transition-colors focus:outline-hidden focus:ring-2 focus:ring-cyan-500/50"
                title="Open Data Cleaning Workspace"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>Clean &amp; Transform</span>
              </button>
            )}

            {/* Primary Action 2: Analyze */}
            {onAnalyzeDataset && (
              <button
                type="button"
                onClick={() => {
                  onAnalyzeDataset(dataset);
                  onClose();
                }}
                className="px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg flex items-center gap-1.5 shadow-xs transition-colors focus:outline-hidden focus:ring-2 focus:ring-emerald-500/50"
                title="Analyze dataset in Studio"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Analyze</span>
              </button>
            )}

            {/* Secondary Action: Export ▾ Dropdown Menu */}
            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                onClick={() => setIsExportOpen(prev => !prev)}
                disabled={isExporting}
                className="px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 flex items-center gap-1.5 shadow-xs transition-colors focus:outline-hidden focus:ring-2 focus:ring-slate-500/50 disabled:opacity-50"
                aria-haspopup="true"
                aria-expanded={isExportOpen}
              >
                <Download className="w-3.5 h-3.5 text-slate-400" />
                <span>Export</span>
                <ChevronDown className={`w-3 h-3 text-slate-400 transition-transform duration-150 ${isExportOpen ? 'rotate-180' : ''}`} />
              </button>

              {isExportOpen && (
                <div className="absolute right-0 mt-1.5 w-36 bg-slate-900 border border-slate-700 rounded-lg shadow-xl z-30 py-1 text-xs animate-in fade-in duration-100">
                  <button
                    type="button"
                    onClick={() => {
                      handleExport('csv');
                      setIsExportOpen(false);
                    }}
                    disabled={isExporting}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-800 text-slate-200 transition-colors flex items-center justify-between"
                  >
                    <span>CSV Format</span>
                    <span className="text-[10px] text-slate-500 font-mono">.csv</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleExport('xlsx');
                      setIsExportOpen(false);
                    }}
                    disabled={isExporting}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-800 text-slate-200 transition-colors flex items-center justify-between"
                  >
                    <span>Excel Workbook</span>
                    <span className="text-[10px] text-slate-500 font-mono">.xlsx</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleExport('json');
                      setIsExportOpen(false);
                    }}
                    disabled={isExporting}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-800 text-slate-200 transition-colors flex items-center justify-between"
                  >
                    <span>JSON Document</span>
                    <span className="text-[10px] text-slate-500 font-mono">.json</span>
                  </button>
                </div>
              )}
            </div>

            {/* Destructive Action: Delete (subtle, discoverable) */}
            <button
              type="button"
              onClick={handleDelete}
              disabled={isDeleting}
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-950/30 border border-transparent hover:border-rose-900/40 transition-colors focus:outline-hidden focus:ring-2 focus:ring-rose-500/50"
              title="Delete dataset"
              aria-label="Delete dataset"
            >
              <Trash2 className="w-4 h-4" />
            </button>

            {/* Close Modal */}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors focus:outline-hidden focus:ring-2 focus:ring-slate-500/50"
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="px-6 pt-2.5 border-b border-slate-800 flex items-center space-x-6 bg-slate-900/50">
          <button
            type="button"
            onClick={() => setActiveTab('preview')}
            className={`pb-2.5 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition-all ${
              activeTab === 'preview'
                ? 'border-emerald-500 text-emerald-400'
                : 'border-transparent text-slate-400 hover:text-slate-200 hover:border-slate-700'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Data Preview ({dataset.previewRows?.length || 0} Rows)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className={`pb-2.5 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition-all ${
              activeTab === 'profile'
                ? 'border-emerald-500 text-emerald-400'
                : 'border-transparent text-slate-400 hover:text-slate-200 hover:border-slate-700'
            }`}
          >
            <BarChart2 className="w-3.5 h-3.5" />
            <span>Data Profile &amp; Statistics</span>
          </button>
        </div>

        {/* Modal Content */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === 'preview' && (
            <div className="border border-slate-800 rounded-lg overflow-hidden bg-slate-950 shadow-inner">
              <div className="max-h-[55vh] overflow-x-auto overflow-y-auto">
                <table className="w-full text-left text-xs border-collapse font-mono">
                  <thead className="bg-slate-900/95 text-slate-400 sticky top-0 border-b border-slate-800 z-10">
                    <tr>
                      <th className="px-3 py-2 text-[10px] uppercase font-semibold text-slate-500 w-10 text-center select-none bg-slate-900">#</th>
                      {dataset.columns.map(col => (
                        <th key={col.name} className="px-3 py-2 text-[11px] font-semibold text-slate-200 whitespace-nowrap bg-slate-900">
                          <div className="flex items-center space-x-1.5">
                            <span>{col.name}</span>
                            <span className="text-[9px] px-1 py-0.2 rounded bg-slate-800 text-slate-400 border border-slate-700/60 font-normal">
                              {col.dataType}
                            </span>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-300">
                    {dataset.previewRows?.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-800/40 transition-colors">
                        <td className="px-3 py-1.5 text-[10px] font-mono text-slate-500 text-center select-none">{idx + 1}</td>
                        {dataset.columns.map(col => {
                          const val = row[col.name];
                          const isNull = val === null || val === undefined;
                          return (
                            <td key={col.name} className="px-3 py-1.5 whitespace-nowrap text-xs font-mono">
                              {isNull ? (
                                <span className="px-1 py-0.2 text-[10px] font-mono text-amber-400/80 bg-amber-950/30 border border-amber-800/40 rounded italic">
                                  null
                                </span>
                              ) : typeof val === 'boolean' ? (
                                <span className={`font-semibold ${val ? 'text-emerald-400' : 'text-rose-400'}`}>
                                  {String(val)}
                                </span>
                              ) : (
                                <span>{String(val)}</span>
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
          )}

          {activeTab === 'profile' && dataset.profile && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {Object.values(dataset.profile.columns).map(cp => (
                  <div
                    key={cp.columnName}
                    className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 hover:border-slate-700/80 flex flex-col justify-between transition-colors shadow-xs"
                  >
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold text-white truncate max-w-[160px]" title={cp.columnName}>
                          {cp.columnName}
                        </span>
                        <span className="px-1.5 py-0.5 text-[10px] font-mono font-medium rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                          {cp.dataType}
                        </span>
                      </div>

                      <div className="space-y-1.5 text-xs text-slate-300 font-mono">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Nulls:</span>
                          <span className={cp.nullCount > 0 ? 'text-amber-400 font-semibold' : 'text-slate-400'}>
                            {cp.nullCount} ({cp.nullPercentage}%)
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Distinct Values:</span>
                          <span>{cp.uniqueCount} ({cp.uniquePercentage}%)</span>
                        </div>

                        {cp.min !== undefined && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Min:</span>
                            <span className="truncate max-w-[120px]">{String(cp.min)}</span>
                          </div>
                        )}
                        {cp.max !== undefined && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Max:</span>
                            <span className="truncate max-w-[120px]">{String(cp.max)}</span>
                          </div>
                        )}
                        {cp.average !== undefined && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Average:</span>
                            <span>{cp.average}</span>
                          </div>
                        )}
                        {cp.median !== undefined && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Median:</span>
                            <span>{cp.median}</span>
                          </div>
                        )}
                        {cp.standardDeviation !== undefined && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Std Dev:</span>
                            <span>{cp.standardDeviation}</span>
                          </div>
                        )}
                        {cp.shortestLength !== undefined && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Length (min / max):</span>
                            <span>{cp.shortestLength} / {cp.longestLength}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {cp.sampleValues && cp.sampleValues.length > 0 && (
                      <div className="mt-3 pt-2 border-t border-slate-800 text-[11px] text-slate-400">
                        <span className="text-slate-500">Samples: </span>
                        <span className="truncate font-mono">{cp.sampleValues.slice(0, 3).map(String).join(', ')}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Security Note Strip */}
        <div className="px-6 py-2.5 border-t border-slate-800 flex items-center justify-between bg-slate-950/80 text-xs text-slate-500">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400/90">
            <Info className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
            <span>Exports feature automatic CSV/Excel formula injection sanitization</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium rounded-lg border border-slate-700 transition-colors focus:outline-hidden focus:ring-2 focus:ring-slate-500/50"
          >
            Close
          </button>
        </div>
      </div>

      {/* Delete Dataset Confirmation Dialog */}
      <ConfirmDialog
        isOpen={isConfirmDeleteOpen}
        title="Delete Dataset"
        message={`Are you sure you want to delete dataset '${dataset.name}'? This will remove its table and profile.`}
        confirmText="Delete Dataset"
        cancelText="Cancel"
        confirmVariant="danger"
        icon={<Trash2 className="w-4 h-4 text-rose-400" />}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!isDeleting) {
            setIsConfirmDeleteOpen(false);
          }
        }}
      />
    </div>
  );
};
