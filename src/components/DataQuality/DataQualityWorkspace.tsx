import React, { useState, useEffect } from 'react';
import { 
  ShieldAlert, AlertTriangle, Info, Loader2, Table2, Search, FileSpreadsheet, 
  RefreshCw, Hash, ShieldCheck, ShieldX, Copy, FileJson, FileText,
  ChevronRight, Brain, X, CheckCircle2, ListFilter, Wrench, ArrowRight,
  Sparkles, Check, Phone, Mail, DollarSign, Percent, Calendar, Layers, CheckSquare
} from 'lucide-react';
import { DatabaseApiClient } from '../../services/databaseApi';
import { DiscoveredTable, SanitizedConnectionInfo, TableDetailsResult } from '../../types/database';
import { DataProfile, QualityIssue, ImportedDataset, SemanticType } from '../../types/import';
import { ExcelExportService } from '../../services/excelExportService';
import { DataQualityEmptyStateIllustration } from './DataQualityEmptyStateIllustration';
import { AiRecommendationsPanel } from './AiRecommendationsPanel';

interface DataQualityWorkspaceProps {
  selectedTable: TableDetailsResult | null;
  connection: SanitizedConnectionInfo | null;
  activeDatasetId?: string | null;
  dataset?: ImportedDataset | null;
  onSelectTable: (table: DiscoveredTable) => void;
  tables: DiscoveredTable[];
  onNavigateToCleaning?: () => void;
}

export type TabType = 
  | 'overview' 
  | 'columns' 
  | 'missing' 
  | 'duplicates' 
  | 'semantic' 
  | 'numeric' 
  | 'dates' 
  | 'consistency' 
  | 'business_rules' 
  | 'issues' 
  | 'ai';

