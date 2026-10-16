import React, { useState, useRef, useEffect } from 'react';
import {
  Upload,
  FileSpreadsheet,
  FileText,
  FileCode,
  CheckCircle2,
  AlertCircle,
  X,
  Layers,
  ArrowRight,
  Eye,
  BarChart2,
  Table as TableIcon,
  RefreshCw,
  Sparkles,
  Download,
  Info,
  CheckSquare,
  Square,
  AlertTriangle,
  RotateCcw,
  StopCircle,
  Database
} from 'lucide-react';
import {
  FileType,
  ImportStatus,
  ImportValidationResult,
  ImportedDataset,
  DataProfile,
  ColumnMetadata,
  BatchImportResult,
  BatchSheetResult
} from '../../types/import';
import { ImportApiClient } from '../../services/importApi';

interface DataImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportSuccess: (dataset: ImportedDataset, navigateTo?: 'analysis' | 'visualization' | 'sql' | 'dashboard') => void;
  existingDatasets?: ImportedDataset[];
}

export const DataImportModal: React.FC<DataImportModalProps> = ({
  isOpen,
  onClose,
  onImportSuccess,
  existingDatasets = []
}) => {
  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [status, setStatus] = useState<ImportStatus>('idle');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [validationResult, setValidationResult] = useState<ImportValidationResult | null>(null);
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [datasetName, setDatasetName] = useState<string>('');
  const [hasManuallyEditedName, setHasManuallyEditedName] = useState<boolean>(false);
  
  // Import All Worksheets state
  const [importAllWorksheets, setImportAllWorksheets] = useState<boolean>(false);
  const [selectedWorksheets, setSelectedWorksheets] = useState<string[]>([]);
  const [batchImportResult, setBatchImportResult] = useState<BatchImportResult | null>(null);
  const [importProgressSteps, setImportProgressSteps] = useState<{
    label: string;
    status: 'pending' | 'in_progress' | 'completed' | 'failed' | 'skipped';
  }[]>([]);
  const [retryingSheet, setRetryingSheet] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'preview' | 'profile'>('preview');
  const [importedDataset, setImportedDataset] = useState<ImportedDataset | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Sync existing dataset names for collision avoidance
  const getExistingNames = (): string[] => {
    return existingDatasets.map(d => d.name);
  };

  if (!isOpen) return null;

  const resetState = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setSelectedFile(null);
    setStatus('idle');
    setStatusMessage('');
    setValidationResult(null);
    setSelectedSheet('');
    setDatasetName('');
    setHasManuallyEditedName(false);
    setImportAllWorksheets(false);
    setSelectedWorksheets([]);
    setBatchImportResult(null);
    setImportProgressSteps([]);
    setRetryingSheet(null);
    setImportedDataset(null);
    setErrorMessage(null);
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processSelectedFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processSelectedFile(e.target.files[0]);
    }
  };

  const processSelectedFile = async (
    file: File,
    sheetOverride?: string,
    preserveManualName: boolean = false
  ) => {
    setSelectedFile(file);
    setErrorMessage(null);
    setStatus('validating');
    setStatusMessage('Validating file format and parsing preview...');

    try {
      const result = await ImportApiClient.validateAndPreview(file, {
        selectedSheet: sheetOverride
      });

      setValidationResult(result);

      const existingNames = getExistingNames();

      if (result.sheets && result.sheets.length > 0) {
        const activeSheet = sheetOverride || result.selectedSheet || result.sheets[0];
        setSelectedSheet(activeSheet);
        
        // Default checklist selection to all detected worksheets
        if (!sheetOverride) {
          setSelectedWorksheets([...result.sheets]);
        }

        // Automatic dataset name from worksheet when user has not manually edited
        if (!preserveManualName && !hasManuallyEditedName) {
          const cleanSheetName = ImportApiClient.sanitizeDatasetName(activeSheet);
          const uniqueName = ImportApiClient.getCollisionFreeDatasetName(cleanSheetName, existingNames);
          setDatasetName(uniqueName);
        }
      } else {
        // Non-Excel (CSV, JSON)
        if (!preserveManualName && !hasManuallyEditedName) {
          const baseName = result.fileName.replace(/\.[^/.]+$/, '');
          const cleanName = ImportApiClient.sanitizeDatasetName(baseName);
          const uniqueName = ImportApiClient.getCollisionFreeDatasetName(cleanName, existingNames);
          setDatasetName(uniqueName);
        }
      }

      setStatus('idle');
      setStatusMessage('');
    } catch (err: any) {
      setStatus('failed');
      setErrorMessage(err.message || 'Validation failed.');
    }
  };

  /**
   * Handles worksheet change in single-sheet import mode
   * Automatically updates dataset name ONLY if user has not manually edited it
   */
  const handleSheetChange = (sheet: string) => {
    setSelectedSheet(sheet);

    if (!hasManuallyEditedName) {
      const existingNames = getExistingNames();
      const cleanSheetName = ImportApiClient.sanitizeDatasetName(sheet);
      const uniqueName = ImportApiClient.getCollisionFreeDatasetName(cleanSheetName, existingNames);
      setDatasetName(uniqueName);
    }

    if (selectedFile) {
      processSelectedFile(selectedFile, sheet, true);
    }
  };

  /**
   * Toggles worksheet selection in Import All checklist
   */
  const handleToggleWorksheet = (sheet: string) => {
    setSelectedWorksheets(prev =>
      prev.includes(sheet) ? prev.filter(s => s !== sheet) : [...prev, sheet]
    );
  };

  const handleSelectAllWorksheets = () => {
    if (validationResult?.sheets) {
      setSelectedWorksheets([...validationResult.sheets]);
    }
  };

  const handleDeselectAllWorksheets = () => {
    setSelectedWorksheets([]);
  };

  /**
   * Cancels ongoing import
   */
  const handleCancelImport = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setStatus('idle');
    setStatusMessage('Import cancelled by user.');
    setErrorMessage('Import was cancelled before completion.');
  };

  /**
   * Single sheet confirmation
   */
  const handleConfirmSingleImport = async () => {
    if (!selectedFile || !validationResult) return;

    setStatus('processing');
    setStatusMessage('Ingesting dataset, generating analytical profile, and registering in Unified Data Layer...');
    setErrorMessage(null);

    try {
      const effectiveName = datasetName.trim()
        ? ImportApiClient.sanitizeDatasetName(datasetName.trim())
        : (selectedSheet || selectedFile.name);

      const dataset = await ImportApiClient.confirmImport({
        fileName: selectedFile.name,
        datasetName: effectiveName,
        fileType: validationResult.fileType,
        file: selectedFile,
        selectedSheet: selectedSheet || undefined
      });

      setImportedDataset(dataset);
      setStatus('ready');
      setStatusMessage('Dataset successfully imported and ready for analysis!');
      onImportSuccess(dataset);
    } catch (err: any) {
      setStatus('failed');
      setErrorMessage(err.message || 'Failed to import dataset.');
    }
  };

  /**
   * Batch Import All Worksheets confirmation with progress & cancellation
   */
  const handleConfirmImportAll = async () => {
    if (!selectedFile || !validationResult || !validationResult.sheets) return;
    if (selectedWorksheets.length === 0) {
      setErrorMessage('Please select at least one worksheet to import.');
      return;
    }

    setStatus('processing');
    setErrorMessage(null);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    const initialSteps = [
      { label: 'Reading workbook', status: 'completed' as const },
      { label: 'Validating worksheets', status: 'completed' as const },
      ...selectedWorksheets.map(s => ({
        label: `Importing ${s}`,
        status: 'pending' as const
      })),
      { label: 'Completed', status: 'pending' as const }
    ];
    setImportProgressSteps(initialSteps);

    const results: BatchSheetResult[] = [];
    const successfulDatasets: ImportedDataset[] = [];
    const allSheets = validationResult.sheets;

    try {
      for (let idx = 0; idx < selectedWorksheets.length; idx++) {
        if (abortController.signal.aborted) {
          break;
        }

        const sheetName = selectedWorksheets[idx];
        const stepIndex = idx + 2; // offset by 2 initial steps

        // Update step status to in_progress
        setImportProgressSteps(prev =>
          prev.map((step, i) =>
            i === stepIndex ? { ...step, status: 'in_progress' } : step
          )
        );
        setStatusMessage(`Importing worksheet "${sheetName}" (${idx + 1} of ${selectedWorksheets.length})...`);

        try {
          const cleanName = ImportApiClient.sanitizeDatasetName(sheetName);
          const dataset = await ImportApiClient.confirmImport({
            fileName: selectedFile.name,
            datasetName: cleanName,
            fileType: 'XLSX',
            file: selectedFile,
            selectedSheet: sheetName
          });

          successfulDatasets.push(dataset);
          results.push({
            sheetName,
            datasetName: dataset.name,
            status: 'success',
            datasetId: dataset.datasetId,
            tableName: dataset.tableName,
            rowCount: dataset.rowCount,
            columnCount: dataset.columns.length,
            dataset
          });

          setImportProgressSteps(prev =>
            prev.map((step, i) =>
              i === stepIndex ? { ...step, status: 'completed' } : step
            )
          );
        } catch (sheetErr: any) {
          const errMsg = sheetErr.message || 'Failed to parse worksheet';
          const isSkipped = errMsg.toLowerCase().includes('empty') || errMsg.toLowerCase().includes('0 data rows');

          results.push({
            sheetName,
            datasetName: sheetName,
            status: isSkipped ? 'skipped' : 'failed',
            reason: isSkipped ? errMsg : undefined,
            error: !isSkipped ? errMsg : undefined
          });

          setImportProgressSteps(prev =>
            prev.map((step, i) =>
              i === stepIndex ? { ...step, status: isSkipped ? 'skipped' : 'failed' } : step
            )
          );
        }
      }

      if (abortController.signal.aborted) {
        setStatus('idle');
        setStatusMessage('Import was cancelled by user.');
        return;
      }

      // Mark final step completed
      setImportProgressSteps(prev =>
        prev.map(step => (step.label === 'Completed' ? { ...step, status: 'completed' } : step))
      );

      const totalImported = successfulDatasets.length;
      const totalFailed = results.filter(r => r.status === 'failed').length;
      const totalSkipped = results.filter(r => r.status === 'skipped').length;
      const summary = `${totalImported} of ${selectedWorksheets.length} worksheets imported successfully.${
        totalFailed > 0 ? ` (${totalFailed} failed)` : ''
      }${totalSkipped > 0 ? ` (${totalSkipped} skipped)` : ''}`;

      const batchResult: BatchImportResult = {
        success: totalImported > 0,
        totalDetected: allSheets.length,
        totalProcessed: selectedWorksheets.length,
        totalImported,
        totalFailed,
        totalSkipped,
        results,
        datasets: successfulDatasets,
        summary
      };

      setBatchImportResult(batchResult);
      setStatus('ready');
      setStatusMessage(summary);

      if (successfulDatasets.length > 0) {
        setImportedDataset(successfulDatasets[0]);
        onImportSuccess(successfulDatasets[0]);
      }
    } catch (globalErr: any) {
      setStatus('failed');
      setErrorMessage(globalErr.message || 'Batch import failed.');
    } finally {
      abortControllerRef.current = null;
    }
  };

  /**
   * Retries importing a single failed worksheet
   */
  const handleRetryWorksheet = async (sheetName: string) => {
    if (!selectedFile) return;

    setRetryingSheet(sheetName);
    setErrorMessage(null);

    try {
      const cleanName = ImportApiClient.sanitizeDatasetName(sheetName);
      const dataset = await ImportApiClient.confirmImport({
        fileName: selectedFile.name,
        datasetName: cleanName,
        fileType: 'XLSX',
        file: selectedFile,
        selectedSheet: sheetName
      });

      // Update batchImportResult
      setBatchImportResult(prev => {
        if (!prev) return prev;
        const updatedResults = prev.results.map(r => {
          if (r.sheetName === sheetName) {
            return {
              sheetName,
              datasetName: dataset.name,
              status: 'success' as const,
              datasetId: dataset.datasetId,
              tableName: dataset.tableName,
              rowCount: dataset.rowCount,
              columnCount: dataset.columns.length,
              dataset
            };
          }
          return r;
        });

        const imported = updatedResults.filter(r => r.status === 'success').length;
        const failed = updatedResults.filter(r => r.status === 'failed').length;
        const skipped = updatedResults.filter(r => r.status === 'skipped').length;

        return {
          ...prev,
          totalImported: imported,
          totalFailed: failed,
          totalSkipped: skipped,
          results: updatedResults,
          datasets: [...prev.datasets, dataset],
          summary: `${imported} of ${prev.totalProcessed} worksheets imported successfully.`
        };
      });

      onImportSuccess(dataset);
    } catch (err: any) {
      setErrorMessage(`Retry for worksheet "${sheetName}" failed: ${err.message}`);
    } finally {
      setRetryingSheet(null);
    }
  };

  const getFileTypeIcon = (type?: FileType) => {
    switch (type) {
      case 'CSV':
        return <FileText className="w-5 h-5 text-emerald-400" />;
      case 'XLSX':
        return <FileSpreadsheet className="w-5 h-5 text-green-400" />;
      case 'JSON':
        return <FileCode className="w-5 h-5 text-amber-400" />;
      default:
        return <Upload className="w-5 h-5 text-slate-400" />;
    }
  };

  return (
    <div
      id="modal-data-import"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4 overflow-y-auto"
    >
      <div className="bg-slate-900 border border-slate-700/80 rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden text-slate-200 animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/90">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-semibold text-base text-white flex items-center gap-2">
                Import Analytical Data
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded">
                  Unified Data Layer
                </span>
              </h3>
              <p className="text-xs text-slate-400">
                Import CSV, Excel (XLSX), or JSON files for instant analysis, charts, and dashboards
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              resetState();
              onClose();
            }}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Step 3: Success Screen (Single or Batch) */}
          {status === 'ready' ? (
            <div className="space-y-6 animate-in fade-in duration-300">
              {batchImportResult ? (
                /* Batch Import Results */
                <div className="space-y-5">
                  <div className={`p-5 rounded-xl border flex items-start gap-4 ${
                    batchImportResult.totalFailed > 0
                      ? 'bg-amber-950/30 border-amber-500/30'
                      : 'bg-emerald-950/30 border-emerald-500/30'
                  }`}>
                    <div className={`w-10 h-10 rounded-lg border flex items-center justify-center flex-shrink-0 ${
                      batchImportResult.totalFailed > 0
                        ? 'bg-amber-500/20 border-amber-500/40 text-amber-400'
                        : 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                    }`}>
                      {batchImportResult.totalFailed > 0 ? (
                        <AlertTriangle className="w-6 h-6" />
                      ) : (
                        <CheckCircle2 className="w-6 h-6" />
                      )}
                    </div>
                    <div className="flex-1">
                      <h4 className={`text-sm font-semibold ${
                        batchImportResult.totalFailed > 0 ? 'text-amber-300' : 'text-emerald-300'
                      }`}>
                        {batchImportResult.summary}
                      </h4>
                      <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                        Worksheets have been registered as independent datasets in the Unified Data Layer.
                        Each dataset retains its individual columns, data types, statistical profiling, and row counts.
                      </p>

                      <div className="mt-3 flex flex-wrap gap-2 text-xs font-mono">
                        <span className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-slate-300">
                          Detected: <strong className="text-white">{batchImportResult.totalDetected}</strong>
                        </span>
                        <span className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-emerald-400">
                          Imported: <strong>{batchImportResult.totalImported}</strong>
                        </span>
                        {batchImportResult.totalSkipped > 0 && (
                          <span className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-amber-400">
                            Skipped: <strong>{batchImportResult.totalSkipped}</strong>
                          </span>
                        )}
                        {batchImportResult.totalFailed > 0 && (
                          <span className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-rose-400">
                            Failed: <strong>{batchImportResult.totalFailed}</strong>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Detailed Per-Worksheet Status List */}
                  <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-950">
                    <div className="px-4 py-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Worksheet Import Summary ({batchImportResult.results.length})
                      </span>
                    </div>
                    <div className="divide-y divide-slate-850 max-h-64 overflow-y-auto">
                      {batchImportResult.results.map((r, i) => (
                        <div key={i} className="p-3.5 flex items-center justify-between gap-4 text-xs">
                          <div className="flex items-center space-x-3 min-w-0">
                            <div className="shrink-0">
                              {r.status === 'success' && (
                                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                              )}
                              {r.status === 'skipped' && (
                                <AlertCircle className="w-4 h-4 text-amber-400" />
                              )}
                              {r.status === 'failed' && (
                                <X className="w-4 h-4 text-rose-400" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-white truncate flex items-center gap-2">
                                <span>{r.datasetName}</span>
                                {r.tableName && (
                                  <span className="text-[10px] text-slate-500 font-mono">({r.tableName})</span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                {r.status === 'success' && (
                                  <span>
                                    {r.rowCount?.toLocaleString()} rows • {r.columnCount} columns
                                  </span>
                                )}
                                {r.status === 'skipped' && (
                                  <span className="text-amber-400/90">{r.reason || 'Skipped empty worksheet'}</span>
                                )}
                                {r.status === 'failed' && (
                                  <span className="text-rose-400/90">{r.error || 'Failed to import'}</span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center space-x-2 shrink-0">
                            {r.status === 'success' && (
                              <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium text-[11px]">
                                Ready
                              </span>
                            )}
                            {r.status === 'skipped' && (
                              <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 font-medium text-[11px]">
                                Skipped
                              </span>
                            )}
                            {r.status === 'failed' && (
                              <button
                                onClick={() => handleRetryWorksheet(r.sheetName)}
                                disabled={retryingSheet === r.sheetName}
                                className="px-2.5 py-1 rounded bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 font-medium text-[11px] flex items-center gap-1 transition-colors disabled:opacity-50"
                              >
                                {retryingSheet === r.sheetName ? (
                                  <RefreshCw className="w-3 h-3 animate-spin" />
                                ) : (
                                  <RotateCcw className="w-3 h-3" />
                                )}
                                <span>Retry</span>
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : importedDataset ? (
                /* Single Dataset Result */
                <div className="p-5 rounded-xl bg-emerald-950/30 border border-emerald-500/30 flex items-start gap-4">
                  <div className="w-10 h-10 rounded-lg bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 flex-shrink-0">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div className="flex-1">
                    <h4 className="text-sm font-semibold text-emerald-300">
                      Dataset Successfully Imported!
                    </h4>
                    <p className="text-xs text-emerald-200/80 mt-1 leading-relaxed">
                      <strong>{importedDataset.name}</strong> is now registered in the Unified Data Layer.
                      You can execute SQL queries, build visualizations, create dashboards, and inspect data quality with the same workflows used for SQL database tables.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2 text-xs font-mono">
                      <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300">
                        Table: <strong className="text-white">{importedDataset.tableName}</strong>
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300">
                        Format: <strong className="text-emerald-400">{importedDataset.fileType}</strong>
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300">
                        Rows: <strong className="text-white">{importedDataset.rowCount.toLocaleString()}</strong>
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300">
                        Columns: <strong className="text-white">{importedDataset.columns.length}</strong>
                      </span>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Action Destinations */}
              <div className="space-y-3">
                <h5 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  What would you like to do next?
                </h5>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <button
                    id="btn-goto-analysis"
                    onClick={() => {
                      if (importedDataset) onImportSuccess(importedDataset, 'analysis');
                      onClose();
                    }}
                    className="p-4 rounded-xl bg-slate-800/80 border border-slate-700 hover:border-emerald-500/50 hover:bg-slate-800 text-left transition-all group"
                  >
                    <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center mb-2.5 group-hover:scale-105 transition-transform">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div className="text-xs font-semibold text-white group-hover:text-emerald-300">
                      Analysis Studio
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Run filters, aggregations, cohort &amp; retention analysis
                    </p>
                  </button>

                  <button
                    id="btn-goto-visualization"
                    onClick={() => {
                      if (importedDataset) onImportSuccess(importedDataset, 'visualization');
                      onClose();
                    }}
                    className="p-4 rounded-xl bg-slate-800/80 border border-slate-700 hover:border-emerald-500/50 hover:bg-slate-800 text-left transition-all group"
                  >
                    <div className="w-8 h-8 rounded-lg bg-indigo-500/10 text-indigo-400 flex items-center justify-center mb-2.5 group-hover:scale-105 transition-transform">
                      <BarChart2 className="w-4 h-4" />
                    </div>
                    <div className="text-xs font-semibold text-white group-hover:text-indigo-300">
                      Create Visualization
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Build bar, line, pie, scatter charts and KPI metrics
                    </p>
                  </button>

                  <button
                    id="btn-goto-sql"
                    onClick={() => {
                      if (importedDataset) onImportSuccess(importedDataset, 'sql');
                      onClose();
                    }}
                    className="p-4 rounded-xl bg-slate-800/80 border border-slate-700 hover:border-emerald-500/50 hover:bg-slate-800 text-left transition-all group"
                  >
                    <div className="w-8 h-8 rounded-lg bg-sky-500/10 text-sky-400 flex items-center justify-center mb-2.5 group-hover:scale-105 transition-transform">
                      <FileCode className="w-4 h-4" />
                    </div>
                    <div className="text-xs font-semibold text-white group-hover:text-sky-300">
                      SQL Editor
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Execute analytical SQL queries with SQLite dialect
                    </p>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Step 1: File Drop Zone */}
              {!validationResult ? (
                <div
                  onDragEnter={handleDrag}
                  onDragLeave={handleDrag}
                  onDragOver={handleDrag}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all ${
                    dragActive
                      ? 'border-emerald-400 bg-emerald-950/20'
                      : 'border-slate-700 hover:border-slate-500 bg-slate-950/40 hover:bg-slate-800/30'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,.xlsx,.xls,.json,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    onChange={handleFileChange}
                    className="hidden"
                  />

                  <div className="w-14 h-14 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center mx-auto mb-3 shadow-inner text-emerald-400">
                    <Upload className="w-7 h-7" />
                  </div>

                  <h4 className="text-sm font-semibold text-slate-200 mb-1">
                    Drag and drop your dataset file here, or click to browse
                  </h4>
                  <p className="text-xs text-slate-400 max-w-md mx-auto mb-4">
                    Supports <strong>CSV</strong> (auto-detects delimiters), <strong>Excel (.xlsx, .xls)</strong> with automatic worksheet naming and batch import, and <strong>JSON</strong> (tabular object arrays). Maximum file size: 150MB.
                  </p>

                  <div className="flex items-center justify-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-[11px] font-mono text-emerald-300 border border-slate-700">
                      .csv
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-[11px] font-mono text-green-300 border border-slate-700">
                      .xlsx / .xls
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-[11px] font-mono text-amber-300 border border-slate-700">
                      .json
                    </span>
                  </div>
                </div>
              ) : (
                /* Step 2: Selected File Info and Configuration */
                <div className="space-y-5">
                  <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="flex items-center space-x-3">
                      <div className="w-10 h-10 rounded-lg bg-slate-900 border border-slate-700 flex items-center justify-center">
                        {getFileTypeIcon(validationResult.fileType)}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-white truncate max-w-xs">
                            {selectedFile?.name}
                          </span>
                          <span className="px-1.5 py-0.2 text-[10px] font-mono rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 uppercase">
                            {validationResult.fileType}
                          </span>
                        </div>
                        <div className="text-xs text-slate-400 font-mono mt-0.5">
                          {(validationResult.fileSize / 1024).toFixed(1)} KB • {validationResult.rowCount?.toLocaleString()} rows • {validationResult.columnCount} columns
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={resetState}
                      className="text-xs text-slate-400 hover:text-rose-400 px-2.5 py-1 rounded hover:bg-slate-800 border border-slate-700 transition-colors"
                    >
                      Choose Different File
                    </button>
                  </div>

                  {/* Excel Specific: Multi-sheet controls */}
                  {validationResult.sheets && validationResult.sheets.length > 0 && (
                    <div className="space-y-3">
                      {/* "Import All Worksheets" Checkbox Toggle */}
                      <div className="p-3.5 rounded-lg bg-slate-800/50 border border-slate-700/80 flex items-center justify-between">
                        <label className="flex items-center gap-2.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            id="checkbox-import-all"
                            checked={importAllWorksheets}
                            onChange={e => setImportAllWorksheets(e.target.checked)}
                            className="w-4 h-4 rounded text-emerald-500 bg-slate-900 border-slate-700 focus:ring-emerald-500 cursor-pointer"
                          />
                          <div>
                            <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                              <Layers className="w-3.5 h-3.5 text-emerald-400" />
                              Import All Worksheets
                            </span>
                            <p className="text-[11px] text-slate-400">
                              Import every valid worksheet as an independent dataset in one operation
                            </p>
                          </div>
                        </label>
                        <span className="text-xs font-mono px-2 py-0.5 bg-slate-900 rounded text-slate-300 border border-slate-800">
                          {validationResult.sheets.length} detected
                        </span>
                      </div>

                      {/* Mode A: Import All Worksheets Checklist */}
                      {importAllWorksheets ? (
                        <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-3">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold uppercase tracking-wider text-slate-400">
                              Select Worksheets to Import ({selectedWorksheets.length} of {validationResult.sheets.length} selected)
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={handleSelectAllWorksheets}
                                className="text-[11px] text-emerald-400 hover:underline"
                              >
                                Select All
                              </button>
                              <span className="text-slate-600">•</span>
                              <button
                                type="button"
                                onClick={handleDeselectAllWorksheets}
                                className="text-[11px] text-slate-400 hover:underline"
                              >
                                Deselect All
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                            {validationResult.sheets.map(sheet => {
                              const isChecked = selectedWorksheets.includes(sheet);
                              return (
                                <label
                                  key={sheet}
                                  className={`flex items-center justify-between p-2.5 rounded-lg border cursor-pointer transition-all ${
                                    isChecked
                                      ? 'bg-emerald-950/20 border-emerald-500/40 text-emerald-200'
                                      : 'bg-slate-900/50 border-slate-800 text-slate-400 hover:border-slate-700'
                                  }`}
                                >
                                  <div className="flex items-center space-x-2.5 truncate">
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={() => handleToggleWorksheet(sheet)}
                                      className="w-3.5 h-3.5 rounded text-emerald-500 bg-slate-900 border-slate-700 focus:ring-emerald-500 cursor-pointer"
                                    />
                                    <FileSpreadsheet className={`w-3.5 h-3.5 shrink-0 ${isChecked ? 'text-emerald-400' : 'text-slate-500'}`} />
                                    <span className="text-xs font-medium truncate">{sheet}</span>
                                  </div>
                                  <span className="text-[10px] font-mono text-slate-500 shrink-0 ml-2">
                                    {isChecked ? 'will import' : 'skipped'}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      ) : (
                        /* Mode B: Single Worksheet Selector */
                        <div className="p-3.5 rounded-lg bg-slate-800/40 border border-slate-700/60 flex items-center justify-between gap-4">
                          <div className="flex items-center gap-2 text-xs text-slate-300">
                            <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                            <span>Select Worksheet to Import:</span>
                          </div>
                          <select
                            id="select-worksheet"
                            value={selectedSheet}
                            onChange={e => handleSheetChange(e.target.value)}
                            className="px-2.5 py-1 text-xs bg-slate-900 border border-slate-700 rounded text-slate-200 font-medium focus:outline-hidden focus:border-emerald-500"
                          >
                            {validationResult.sheets.map(s => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Dataset Name Input (Disabled/Hidden in Import All Worksheets mode) */}
                  {!importAllWorksheets && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                            Dataset Name in Workspace
                          </label>
                          {hasManuallyEditedName && (
                            <span className="text-[10px] text-amber-400 font-mono">Custom name</span>
                          )}
                        </div>
                        <input
                          id="input-dataset-name"
                          type="text"
                          value={datasetName}
                          onChange={e => {
                            setDatasetName(e.target.value);
                            setHasManuallyEditedName(true);
                          }}
                          placeholder="e.g. customers"
                          className="w-full px-3 py-1.5 text-xs bg-slate-950 border border-slate-700 rounded-lg text-slate-200 placeholder-slate-600 focus:outline-hidden focus:border-emerald-500 font-medium"
                        />
                        <p className="text-[11px] text-slate-500 mt-1">
                          Display name for Analysis Studio, charts, SQL Editor, and Data Quality.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Tabs: Data Preview vs Data Profiling */}
                  <div className="border-b border-slate-800 flex items-center space-x-4">
                    <button
                      onClick={() => setActiveTab('preview')}
                      className={`pb-2 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition-colors ${
                        activeTab === 'preview'
                          ? 'border-emerald-500 text-emerald-400'
                          : 'border-transparent text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Data Preview (First {validationResult.previewRows?.length || 0} Rows)</span>
                    </button>
                    <button
                      onClick={() => setActiveTab('profile')}
                      className={`pb-2 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition-colors ${
                        activeTab === 'profile'
                          ? 'border-emerald-500 text-emerald-400'
                          : 'border-transparent text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <BarChart2 className="w-3.5 h-3.5" />
                      <span>Column Types &amp; Profiling ({validationResult.columns?.length || 0})</span>
                    </button>
                  </div>

                  {/* Preview Tab Content */}
                  {activeTab === 'preview' && (
                    <div className="border border-slate-800 rounded-lg overflow-hidden bg-slate-950">
                      <div className="max-h-60 overflow-x-auto overflow-y-auto">
                        <table className="w-full text-left text-xs border-collapse font-mono">
                          <thead className="bg-slate-900/90 text-slate-400 sticky top-0 border-b border-slate-800 z-10">
                            <tr>
                              <th className="px-3 py-2 text-[10px] uppercase text-slate-500 w-10">#</th>
                              {validationResult.columns?.map(col => (
                                <th key={col.name} className="px-3 py-2 text-[11px] font-medium text-slate-300">
                                  <div className="flex items-center space-x-1.5">
                                    <span>{col.name}</span>
                                    <span className="text-[9px] px-1 rounded bg-slate-800 text-slate-400 font-normal">
                                      {col.dataType}
                                    </span>
                                  </div>
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-850 text-slate-300">
                            {validationResult.previewRows?.map((row, idx) => (
                              <tr key={idx} className="hover:bg-slate-900/50">
                                <td className="px-3 py-1.5 text-[10px] text-slate-600 select-none">
                                  {idx + 1}
                                </td>
                                {validationResult.columns?.map(col => {
                                  const val = row[col.name];
                                  const isNull = val === null || val === undefined;
                                  return (
                                    <td key={col.name} className="px-3 py-1.5 whitespace-nowrap text-xs">
                                      {isNull ? (
                                        <span className="text-[10px] text-amber-500/70 italic">null</span>
                                      ) : typeof val === 'boolean' ? (
                                        <span className={val ? 'text-emerald-400' : 'text-rose-400'}>
                                          {String(val)}
                                        </span>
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
                  )}

                  {/* Profiling Tab Content */}
                  {activeTab === 'profile' && (
                    <div className="border border-slate-800 rounded-lg overflow-hidden bg-slate-950">
                      <div className="max-h-60 overflow-y-auto">
                        <table className="w-full text-left text-xs border-collapse font-mono">
                          <thead className="bg-slate-900/90 text-slate-400 sticky top-0 border-b border-slate-800">
                            <tr>
                              <th className="px-3 py-2 text-[11px]">Column Name</th>
                              <th className="px-3 py-2 text-[11px]">Inferred Type</th>
                              <th className="px-3 py-2 text-[11px]">Null Count</th>
                              <th className="px-3 py-2 text-[11px]">Distinct Samples</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-850 text-slate-300">
                            {validationResult.columns?.map(col => (
                              <tr key={col.name} className="hover:bg-slate-900/50">
                                <td className="px-3 py-2 font-medium text-white">{col.name}</td>
                                <td className="px-3 py-2">
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 text-[10px]">
                                    {col.dataType}
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-slate-400">
                                  {col.nullCount > 0 ? (
                                    <span className="text-amber-400 font-semibold">{col.nullCount} nulls</span>
                                  ) : (
                                    <span className="text-slate-500">0</span>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-slate-400 truncate max-w-xs">
                                  {col.sampleValues && col.sampleValues.length > 0
                                    ? col.sampleValues.slice(0, 3).map(String).join(', ')
                                    : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* Import Progress Display for Large Workbooks / Multi-Sheet Operations */}
          {status === 'processing' && importProgressSteps.length > 0 && (
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-300 flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                  Import Progress
                </span>
                <button
                  type="button"
                  onClick={handleCancelImport}
                  className="px-2 py-0.5 rounded bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[11px] font-medium transition-colors"
                >
                  Cancel Import
                </button>
              </div>

              <div className="space-y-1.5 text-xs font-mono">
                {importProgressSteps.map((step, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    {step.status === 'completed' && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    )}
                    {step.status === 'in_progress' && (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-400 shrink-0" />
                    )}
                    {step.status === 'pending' && (
                      <div className="w-3.5 h-3.5 rounded-full border border-slate-700 shrink-0" />
                    )}
                    {step.status === 'skipped' && (
                      <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                    {step.status === 'failed' && (
                      <X className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    )}
                    <span
                      className={
                        step.status === 'completed'
                          ? 'text-slate-300'
                          : step.status === 'in_progress'
                          ? 'text-emerald-300 font-semibold'
                          : step.status === 'failed'
                          ? 'text-rose-400'
                          : step.status === 'skipped'
                          ? 'text-amber-400'
                          : 'text-slate-600'
                      }
                    >
                      {step.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Status / Error Banner */}
          {errorMessage && (
            <div className="p-3.5 rounded-lg bg-rose-950/40 border border-rose-800/60 text-xs text-rose-300 flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {statusMessage && status !== 'ready' && importProgressSteps.length === 0 && (
            <div className="p-3.5 rounded-lg bg-slate-800/80 border border-slate-700 text-xs text-slate-300 flex items-center gap-2.5">
              <RefreshCw className="w-4 h-4 text-emerald-400 animate-spin flex-shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-slate-800 flex items-center justify-between bg-slate-900/90">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5" />
            <span>Formulas are parsed safely as raw data without execution</span>
          </div>

          <div className="flex items-center space-x-3">
            <button
              onClick={() => {
                resetState();
                onClose();
              }}
              className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded-lg transition-colors"
            >
              {status === 'ready' ? 'Close' : 'Cancel'}
            </button>

            {validationResult && status !== 'ready' && (
              importAllWorksheets ? (
                <button
                  id="btn-confirm-import-all"
                  onClick={handleConfirmImportAll}
                  disabled={status === 'processing' || status === 'validating' || selectedWorksheets.length === 0}
                  className="px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg shadow-sm transition-all disabled:opacity-50 flex items-center gap-1.5"
                >
                  {status === 'processing' ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Importing Worksheets...</span>
                    </>
                  ) : (
                    <>
                      <Layers className="w-3.5 h-3.5" />
                      <span>
                        Import All Worksheets {selectedWorksheets.length > 0 ? `(${selectedWorksheets.length})` : ''}
                      </span>
                    </>
                  )}
                </button>
              ) : (
                <button
                  id="btn-confirm-import"
                  onClick={handleConfirmSingleImport}
                  disabled={status === 'processing' || status === 'validating'}
                  className="px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg shadow-sm transition-all disabled:opacity-50 flex items-center gap-1.5"
                >
                  {status === 'processing' ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Importing...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Import Dataset</span>
                    </>
                  )}
                </button>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