export const DataQualityWorkspace: React.FC<DataQualityWorkspaceProps> = ({
  selectedTable,
  connection,
  activeDatasetId,
  dataset,
  tables,
  onNavigateToCleaning
}) => {
  const [profile, setProfile] = useState<DataProfile | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabType>('overview');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedColumn, setSelectedColumn] = useState<string | null>(null);

  // Issues & Sample rows state
  const [inspectingIssue, setInspectingIssue] = useState<QualityIssue | null>(null);
  const [sampleRows, setSampleRows] = useState<Record<string, unknown>[]>([]);
  const [isLoadingSamples, setIsLoadingSamples] = useState(false);
  
  // AI State
  const [aiRecommendations, setAiRecommendations] = useState<string | null>(null);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);

  const loadProfile = async (schema: string, name: string) => {
    setIsLoading(true);
    setError(null);
    setAiRecommendations(null);
    setInspectingIssue(null);
    try {
      const data = await DatabaseApiClient.getDataQualityProfile(schema, name);
      if (data && data.columns) {
        for (const [key, col] of Object.entries(data.columns as Record<string, any>)) {
          col.columnName = col.columnName || key;
          col.physicalType = col.physicalType || col.dataType || col.type || 'unknown';
          col.dataType = col.physicalType;
          col.semanticType = col.semanticType || col.semantic_type || col.semantic || col.inferredType || col.semanticCategory || 'unknown';
          col.missingPct = col.missingPct ?? col.missingPercentage ?? col.nullPercentage ?? 0;
          col.missingPercentage = col.missingPct;
          col.uniquePct = col.uniquePct ?? col.uniquePercentage ?? 0;
          col.uniquePercentage = col.uniquePct;
          col.qualityStatus = col.qualityStatus || (col.missingPct > 20 ? 'Critical' : col.missingPct > 5 ? 'Warning' : 'Good');
        }
      }
      setProfile(data);
    } catch (err: any) {
      setError(err.message || 'Failed to load data quality profile.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const isImported = selectedTable?.schema === 'imported' || !!dataset;
    const sourceName = dataset?.tableName || selectedTable?.name;
    const schema = dataset ? 'imported' : (selectedTable?.schema || 'imported');
    
    if (sourceName && schema) {
      loadProfile(schema, sourceName);
    } else {
      setProfile(null);
    }
  }, [selectedTable?.schema, selectedTable?.name, dataset?.datasetId, dataset?.tableName]);

  const handleExportCSV = () => {
    if (!profile) return;
    const rows = Object.values(profile.columns).map(c => 
      `${c.columnName},${c.physicalType || c.dataType},${c.semanticType || 'unknown'},${c.missingPct ?? c.missingPercentage ?? 0}%,${c.qualityStatus || 'Good'}`
    );
    const csvContent = "data:text/csv;charset=utf-8,Column,Physical Type,Semantic Type,Missing %,Status\n" + rows.join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `${profile.datasetName}_quality.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportJSON = () => {
    if (!profile) return;
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(profile, null, 2));
    const link = document.createElement('a');
    link.setAttribute("href", dataStr);
    link.setAttribute("download", `${profile.datasetName}_quality.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportExcel = () => {
    if (!profile) return;
    
    const summarySheet = {
      sheetName: 'Quality Summary',
      columns: [{ name: 'Metric' }, { name: 'Value' }],
      rows: [
        { Metric: 'Dataset', Value: profile.datasetName },
        { Metric: 'Total Rows', Value: profile.totalRows },
        { Metric: 'Total Columns', Value: profile.totalColumns },
        { Metric: 'Overall Health Score', Value: profile.overallQualityScore ?? 'N/A' },
        { Metric: 'Quality Category', Value: profile.qualityScoreCategory ?? 'N/A' },
        { Metric: 'Duplicate Rows', Value: profile.duplicateRowCount || 0 },
        { Metric: 'Duplicate Row %', Value: profile.duplicateRowPercentage || 0 },
        { Metric: 'Potential Duplicate Entities', Value: profile.potentialDuplicateEntities?.length || 0 },
        { Metric: 'Business Rule Violations', Value: profile.businessRules?.length || 0 }
      ]
    };

    const columnsArr = Object.values(profile.columns);

    const profileSheet = {
      sheetName: 'Column Profile',
      columns: [
        { name: 'Column Name' }, { name: 'Physical Type' }, { name: 'Semantic Type' },
        { name: 'Missing %' }, { name: 'Unique %' }, { name: 'Type Consistency %' }, { name: 'Quality Status' }
      ],
      rows: columnsArr.map(c => ({
        'Column Name': c.columnName,
        'Physical Type': c.physicalType || c.dataType,
        'Semantic Type': c.semanticType || 'unknown',
        'Missing %': c.missingPct ?? c.missingPercentage ?? 0,
        'Unique %': c.uniquePct ?? c.uniquePercentage ?? 0,
        'Type Consistency %': c.typeConsistencyPercentage || 100,
        'Quality Status': c.qualityStatus || 'Good'
      }))
    };

    const issuesSheet = {
      sheetName: 'Issues',
      columns: [
        { name: 'Severity' }, { name: 'Column' }, { name: 'Issue' },
        { name: 'Affected Rows' }, { name: 'Affected %' }, { name: 'Recommendation' }
      ],
      rows: (profile.issues || []).map(i => ({
        'Severity': i.severity,
        'Column': i.column,
        'Issue': i.issue,
        'Affected Rows': i.affectedRowCount,
        'Affected %': i.affectedPercentage,
        'Recommendation': i.recommendedAction
      }))
    };

    try {
      ExcelExportService.exportMultiSheetExcel(
        [summarySheet, profileSheet, issuesSheet],
        { filename: `${profile.datasetName}_data_quality_2.0.xlsx`, sourceName: profile.datasetName }
      );
    } catch (err) {
      console.error('Failed to export Excel:', err);
    }
  };

  const handleInspectIssue = async (issue: QualityIssue) => {
    if (!selectedTable) return;
    setInspectingIssue(issue);
    setIsLoadingSamples(true);
    setSampleRows([]);

    try {
      let whereClause = '';
      const col = issue.column.includes('×') ? null : `"${issue.column}"`;
      
      if (issue.issueType === 'EMAIL_SYNTAX' && col) {
        whereClause = `WHERE ${col} IS NOT NULL AND ${col} NOT LIKE '%@%.%'`;
      } else if (issue.issueType === 'PHONE_LENGTH_INVALID' && col) {
        whereClause = `WHERE ${col} IS NOT NULL AND (LENGTH(REPLACE(${col}, '-', '')) < 7 OR LENGTH(REPLACE(${col}, '-', '')) > 15)`;
      } else if (issue.issueType === 'BUSINESS_RULE_CALCULATION') {
        whereClause = '';
      } else if (col && issue.issue.toLowerCase().includes('missing')) {
        whereClause = `WHERE ${col} IS NULL OR ${col} = ''`;
      } else if (col && issue.issue.toLowerCase().includes('whitespace')) {
        whereClause = `WHERE ${col} LIKE ' %' OR ${col} LIKE '% '`;
      } else if (col && issue.issue.toLowerCase().includes('negative')) {
        whereClause = `WHERE ${col} < 0`;
      } else if (col && issue.issue.toLowerCase().includes('future date')) {
        whereClause = `WHERE ${col} > CURRENT_DATE`;
      } else if (col) {
        whereClause = `WHERE ${col} IS NOT NULL`; 
      }

      const isImported = !selectedTable.schema || selectedTable.schema === 'imported' || selectedTable.schema === 'file';
      const qualifiedTable = isImported ? `"${selectedTable.name}"` : `"${selectedTable.schema}"."${selectedTable.name}"`;
      const sql = `SELECT * FROM ${qualifiedTable} ${whereClause} LIMIT 100`;
      
      const result = await DatabaseApiClient.executeQuery(sql, 100, undefined);
      if (result && result.rows) {
        setSampleRows(result.rows);
      }
    } catch (err) {
      console.error('Failed to load sample rows', err);
    } finally {
      setIsLoadingSamples(false);
    }
  };

  const generateAiRecommendations = async () => {
    if (!profile) return;
    setIsGeneratingAi(true);
    try {
      const summary = {
        score: profile.overallQualityScore,
        rows: profile.totalRows,
        issues: profile.issues?.map(i => `${i.severity} on ${i.column}: ${i.issue} (${i.affectedPercentage}%)`),
        businessRules: profile.businessRules?.map(b => `${b.ruleName} (${b.affectedRowCount} rows affected)`),
        potentialDuplicates: profile.potentialDuplicateEntities?.map(p => `${p.label} on ${p.column}: ${p.duplicateGroupsCount} groups`)
      };
      
      const res = await fetch('/api/database/ai/data-quality-recommendations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ summary })
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);
      
      setAiRecommendations(data.data);
    } catch (err) {
      setAiRecommendations('Failed to generate AI recommendations. Please check your API key and connection.');
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const getScoreColor = (score?: number) => {
    if (score === undefined) return 'text-slate-400';
    if (score >= 90) return 'text-emerald-400';
    if (score >= 75) return 'text-amber-400';
    if (score >= 60) return 'text-orange-400';
    return 'text-rose-400';
  };

  const getSemanticBadgeColor = (type?: SemanticType) => {
    switch (type) {
      case 'email': return 'bg-sky-500/10 text-sky-400 border-sky-500/20';
      case 'phone': return 'bg-teal-500/10 text-teal-400 border-teal-500/20';
      case 'identifier': return 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20';
      case 'currency/price': return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
      case 'percentage': return 'bg-purple-500/10 text-purple-400 border-purple-500/20';
      case 'quantity/count': return 'bg-blue-500/10 text-blue-400 border-blue-500/20';
      case 'date':
      case 'timestamp':
      case 'date/timestamp': return 'bg-amber-500/10 text-amber-400 border-amber-500/20';
      case 'category': return 'bg-fuchsia-500/10 text-fuchsia-400 border-fuchsia-500/20';
      case 'URL': return 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20';
      case 'name/person': return 'bg-rose-500/10 text-rose-400 border-rose-500/20';
      case 'geographic field': return 'bg-lime-500/10 text-lime-400 border-lime-500/20';
      default: return 'bg-slate-800 text-slate-400 border-slate-700';
    }
  };

  const renderContent = () => {
    if (isLoading) {
      return (
        <div className="flex flex-col items-center justify-center h-full text-slate-400 space-y-4">
          <Loader2 className="w-8 h-8 animate-spin text-rose-500" />
          <p>Profiling data quality & validating semantic business rules...</p>
        </div>
      );
    }

    if (error) {
      return (
        <div className="flex flex-col items-center justify-center h-full text-rose-400 space-y-2">
          <ShieldX className="w-12 h-12 mb-2 opacity-50" />
          <p className="font-semibold text-lg">Profiling Failed</p>
          <p className="text-sm opacity-80">{error}</p>
          <button 
            onClick={() => {
              const src = dataset?.tableName || selectedTable?.name;
              const sch = dataset ? 'imported' : (selectedTable?.schema || 'imported');
              if (src && sch) loadProfile(sch, src);
            }}
            className="mt-4 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-lg transition-colors text-sm flex items-center space-x-2"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retry</span>
          </button>
        </div>
      );
    }

    if (!profile) {
      return (
        <div id="data-quality-empty-state" className="flex flex-col items-center justify-center h-full p-8 text-center select-none">
          <div className="max-w-lg w-full flex flex-col items-center">
            <DataQualityEmptyStateIllustration className="w-full max-w-sm sm:max-w-md h-auto mb-6" />
            <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight mb-2">
              No Data Source Selected
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 max-w-md leading-relaxed">
              Select a table or imported dataset from the sidebar to inspect its Data Quality profile and semantic business rules.
            </p>
          </div>
        </div>
      );
    }

    const seenColNames = new Set<string>();
    const filteredColumns = Object.values(profile.columns).filter(c => {
      const name = (c.columnName || '').toLowerCase();
      if (!name || seenColNames.has(name)) return false;
      seenColNames.add(name);
      return name.includes(searchQuery.toLowerCase());
    });

    const selectedCol = selectedColumn ? (
      profile.columns[selectedColumn] ||
      Object.values(profile.columns).find(c => c.columnName === selectedColumn || c.columnName.toLowerCase() === selectedColumn.toLowerCase())
    ) : null;

    return (
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* Score Card Section - Compact */}
        <div className="flex-shrink-0 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 px-6 pt-3 pb-0">
          <div className="col-span-2 sm:col-span-1 lg:col-span-1 bg-slate-900 border border-slate-800 rounded-lg p-2.5 flex items-center justify-between sm:flex-col sm:justify-center shadow-xs">
            <div className="flex items-center space-x-3 sm:space-x-0 sm:flex-col sm:items-center">
              <div className={`text-2xl sm:text-3xl font-bold tracking-tight leading-none ${getScoreColor(profile.overallQualityScore)}`}>
                {profile.overallQualityScore ?? '--'}
              </div>
              <div className="text-xs font-semibold text-slate-300 uppercase tracking-wider sm:mt-1">
                {profile.qualityScoreCategory || 'Unknown'} Quality
              </div>
            </div>
            <div className="flex items-center space-x-2 sm:space-x-0 sm:flex-col sm:items-center">
              <div className="text-[10px] text-slate-500 hidden sm:block">Semantic Health Score</div>
              {profile.isSampled ? (
                <div className="text-[10px] px-2 py-0.5 bg-amber-500/10 border border-amber-500/20 text-amber-400 rounded-full font-medium sm:mt-0.5">
                  Sampled ({profile.rowsAnalyzed?.toLocaleString()} rows, {profile.samplePercentage}%)
                </div>
              ) : (
                <div className="text-[10px] px-2 py-0.5 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 rounded-full font-medium sm:mt-0.5">
                  Exact (100% Analyzed)
                </div>
              )}
            </div>
          </div>
          
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-2.5 flex flex-col justify-center shadow-xs">
            <div className="flex items-center space-x-1.5 text-slate-400 mb-0.5">
              <Hash className="w-3.5 h-3.5 text-slate-500" />
              <span className="text-[11px] font-semibold uppercase tracking-wider">Total Rows</span>
            </div>
            <div className="text-lg sm:text-xl font-bold text-white tracking-tight">{profile.totalRows.toLocaleString()}</div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-lg p-2.5 flex flex-col justify-center shadow-xs">
            <div className="flex items-center space-x-1.5 text-slate-400 mb-0.5">
              <Table2 className="w-3.5 h-3.5 text-slate-500" />
              <span className="text-[11px] font-semibold uppercase tracking-wider">Columns</span>
            </div>
            <div className="text-lg sm:text-xl font-bold text-white tracking-tight">{profile.totalColumns.toLocaleString()}</div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-lg p-2.5 flex flex-col justify-center shadow-xs">
            <div className="flex items-center space-x-1.5 text-slate-400 mb-0.5">
              <Copy className="w-3.5 h-3.5 text-slate-500" />
              <span className="text-[11px] font-semibold uppercase tracking-wider">Exact Duplicates</span>
            </div>
            <div className={`text-lg sm:text-xl font-bold tracking-tight ${profile.duplicateRowCount ? 'text-rose-400' : 'text-emerald-400'}`}>
              {profile.duplicateRowCount?.toLocaleString() || '0'}
              <span className="text-[11px] ml-1 font-normal text-slate-400">({profile.duplicateRowPercentage || 0}%)</span>
            </div>
          </div>

          <div className="col-span-2 sm:col-span-2 lg:col-span-1 bg-slate-900 border border-slate-800 rounded-lg p-2.5 flex flex-col justify-center shadow-xs">
            <div className="flex items-center space-x-1.5 text-slate-400 mb-0.5">
              <AlertTriangle className="w-3.5 h-3.5 text-slate-500" />
              <span className="text-[11px] font-semibold uppercase tracking-wider">Critical Issues</span>
            </div>
            <div className="text-lg sm:text-xl font-bold text-rose-400 tracking-tight">
              {profile.issues?.filter(i => i.severity === 'Critical').length || 0}
            </div>
          </div>
        </div>

        {/* Explainable Health Score Contributors - Compact */}
        {profile.healthScoreContributors && profile.healthScoreContributors.length > 0 && (
          <div className="flex-shrink-0 px-6 pt-2">
            <div className="bg-slate-900/80 border border-slate-800 rounded-lg px-3 py-1.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-xs">
              <div className="flex items-center space-x-1.5 font-semibold text-slate-300 shrink-0">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-xs">Score Breakdown:</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 flex-1">
                {profile.healthScoreContributors.map((c, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md bg-slate-950/80 border border-slate-800 text-slate-300 shadow-xs text-[11px]"
                    title={`${c.category}: ${c.reason} (-${c.pointsLost} pts)`}
                  >
                    <span className="text-rose-400 font-semibold shrink-0">-{c.pointsLost} pts</span>
                    <span className="text-slate-400 shrink-0">• {c.category}:</span>
                    <span className="text-slate-200 truncate max-w-[220px]">{c.reason}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Tabs Navigation - Compact */}
        <div className="flex-shrink-0 flex border-b border-slate-800 px-6 mt-2 overflow-x-auto no-scrollbar scroll-smooth space-x-1">
          {[
            { id: 'overview', label: 'Overview' },
            { id: 'columns', label: 'Column Profile' },
            { id: 'missing', label: 'Missing Values' },
            { id: 'duplicates', label: 'Duplicates', badge: (profile.duplicateRowCount || 0) + (profile.potentialDuplicateEntities?.length || 0) },
            { id: 'semantic', label: 'Semantic Validation' },
            { id: 'numeric', label: 'Numeric Quality' },
            { id: 'dates', label: 'Date Quality' },
            { id: 'consistency', label: 'Consistency' },
            { id: 'business_rules', label: 'Business Rules', badge: profile.businessRules?.length },
            { id: 'issues', label: 'Issues', badge: profile.issues?.length },
            { id: 'ai', label: 'AI Recommendations', badge: profile.issues?.length }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as TabType)}
              className={`px-3 py-1.5 text-xs font-medium border-b-2 transition-all whitespace-nowrap flex items-center space-x-1.5 shrink-0 ${
                activeTab === tab.id
                  ? 'border-rose-500 text-rose-400 font-semibold bg-rose-500/5'
                  : 'border-transparent text-slate-400 hover:text-slate-200 hover:border-slate-700'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.badge === 'number' && tab.badge > 0 && (
                <span className={`py-0.2 px-1.5 rounded-full text-[10px] font-semibold ${
                  activeTab === tab.id ? 'bg-rose-500/20 text-rose-300' : 'bg-slate-800 text-slate-400'
                }`}>
                  {tab.badge}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Tab Content Area */}
        <div className={`flex-1 min-h-0 flex flex-col ${activeTab === 'overview' || activeTab === 'columns' ? 'overflow-hidden px-6 pt-2.5 pb-3' : 'overflow-y-auto p-6'}`}>
          
          {/* OVERVIEW / COLUMN PROFILE */}
          {(activeTab === 'overview' || activeTab === 'columns') && (
            <div className="flex-1 min-h-0 flex flex-col gap-2.5">
              <div className="flex-shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="relative flex-1 sm:max-w-xs">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Search columns..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-4 py-1.5 bg-slate-900/90 border border-slate-700/80 rounded-lg text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-rose-500/30 transition-colors"
                  />
                </div>
                <div className="flex items-center space-x-2 shrink-0">
                  <button onClick={handleExportCSV} className="inline-flex items-center space-x-1.5 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-medium rounded-lg border border-slate-700 transition-colors">
                    <FileText className="w-3.5 h-3.5" /> <span>CSV</span>
                  </button>
                  <button onClick={handleExportJSON} className="inline-flex items-center space-x-1.5 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-medium rounded-lg border border-slate-700 transition-colors">
                    <FileJson className="w-3.5 h-3.5" /> <span>JSON</span>
                  </button>
                  <button onClick={handleExportExcel} className="inline-flex items-center space-x-1.5 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-emerald-400 hover:text-emerald-300 text-xs font-medium rounded-lg border border-slate-700 transition-colors">
                    <FileSpreadsheet className="w-3.5 h-3.5" /> <span>Excel</span>
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 flex gap-4 overflow-hidden">
                <div className="flex-1 min-h-0 bg-slate-900 border border-slate-800 rounded-xl overflow-hidden flex flex-col shadow-xs">
                  <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto scrollbar-thin">
                    <table className="w-full min-w-[900px] text-left text-sm border-collapse table-auto">
                      <colgroup>
                        <col className="w-[24%] min-w-[190px]" />
                        <col className="w-[14%] min-w-[130px]" />
                        <col className="w-[22%] min-w-[180px]" />
                        <col className="w-[10%] min-w-[95px]" />
                        <col className="w-[10%] min-w-[95px]" />
                        <col className="w-[11%] min-w-[110px]" />
                        <col className="w-[9%] min-w-[100px]" />
                      </colgroup>
                      <thead className="bg-slate-950/95 text-slate-400 border-b border-slate-800 sticky top-0 z-10 backdrop-blur-xs">
                        <tr>
                          <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-400 select-none">Column</th>
                          <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-400 select-none">Physical Type</th>
                          <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-400 select-none">Semantic Type</th>
                          <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-400 select-none text-right">Missing %</th>
                          <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-400 select-none text-right">Unique %</th>
                          <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-400 select-none text-center">Status</th>
                          <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-400 select-none text-right pr-5">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60 font-normal">
                        {filteredColumns.map(col => {
                          const physicalType = col.physicalType || col.dataType || (col as any).type || 'unknown';
                          const rawSemanticType = col.semanticType || (col as any).semantic_type || (col as any).semantic || (col as any).inferredType || (col as any).semanticCategory || 'unknown';
                          const semanticType = rawSemanticType;
                          const isUnknown = !semanticType || semanticType === 'unknown';
                          const missingPct = col.missingPct ?? col.missingPercentage ?? 0;
                          const uniquePct = col.uniquePct ?? col.uniquePercentage ?? 0;
                          const qualityStatus = col.qualityStatus || (missingPct > 20 ? 'Critical' : missingPct > 5 ? 'Warning' : 'Good');
                          const isSelected = selectedColumn === col.columnName;

                          return (
                            <tr
                              key={col.columnName}
                              className={`hover:bg-slate-800/40 transition-colors ${isSelected ? 'bg-slate-800/60' : ''}`}
                            >
                              <td className="px-4 py-2.5">
                                <div className="flex items-center space-x-1.5">
                                  <span
                                    className="font-mono text-emerald-300 text-xs font-medium truncate max-w-[190px] xl:max-w-[240px] block"
                                    title={col.columnName}
                                  >
                                    {col.columnName}
                                  </span>
                                </div>
                              </td>
                              <td className="px-4 py-2.5 text-slate-400 font-mono text-xs whitespace-nowrap">
                                <span className="px-2 py-0.5 rounded bg-slate-950/60 border border-slate-800 text-slate-300">
                                  {physicalType}
                                </span>
                              </td>
                              <td className="px-4 py-2.5">
                                <span
                                  className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs border font-medium whitespace-nowrap leading-none ${getSemanticBadgeColor(semanticType as any)}`}
                                  title={isUnknown ? "Reason: Insufficient evidence for semantic classification." : undefined}
                                >
                                  {isUnknown ? 'Unknown' : semanticType}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 whitespace-nowrap text-right">
                                <span className={`font-mono text-xs tabular-nums ${missingPct > 5 ? 'text-amber-400 font-medium' : 'text-slate-400'}`}>
                                  {missingPct}%
                                </span>
                              </td>
                              <td className="px-4 py-2.5 whitespace-nowrap text-right">
                                <span className="font-mono text-xs text-slate-400 tabular-nums">
                                  {uniquePct}%
                                </span>
                              </td>
                              <td className="px-4 py-2.5 whitespace-nowrap text-center">
                                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium leading-none ${
                                  qualityStatus === 'Good' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' :
                                  qualityStatus === 'Warning' ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' :
                                  'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                                }`}>
                                  {qualityStatus}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-right pr-5 whitespace-nowrap">
                                <button
                                  onClick={() => setSelectedColumn(isSelected ? null : col.columnName)}
                                  className={`inline-flex items-center px-2.5 py-1 text-xs font-medium rounded transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-rose-500 ${
                                    isSelected
                                      ? 'bg-rose-500 text-white shadow-xs'
                                      : 'text-rose-400 hover:text-white bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20'
                                  }`}
                                >
                                  <span>{isSelected ? 'Close' : 'Details'}</span>
                                  <ChevronRight className={`w-3 h-3 ml-1 transition-transform ${isSelected ? 'rotate-90' : ''}`} />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
                
                {/* Column Detail Panel */}
                {selectedCol && (
                  <div className="w-80 lg:w-96 shrink-0 bg-slate-900 border border-slate-800 rounded-xl flex flex-col min-h-0 shadow-lg overflow-hidden">
                    <div className="p-3.5 border-b border-slate-800 flex items-center justify-between bg-slate-950/40 shrink-0">
                      <div className="flex items-center space-x-2 min-w-0">
                        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">Column:</span>
                        <h3 className="font-bold text-emerald-400 font-mono text-sm truncate" title={selectedCol.columnName}>
                          {selectedCol.columnName}
                        </h3>
                      </div>
                      <button
                        onClick={() => setSelectedColumn(null)}
                        className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors shrink-0"
                        title="Close details"
                        aria-label="Close details"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    
                    <div className="p-3.5 space-y-3 overflow-y-auto flex-1 min-h-0 text-sm scrollbar-thin">
                      <div className="bg-slate-950/70 p-3.5 rounded-lg border border-slate-800 space-y-2.5">
                        <div className="flex items-center justify-between py-1 border-b border-slate-800/50">
                          <span className="text-xs text-slate-400 font-medium">Physical Type</span>
                          <span className="text-slate-200 font-mono text-xs px-2 py-0.5 rounded bg-slate-900 border border-slate-800">
                            {selectedCol.physicalType || selectedCol.dataType || (selectedCol as any).type || 'unknown'}
                          </span>
                        </div>
                        {(() => {
                          const rawSem = selectedCol.semanticType || (selectedCol as any).semantic_type || (selectedCol as any).semantic || (selectedCol as any).inferredType || (selectedCol as any).semanticCategory;
                          const isSemUnknown = !rawSem || rawSem === 'unknown';
                          return (
                            <div className="flex flex-col py-1.5 border-b border-slate-800/50 space-y-1">
                              <div className="flex items-center justify-between">
                                <span className="text-xs text-slate-400 font-medium">Semantic Type</span>
                                <span className={`px-2 py-0.5 rounded text-xs border font-medium ${getSemanticBadgeColor(rawSem as any)}`}>
                                  {isSemUnknown ? 'Unknown' : rawSem}
                                </span>
                              </div>
                              {isSemUnknown && (
                                <p className="text-[11px] text-slate-500 italic mt-0.5">
                                  Reason: Insufficient evidence for semantic classification.
                                </p>
                              )}
                            </div>
                          );
                        })()}
                        <div className="flex items-center justify-between py-1 border-b border-slate-800/50">
                          <span className="text-xs text-slate-400 font-medium">Quality Status</span>
                          <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            (selectedCol.qualityStatus || 'Good') === 'Good' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' :
                            selectedCol.qualityStatus === 'Warning' ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' :
                            'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                          }`}>
                            {selectedCol.qualityStatus || 'Good'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between py-1 border-b border-slate-800/50">
                          <span className="text-xs text-slate-400 font-medium">Missing %</span>
                          <span className="text-xs font-mono text-slate-200 tabular-nums">
                            {selectedCol.missingPct ?? selectedCol.missingPercentage ?? 0}%
                          </span>
                        </div>
                        <div className="flex items-center justify-between py-1">
                          <span className="text-xs text-slate-400 font-medium">Unique %</span>
                          <span className="text-xs font-mono text-slate-200 tabular-nums">
                            {selectedCol.uniquePct ?? selectedCol.uniquePercentage ?? 0}%
                          </span>
                        </div>
                      </div>

                      {selectedCol.placeholderCount ? (
                        <div className="bg-slate-950/70 p-3.5 rounded-lg border border-slate-800">
                          <h4 className="text-xs font-semibold text-amber-400 uppercase tracking-wider mb-1.5 flex items-center space-x-1.5">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Placeholders Detected</span>
                          </h4>
                          <div className="text-xs text-slate-300">
                            {selectedCol.placeholderCount.toLocaleString()} rows ({selectedCol.placeholderPercentage}%)
                          </div>
                          <div className="text-[11px] text-slate-400 mt-1.5 font-mono bg-slate-900 p-2 rounded border border-slate-800 break-all">
                            {selectedCol.placeholderValues?.join(', ')}
                          </div>
                        </div>
                      ) : null}

                      {['numeric', 'integer'].includes(selectedCol.physicalType || selectedCol.dataType) && (
                        <div className="bg-slate-950/70 p-3.5 rounded-lg border border-slate-800">
                          <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Numeric Stats</h4>
                          <div className="space-y-1.5 text-xs">
                            <div className="flex justify-between py-0.5 border-b border-slate-900/60">
                              <span className="text-slate-400">Min</span>
                              <span className="text-slate-200 font-mono">{String(selectedCol.min ?? 'N/A')}</span>
                            </div>
                            <div className="flex justify-between py-0.5 border-b border-slate-900/60">
                              <span className="text-slate-400">Max</span>
                              <span className="text-slate-200 font-mono">{String(selectedCol.max ?? 'N/A')}</span>
                            </div>
                            <div className="flex justify-between py-0.5 border-b border-slate-900/60">
                              <span className="text-slate-400">Average</span>
                              <span className="text-slate-200 font-mono">{String(selectedCol.average ?? 'N/A')}</span>
                            </div>
                            <div className="flex justify-between py-0.5">
                              <span className="text-slate-400">Outliers</span>
                              <span className={`font-mono ${selectedCol.outlierCount ? 'text-amber-400' : 'text-slate-200'}`}>
                                {selectedCol.outlierCount || 0}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="bg-slate-950/70 p-3.5 rounded-lg border border-slate-800">
                        <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Sample Values</h4>
                        <div className="space-y-1.5">
                          {selectedCol.sampleValues?.slice(0, 5).map((val, i) => (
                            <div key={i} className="text-xs text-slate-300 font-mono truncate bg-slate-900 px-2.5 py-1.5 rounded border border-slate-800" title={String(val)}>
                              {String(val === null ? 'NULL' : val === '' ? '"" (Empty)' : val)}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* MISSING VALUES */}
          {activeTab === 'missing' && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <table className="w-full text-left text-sm whitespace-nowrap">
                <thead className="bg-slate-950/50 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Column</th>
                    <th className="px-4 py-3 font-semibold">Total Missing</th>
                    <th className="px-4 py-3 font-semibold">Missing %</th>
                    <th className="px-4 py-3 font-semibold">Null Count</th>
                    <th className="px-4 py-3 font-semibold">Empty String</th>
                    <th className="px-4 py-3 font-semibold">Whitespace</th>
                    <th className="px-4 py-3 font-semibold">Placeholders</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {Object.values(profile.columns).sort((a,b) => (b.missingPercentage || 0) - (a.missingPercentage || 0)).map(col => (
                    <tr key={col.columnName} className="hover:bg-slate-800/30 transition-colors">
                      <td className="px-4 py-3 font-mono text-emerald-300">{col.columnName}</td>
                      <td className="px-4 py-3 text-slate-300">{col.missingCount || 0}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center space-x-2">
                          <div className="w-24 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                            <div 
                              className={`h-full ${(col.missingPercentage||0) > 10 ? 'bg-rose-500' : (col.missingPercentage||0) > 0 ? 'bg-amber-500' : 'bg-emerald-500'}`} 
                              style={{ width: `${Math.min(col.missingPercentage || 0, 100)}%` }} 
                            />
                          </div>
                          <span className="text-xs">{col.missingPercentage || 0}%</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-400">{col.nullCount}</td>
                      <td className="px-4 py-3 text-slate-400">{col.emptyStringCount || 0}</td>
                      <td className="px-4 py-3 text-slate-400">{col.whitespaceCount || 0}</td>
                      <td className="px-4 py-3 text-amber-400 text-xs">
                        {col.placeholderCount ? `${col.placeholderCount} (${col.placeholderValues?.slice(0, 2).join(', ')})` : '0'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* DUPLICATES */}
          {activeTab === 'duplicates' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 flex flex-col justify-center">
                  <div className="flex items-center space-x-2 text-slate-400 mb-2">
                    <Copy className="w-5 h-5 text-indigo-400" />
                    <span className="font-semibold uppercase text-xs">Exact Full-Row Duplicates</span>
                  </div>
                  <div className={`text-4xl font-bold ${profile.duplicateRowCount ? 'text-rose-400' : 'text-emerald-400'}`}>
                    {profile.duplicateRowCount?.toLocaleString() || '0'}
                    <span className="text-sm font-normal text-slate-400 ml-2">({profile.duplicateRowPercentage || 0}%)</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-2">
                    Rows that are 100% identical copies across all column values.
                  </div>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 flex flex-col justify-center">
                  <div className="flex items-center space-x-2 text-slate-400 mb-2">
                    <Layers className="w-5 h-5 text-cyan-400" />
                    <span className="font-semibold uppercase text-xs">Potential Duplicate Entities</span>
                  </div>
                  <div className={`text-4xl font-bold ${profile.potentialDuplicateEntities?.length ? 'text-amber-400' : 'text-emerald-400'}`}>
                    {profile.potentialDuplicateEntities?.length || 0}
                    <span className="text-sm font-normal text-slate-400 ml-2">identified columns</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-2">
                    Repeated contact or business identity values across otherwise distinct rows.
                  </div>
                </div>
              </div>

              {/* Potential Duplicate Entities Table */}
              {profile.potentialDuplicateEntities && profile.potentialDuplicateEntities.length > 0 && (
                <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
                  <div className="p-4 bg-slate-950/60 border-b border-slate-800 flex items-center justify-between">
                    <h4 className="text-sm font-bold text-white flex items-center space-x-2">
                      <Layers className="w-4 h-4 text-amber-400" />
                      <span>Potential Duplicate Entity Groups</span>
                    </h4>
                    <span className="text-xs text-slate-400">Review recommended (non-destructive)</span>
                  </div>
                  <table className="w-full text-left text-sm whitespace-nowrap">
                    <thead className="bg-slate-950/40 text-slate-400 border-b border-slate-800 text-xs">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Entity Column</th>
                        <th className="px-4 py-3 font-semibold">Category Label</th>
                        <th className="px-4 py-3 font-semibold">Duplicate Groups</th>
                        <th className="px-4 py-3 font-semibold">Affected Rows</th>
                        <th className="px-4 py-3 font-semibold">Sample Masked Values</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/50">
                      {profile.potentialDuplicateEntities.map((pde, idx) => (
                        <tr key={idx} className="hover:bg-slate-800/30">
                          <td className="px-4 py-3 font-mono text-emerald-300 font-semibold">{pde.column}</td>
                          <td className="px-4 py-3">
                            <span className="px-2 py-0.5 rounded text-xs bg-amber-500/10 text-amber-400 border border-amber-500/20">
                              {pde.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-300">{pde.duplicateGroupsCount} groups</td>
                          <td className="px-4 py-3 text-slate-300">{pde.affectedRowCount} ({pde.affectedPercentage}%)</td>
                          <td className="px-4 py-3 text-xs text-slate-400 font-mono">
                            {pde.sampleValues.map(s => `${s.value} (${s.count}x)`).join(', ')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* SEMANTIC VALIDATION */}
          {activeTab === 'semantic' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                  <div className="flex items-center space-x-2 text-sky-400 mb-2">
                    <Mail className="w-5 h-5" />
                    <span className="font-semibold text-xs uppercase text-slate-300">Email Validation</span>
                  </div>
                  <p className="text-xs text-slate-400 mb-3">Checks for syntax validity, proper domain structure, and masked samples.</p>
                  <div className="space-y-2">
                    {profile.issues?.filter(i => i.issueType === 'EMAIL_SYNTAX').length ? (
                      profile.issues?.filter(i => i.issueType === 'EMAIL_SYNTAX').map((iss, idx) => (
                        <div key={idx} className="p-3 bg-rose-950/20 border border-rose-900/40 rounded-lg text-xs space-y-1">
                          <div className="font-semibold text-rose-300">{iss.column}</div>
                          <div className="text-slate-300">{iss.issue}</div>
                          <div className="text-slate-400">{iss.affectedRowCount} affected rows ({iss.affectedPercentage}%)</div>
                          {iss.maskedSampleValues && iss.maskedSampleValues.length > 0 && (
                            <div className="text-[11px] text-amber-300 font-mono">Sample: {iss.maskedSampleValues.join(', ')}</div>
                          )}
                        </div>
                      ))
                    ) : (
                      <div className="text-xs text-emerald-400 flex items-center space-x-1.5 py-2">
                        <Check className="w-4 h-4" /> <span>All email addresses conform to valid RFC syntax.</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                  <div className="flex items-center space-x-2 text-teal-400 mb-2">
                    <Phone className="w-5 h-5" />
                    <span className="font-semibold text-xs uppercase text-slate-300">Phone Standardization</span>
                  </div>
                  <p className="text-xs text-slate-400 mb-3">Treated strictly as contact identifiers, not numeric measures.</p>
                  <div className="space-y-2">
                    {profile.issues?.filter(i => i.issueType?.startsWith('PHONE_')).length ? (
                      profile.issues?.filter(i => i.issueType?.startsWith('PHONE_')).map((iss, idx) => (
                        <div key={idx} className="p-3 bg-amber-950/20 border border-amber-900/40 rounded-lg text-xs space-y-1">
                          <div className="font-semibold text-amber-300">{iss.column}</div>
                          <div className="text-slate-300">{iss.issue}</div>
                          <div className="text-slate-400">{iss.affectedRowCount} affected rows ({iss.affectedPercentage}%)</div>
                        </div>
                      ))
                    ) : (
                      <div className="text-xs text-emerald-400 flex items-center space-x-1.5 py-2">
                        <Check className="w-4 h-4" /> <span>Phone numbers have consistent text formatting.</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                  <div className="flex items-center space-x-2 text-indigo-400 mb-2">
                    <CheckSquare className="w-5 h-5" />
                    <span className="font-semibold text-xs uppercase text-slate-300">Identifier Integrity</span>
                  </div>
                  <p className="text-xs text-slate-400 mb-3">Evaluates uniqueness, primary keys, and reference IDs.</p>
                  <div className="space-y-1.5 text-xs">
                    {Object.values(profile.columns).filter(c => c.semanticType === 'identifier').map(c => (
                      <div key={c.columnName} className="flex justify-between items-center py-1 border-b border-slate-800/50">
                        <span className="font-mono text-emerald-300">{c.columnName}</span>
                        <span className="text-slate-400">{c.uniquePercentage}% unique</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* NUMERIC QUALITY */}
          {activeTab === 'numeric' && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <table className="w-full text-left text-sm whitespace-nowrap">
                <thead className="bg-slate-950/50 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Numeric Column</th>
                    <th className="px-4 py-3 font-semibold">Min</th>
                    <th className="px-4 py-3 font-semibold">Max</th>
                    <th className="px-4 py-3 font-semibold">Average</th>
                    <th className="px-4 py-3 font-semibold">Zeros</th>
                    <th className="px-4 py-3 font-semibold">Negatives</th>
                    <th className="px-4 py-3 font-semibold">Outliers</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {Object.values(profile.columns).filter(c => c.dataType === 'numeric' || c.dataType === 'integer').map(col => (
                    <tr key={col.columnName} className="hover:bg-slate-800/30 transition-colors">
                      <td className="px-4 py-3 font-mono text-emerald-300">{col.columnName}</td>
                      <td className="px-4 py-3 text-slate-300">{String(col.min ?? '--')}</td>
                      <td className="px-4 py-3 text-slate-300">{String(col.max ?? '--')}</td>
                      <td className="px-4 py-3 text-slate-300">{String(col.average ?? '--')}</td>
                      <td className="px-4 py-3 text-slate-400">{col.zeroCount || 0}</td>
                      <td className="px-4 py-3 text-slate-400">{col.negativeCount || 0}</td>
                      <td className="px-4 py-3">
                        <span className={(col.outlierCount || 0) > 0 ? 'text-amber-400' : 'text-slate-400'}>
                          {col.outlierCount || 0} ({col.outlierPercentage || 0}%)
                        </span>
                      </td>
                    </tr>
                  ))}
                  {Object.values(profile.columns).filter(c => c.dataType === 'numeric' || c.dataType === 'integer').length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500">No numeric columns found in this dataset.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* DATE QUALITY */}
          {activeTab === 'dates' && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <table className="w-full text-left text-sm whitespace-nowrap">
                <thead className="bg-slate-950/50 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Date Column</th>
                    <th className="px-4 py-3 font-semibold">Earliest Date</th>
                    <th className="px-4 py-3 font-semibold">Latest Date</th>
                    <th className="px-4 py-3 font-semibold">Invalid Dates</th>
                    <th className="px-4 py-3 font-semibold">Future Dates</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {Object.values(profile.columns).filter(c => c.dataType === 'date' || c.dataType === 'timestamp').map(col => (
                    <tr key={col.columnName} className="hover:bg-slate-800/30 transition-colors">
                      <td className="px-4 py-3 font-mono text-emerald-300">{col.columnName}</td>
                      <td className="px-4 py-3 text-slate-300">{col.earliestDate || '--'}</td>
                      <td className="px-4 py-3 text-slate-300">{col.latestDate || '--'}</td>
                      <td className="px-4 py-3">
                        <span className={(col.invalidDateCount || 0) > 0 ? 'text-rose-400' : 'text-slate-400'}>
                          {col.invalidDateCount || 0}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={(col.futureDateCount || 0) > 0 ? 'text-amber-400' : 'text-slate-400'}>
                          {col.futureDateCount || 0}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {Object.values(profile.columns).filter(c => c.dataType === 'date' || c.dataType === 'timestamp').length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">No date columns found in this dataset.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* CONSISTENCY */}
          {activeTab === 'consistency' && (
            <div className="space-y-6">
              {/* Categorical Inconsistencies */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
                <div className="p-4 bg-slate-950/60 border-b border-slate-800 flex items-center justify-between">
                  <h4 className="text-sm font-bold text-white flex items-center space-x-2">
                    <Layers className="w-4 h-4 text-fuchsia-400" />
                    <span>Categorical Inconsistencies & Suggested Mappings</span>
                  </h4>
                  <span className="text-xs text-slate-400">Case variants, extra spaces, abbreviations</span>
                </div>
                {profile.categoricalInconsistencies && profile.categoricalInconsistencies.length > 0 ? (
                  <div className="p-4 space-y-4">
                    {profile.categoricalInconsistencies.map((cat, cIdx) => (
                      <div key={cIdx} className="space-y-2">
                        <div className="font-mono text-xs font-semibold text-emerald-300">{cat.column}</div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {cat.groups.map((grp, gIdx) => (
                            <div key={gIdx} className="p-3 bg-slate-950 rounded-lg border border-slate-800 text-xs space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-slate-400">Canonical Target:</span>
                                <span className="font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20 font-mono">
                                  {grp.canonical}
                                </span>
                              </div>
                              <div className="space-y-1">
                                <span className="text-slate-500 text-[11px] block">Variants detected:</span>
                                <div className="flex flex-wrap gap-1.5">
                                  {grp.variants.map((v, vIdx) => (
                                    <span key={vIdx} className="px-2 py-0.5 rounded bg-rose-500/10 text-rose-300 border border-rose-500/20 font-mono text-[11px]">
                                      "{v}" → {grp.canonical}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-8 text-center text-slate-500 text-xs">
                    No inconsistent categorical representations detected.
                  </div>
                )}
              </div>

              {/* Mixed Date Formats */}
              {profile.dateConsistency && profile.dateConsistency.length > 0 && (
                <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
                  <div className="p-4 bg-slate-950/60 border-b border-slate-800 flex items-center justify-between">
                    <h4 className="text-sm font-bold text-white flex items-center space-x-2">
                      <Calendar className="w-4 h-4 text-amber-400" />
                      <span>Date Format Consistency</span>
                    </h4>
                    <span className="text-xs text-slate-400">Recommended standard: ISO YYYY-MM-DD</span>
                  </div>
                  <div className="p-4 space-y-3">
                    {profile.dateConsistency.map((dc, idx) => (
                      <div key={idx} className="p-3 bg-slate-950 rounded-lg border border-slate-800 text-xs space-y-2">
                        <div className="font-semibold text-emerald-300 font-mono">{dc.column}</div>
                        <div className="flex flex-wrap gap-2">
                          {dc.mixedFormats.map((mf, mIdx) => (
                            <span key={mIdx} className="px-2.5 py-1 rounded bg-slate-900 border border-slate-800 text-slate-300">
                              <span className="font-mono text-cyan-300">{mf.format}</span>: {mf.count} rows ({mf.percentage}%)
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* BUSINESS RULES */}
          {activeTab === 'business_rules' && (
            <div className="space-y-4">
              {!profile.businessRules || profile.businessRules.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-slate-500 border border-slate-800 rounded-xl bg-slate-900 border-dashed">
                  <CheckCircle2 className="w-12 h-12 mb-3 text-emerald-500/50" />
                  <p className="font-semibold text-white">All Multi-Column Business Rules Pass</p>
                  <p className="text-sm mt-1">Cross-column arithmetic and logical conditions successfully reconciled.</p>
                </div>
              ) : (
                profile.businessRules.map((rule, idx) => (
                  <div key={idx} className="p-5 rounded-xl border bg-rose-950/20 border-rose-900/50 flex flex-col space-y-3">
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="flex items-center space-x-2">
                          <span className="text-sm font-bold text-white font-mono">{rule.ruleName}</span>
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold uppercase bg-rose-500/20 text-rose-400">
                            {rule.severity}
                          </span>
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-800 text-slate-300">
                            {rule.isInferred ? 'Inferred Rule' : 'Deterministic'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-300 mt-1">
                          Condition: <code className="text-cyan-300 font-mono bg-slate-900 px-1.5 py-0.5 rounded">{rule.formulaOrCondition}</code>
                        </p>
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-bold text-rose-400">{rule.affectedRowCount} rows</div>
                        <div className="text-xs text-slate-500">{rule.affectedPercentage}% mismatch</div>
                      </div>
                    </div>

                    {rule.examples && rule.examples.length > 0 && (
                      <div className="p-3 bg-slate-950 rounded-lg border border-slate-800/80 text-xs space-y-1.5 font-mono">
                        <span className="text-slate-500 text-[11px] uppercase tracking-wider block font-sans">Representative Calculation Mismatch:</span>
                        {rule.examples.map((ex, eIdx) => (
                          <div key={eIdx} className="flex flex-wrap items-center gap-3 text-slate-300">
                            <span>Actual values: {JSON.stringify(ex.actual)}</span>
                            <span className="text-emerald-400">Expected: {String(ex.expected)}</span>
                            <span className="text-rose-400">Diff: {String(ex.difference)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* ISSUES & INSPECT ROWS */}
          {activeTab === 'issues' && (
            <div className="flex h-full space-x-6 min-h-0">
              <div className="flex-1 space-y-4 overflow-y-auto pr-2">
                {!profile.issues || profile.issues.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 text-slate-500 border border-slate-800 rounded-xl bg-slate-900 border-dashed">
                    <ShieldCheck className="w-12 h-12 mb-3 text-emerald-500/50" />
                    <p className="font-semibold text-white">No Issues Detected</p>
                    <p className="text-sm mt-1">This dataset appears to have excellent data quality.</p>
                  </div>
                ) : (
                  profile.issues.map((issue, idx) => (
                    <div key={idx} className={`p-4 rounded-xl border flex flex-col space-y-3 ${
                      inspectingIssue === issue ? 'ring-1 ring-rose-500/50' : ''
                    } ${
                      issue.severity === 'Critical' ? 'bg-rose-950/20 border-rose-900/50' :
                      issue.severity === 'Warning' ? 'bg-amber-950/20 border-amber-900/50' :
                      'bg-slate-900 border-slate-800'
                    }`}>
                      <div className="flex items-start space-x-4">
                        {issue.severity === 'Critical' && <AlertTriangle className="w-5 h-5 text-rose-500 flex-shrink-0 mt-0.5" />}
                        {issue.severity === 'Warning' && <AlertTriangle className="w-5 h-5 text-amber-500 flex-shrink-0 mt-0.5" />}
                        {issue.severity === 'Info' && <Info className="w-5 h-5 text-blue-400 flex-shrink-0 mt-0.5" />}
                        
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center space-x-2">
                            <span className="font-semibold text-white">{issue.column}</span>
                            <span className={`text-[10px] px-2 py-0.5 rounded-full uppercase tracking-wider font-semibold ${
                              issue.severity === 'Critical' ? 'bg-rose-500/20 text-rose-400' :
                              issue.severity === 'Warning' ? 'bg-amber-500/20 text-amber-400' :
                              'bg-blue-500/20 text-blue-400'
                            }`}>
                              {issue.severity}
                            </span>
                            {issue.issueType && (
                              <span className="text-[10px] px-1.5 py-0.5 bg-slate-800 text-slate-400 rounded font-mono">
                                {issue.issueType}
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-slate-300 mt-1.5 leading-relaxed break-words">{issue.issue}</p>
                          {issue.whyItMatters && (
                            <p className="text-xs text-slate-400 mt-1 italic">{issue.whyItMatters}</p>
                          )}
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-3 text-xs text-slate-400">
                            <div className="flex items-center space-x-1"><Hash className="w-3.5 h-3.5" /> <span>Affected: {issue.affectedRowCount?.toLocaleString()} ({issue.affectedPercentage}%)</span></div>
                            <div className="flex items-center space-x-1"><CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" /> <span className="truncate">Rec: {issue.recommendedAction}</span></div>
                          </div>
                        </div>
                        
                        <div className="flex flex-col space-y-1.5 shrink-0">
                          <button 
                            onClick={() => handleInspectIssue(issue)}
                            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white text-xs rounded border border-slate-700 transition-colors flex items-center space-x-1"
                          >
                            <ListFilter className="w-3.5 h-3.5" />
                            <span>Inspect Rows</span>
                          </button>
                          {onNavigateToCleaning && (
                            <button
                              onClick={onNavigateToCleaning}
                              className="px-3 py-1.5 bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-300 text-xs rounded border border-indigo-500/30 transition-colors flex items-center space-x-1"
                              title="Open in Data Cleaning & Transformation"
                            >
                              <Wrench className="w-3 h-3" />
                              <span>Clean / Fix</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
              
              {/* Inspection Panel */}
              {inspectingIssue && (
                <div className="w-1/2 bg-slate-900 border border-slate-800 rounded-xl flex flex-col overflow-hidden shadow-xl">
                  <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/50">
                    <h3 className="font-semibold text-white text-sm flex items-center space-x-2">
                      <ListFilter className="w-4 h-4 text-rose-400" />
                      <span>Inspecting: {inspectingIssue.column}</span>
                    </h3>
                    <button onClick={() => setInspectingIssue(null)} className="text-slate-400 hover:text-white p-1 hover:bg-slate-800 rounded">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  
                  <div className="flex-1 overflow-auto p-4">
                    {isLoadingSamples ? (
                      <div className="flex flex-col items-center justify-center h-full text-slate-500 space-y-3">
                        <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
                        <span className="text-sm">Fetching affected rows (read-only)...</span>
                      </div>
                    ) : sampleRows.length === 0 ? (
                      <div className="flex flex-col items-center justify-center h-full text-slate-500 space-y-2">
                        <Info className="w-8 h-8 opacity-50" />
                        <span className="text-sm text-center">No sample rows could be fetched for this issue.<br/>Query execution might be limited or empty.</span>
                      </div>
                    ) : (
                      <div className="rounded-lg border border-slate-800 overflow-x-auto max-w-full">
                        <table className="w-full text-left text-xs whitespace-nowrap">
                          <thead className="bg-slate-950/80 text-slate-400">
                            <tr>
                              {Object.keys(sampleRows[0] || {}).slice(0, 8).map(k => (
                                <th key={k} className="px-3 py-2 font-semibold border-b border-slate-800">{k}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/50">
                            {sampleRows.map((row, rIdx) => (
                              <tr key={rIdx} className="hover:bg-slate-800/30">
                                {Object.keys(sampleRows[0] || {}).slice(0, 8).map((k, cIdx) => (
                                  <td key={cIdx} className={`px-3 py-2 ${k === inspectingIssue.column ? 'text-rose-300 font-medium bg-rose-500/5' : 'text-slate-300'}`}>
                                    {String(row[k] ?? 'NULL')}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                  <div className="p-3 border-t border-slate-800 bg-slate-950/50 text-xs text-slate-500 text-center flex items-center justify-between px-4">
                    <span className="flex items-center space-x-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Read-only sample view. Max 100 rows shown.</span>
                    </span>
                    {onNavigateToCleaning && (
                      <button
                        onClick={onNavigateToCleaning}
                        className="text-indigo-400 hover:text-indigo-300 font-medium flex items-center space-x-1"
                      >
                        <span>Open in Data Cleaning</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* AI RECOMMENDATIONS (DATA QUALITY 2.0 STRUCTURED CARDS) */}
          {activeTab === 'ai' && (
            <div className="relative h-full">
              <AiRecommendationsPanel
                profile={profile}
                selectedTable={selectedTable}
                onInspectIssue={handleInspectIssue}
                onNavigateToCleaning={onNavigateToCleaning}
                onSwitchTab={tab => setActiveTab(tab)}
                aiInsightsText={aiRecommendations}
                isGeneratingAi={isGeneratingAi}
                onGenerateAi={generateAiRecommendations}
              />

              {/* Inspection Drawer when inspecting rows directly from AI tab */}
              {inspectingIssue && (
                <div className="fixed inset-y-0 right-0 z-50 w-full max-w-xl bg-slate-900 border-l border-slate-800 shadow-2xl flex flex-col">
                  <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/90">
                    <h3 className="font-semibold text-white text-sm flex items-center space-x-2">
                      <ListFilter className="w-4 h-4 text-rose-400" />
                      <span>Inspecting Affected Rows: {inspectingIssue.column}</span>
                    </h3>
                    <button onClick={() => setInspectingIssue(null)} className="text-slate-400 hover:text-white p-1 hover:bg-slate-800 rounded">
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex-1 overflow-auto p-4">
                    {isLoadingSamples ? (
                      <div className="flex flex-col items-center justify-center h-full text-slate-500 space-y-3">
                        <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
                        <span className="text-sm">Fetching affected rows (read-only)...</span>
                      </div>
                    ) : sampleRows.length === 0 ? (
                      <div className="flex flex-col items-center justify-center h-full text-slate-500 space-y-2">
                        <Info className="w-8 h-8 opacity-50" />
                        <span className="text-sm text-center">No sample rows could be fetched for this issue.<br/>Query execution might be limited or empty.</span>
                      </div>
                    ) : (
                      <div className="rounded-lg border border-slate-800 overflow-x-auto max-w-full">
                        <table className="w-full text-left text-xs whitespace-nowrap">
                          <thead className="bg-slate-950/80 text-slate-400">
                            <tr>
                              {Object.keys(sampleRows[0] || {}).slice(0, 8).map(k => (
                                <th key={k} className="px-3 py-2 font-semibold border-b border-slate-800">{k}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/50">
                            {sampleRows.map((row, rIdx) => (
                              <tr key={rIdx} className="hover:bg-slate-800/30">
                                {Object.keys(sampleRows[0] || {}).slice(0, 8).map((k, cIdx) => (
                                  <td key={cIdx} className={`px-3 py-2 ${k === inspectingIssue.column ? 'text-rose-300 font-medium bg-rose-500/5' : 'text-slate-300'}`}>
                                    {String(row[k] ?? 'NULL')}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                  <div className="p-3 border-t border-slate-800 bg-slate-950/90 text-xs text-slate-500 text-center flex items-center justify-between px-4">
                    <span className="flex items-center space-x-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Read-only sample view. Max 100 rows shown.</span>
                    </span>
                    {onNavigateToCleaning && (
                      <button
                        onClick={onNavigateToCleaning}
                        className="text-indigo-400 hover:text-indigo-300 font-medium flex items-center space-x-1"
                      >
                        <span>Open in Data Cleaning</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full bg-slate-950 overflow-hidden">
      <div className="flex-1 flex flex-col min-w-0 h-full relative overflow-hidden">
        {/* Header - Compact */}
        <div className="flex-shrink-0 border-b border-slate-800 bg-slate-900 px-6 py-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2.5 min-w-0">
              <div className="p-1.5 bg-emerald-500/10 rounded-lg shrink-0">
                <ShieldAlert className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-white flex items-center space-x-2 truncate">
                  <span className="shrink-0">Data Quality</span>
                  <span className="text-slate-600 shrink-0">/</span>
                  <span className="text-emerald-400 font-mono text-xs sm:text-sm truncate">{dataset?.name || selectedTable?.name || 'No Source Selected'}</span>
                </h2>
                <p className="text-[11px] text-slate-400 leading-none mt-0.5 hidden sm:block truncate">
                  Automated semantic profiling, consistency checking, and business rule validation.
                </p>
              </div>
            </div>
            {selectedTable && (
              <button
                onClick={() => loadProfile(selectedTable.schema, selectedTable.name)}
                disabled={isLoading}
                className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700 transition-colors disabled:opacity-50 flex items-center space-x-1.5 text-xs font-medium shrink-0 ml-3"
              >
                <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
                <span>Refresh Profile</span>
              </button>
            )}
          </div>
        </div>
        
        {/* Main Content Area */}
        <div className="flex-1 min-h-0 overflow-hidden relative flex flex-col">
          {renderContent()}
        </div>
      </div>
    </div>
  );
};
