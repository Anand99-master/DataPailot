import { DiscoveredTable, TableColumnInfo, TableDetailsResult, QueryResult } from './database';

export type DataSourceType = 'DATABASE' | 'FILE';
export type FileType = 'CSV' | 'XLSX' | 'JSON';
export type ImportStatus = 'idle' | 'uploading' | 'processing' | 'validating' | 'ready' | 'failed';
export type ExportFormat = 'csv' | 'json' | 'xlsx';

export interface ColumnMetadata {
  name: string;
  dataType: 'text' | 'integer' | 'numeric' | 'boolean' | 'date' | 'timestamp' | 'unknown';
  originalType?: string;
  isNullable: boolean;
  nullCount: number;
  sampleValues: unknown[];
}

export interface NumericDistribution {
  min: number;
  q25: number;
  median: number;
  q75: number;
  max: number;
  avg: number;
  zeroCount: number;
}

export interface ColumnProfile {
  columnName: string;
  dataType: string;
  nullCount: number;
  nullPercentage: number;
  uniqueCount: number;
  uniquePercentage: number;
  min?: number | string | null;
  max?: number | string | null;
  average?: number | null;
  median?: number | null;
  standardDeviation?: number | null;
  shortestLength?: number | null;
  longestLength?: number | null;
  earliestDate?: string | null;
  latestDate?: string | null;
  numericDistribution?: NumericDistribution;
  sampleValues: unknown[];
  
  // Phase 14: Data Quality & Profiling 2.0
  missingCount?: number;
  missingPercentage?: number;
  emptyStringCount?: number;
  whitespaceCount?: number;
  duplicateCount?: number;
  duplicatePercentage?: number;
  outlierCount?: number;
  outlierPercentage?: number;
  typeConsistencyPercentage?: number;
  invalidDateCount?: number;
  futureDateCount?: number;
  zeroCount?: number;
  negativeCount?: number;
  qualityStatus?: 'Good' | 'Warning' | 'Critical';
  
  // Data Quality 2.0 Semantic & Consistency Extensions
  physicalType?: string;
  missingPct?: number;
  uniquePct?: number;
  semanticType?: SemanticType;
  semanticConfidence?: number;
  placeholderCount?: number;
  placeholderPercentage?: number;
  placeholderValues?: string[];
  categoricalVariants?: { canonical: string; variants: string[] }[];
  detectedDateFormats?: { format: string; count: number }[];
  numericFormatIssues?: { type: string; sample: string; count: number }[];
  
  // Phase 15.6: Large Dataset Profiling
  isEstimated?: boolean;
  estimateNote?: string;
}

export type SemanticType =
  | 'identifier'
  | 'email'
  | 'phone'
  | 'currency/price'
  | 'percentage'
  | 'quantity/count'
  | 'date'
  | 'timestamp'
  | 'date/timestamp'
  | 'category'
  | 'URL'
  | 'name/person'
  | 'geographic field'
  | 'free text'
  | 'unknown';

export interface HealthScoreContributor {
  category: string;
  pointsLost: number;
  reason: string;
}

export interface PotentialDuplicateEntity {
  column: string;
  label: 'Duplicate identifier' | 'Potential duplicate entity' | 'Repeated contact value' | 'Review recommended';
  duplicateGroupsCount: number;
  affectedRowCount: number;
  affectedPercentage: number;
  confidence: number;
  sampleValues: { value: string; count: number }[];
}

export interface BusinessRuleValidation {
  ruleName: string;
  ruleType: 'arithmetic' | 'comparison' | 'domain_range';
  columns: string[];
  formulaOrCondition: string;
  affectedRowCount: number;
  affectedPercentage: number;
  severity: 'Critical' | 'Warning' | 'Info';
  isInferred: boolean;
  requiresConfirmation: boolean;
  tolerance?: number;
  examples: {
    actual: Record<string, unknown>;
    expected?: string | number;
    difference?: number;
  }[];
}

export interface CategoricalInconsistencyGroup {
  column: string;
  groups: { canonical: string; variants: string[]; totalCount: number }[];
}

export interface DateConsistencyReport {
  column: string;
  mixedFormats: { format: string; count: number; percentage: number }[];
  recommendedFormat: string;
}

export interface QualityIssue {
  severity: 'Critical' | 'Warning' | 'Info';
  column: string;
  issue: string;
  affectedRowCount: number;
  affectedPercentage: number;
  recommendedAction: string;
  sampleValues?: unknown[];

  // Data Quality 2.0 Details
  issueType?: string;
  category?: 'semantic' | 'consistency' | 'business_rules' | 'missing' | 'duplicates' | 'numeric' | 'dates' | 'outliers';
  whyItMatters?: string;
  confidence?: number;
  isDeterministic?: boolean;
  actualValue?: string | number;
  expectedValue?: string | number;
  tolerance?: number;
  maskedSampleValues?: string[];
  remediation?: {
    transformType: string;
    suggestedParams: Record<string, unknown>;
    description: string;
  };
}

export interface DataProfile {
  datasetId: string;
  datasetName: string;
  totalRows: number;
  totalColumns: number;
  profiledAt: string;
  columns: Record<string, ColumnProfile>;
  
  // Phase 14: Data Quality & Profiling 2.0
  overallQualityScore?: number;
  qualityScoreCategory?: 'Excellent' | 'Good' | 'Fair' | 'Poor';
  issues?: QualityIssue[];
  duplicateRowCount?: number;
  duplicateRowPercentage?: number;

  // Phase 15.6: Large Dataset Performance Profiling
  rowsAnalyzed?: number;
  rowsSampled?: number;
  isSampled?: boolean;
  samplePercentage?: number;
  analysisMode?: 'Exact' | 'Sampled';

  // Data Quality 2.0 Semantic & Business Validation
  healthScoreContributors?: HealthScoreContributor[];
  potentialDuplicateEntities?: PotentialDuplicateEntity[];
  businessRules?: BusinessRuleValidation[];
  categoricalInconsistencies?: CategoricalInconsistencyGroup[];
  dateConsistency?: DateConsistencyReport[];
}

export interface DataPreview {
  datasetId: string;
  datasetName: string;
  fileType: FileType;
  rowCount: number;
  totalRows?: number;
  columnCount: number;
  columns: ColumnMetadata[];
  rows: Record<string, unknown>[];
  previewRowCount: number;
}

export interface ImportedDataset {
  datasetId: string;
  workspaceId?: string;
  projectId?: string;
  sourceType: DataSourceType;
  sourceName: string;
  fileType: FileType;
  rowCount: number;
  columns: ColumnMetadata[];
  schema: string;
  name: string;
  tableName: string;
  previewRows: Record<string, unknown>[];
  importTimestamp: string;
  status: ImportStatus;
  sheets?: string[];
  selectedSheet?: string;
  fileSize?: number;
  profile?: DataProfile;
  error?: string;
  sourceDatabaseType?: string;
  sourceConnectionId?: string;
  sourceSchema?: string;
  sourceTable?: string;
  isDerived?: boolean;
  parentDatasetId?: string;
}

export interface DataSource {
  id: string;
  type: DataSourceType;
  name: string;
  description?: string;
  status: 'ready' | 'loading' | 'error' | 'uploading' | 'processing' | 'validating' | 'failed';
  fileType?: FileType;
  fileSize?: number;
  rowCount?: number;
  columnCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface OperationSupportStatus {
  operation: string;
  category: string;
  status: 'SUPPORTED' | 'UNSUPPORTED' | 'NOT APPLICABLE';
  reason?: string;
}

export interface ImportValidationResult {
  isValid: boolean;
  fileType?: FileType;
  fileName: string;
  fileSize: number;
  rowCount?: number;
  columnCount?: number;
  sheets?: string[];
  selectedSheet?: string;
  suggestedDatasetName?: string;
  columns?: ColumnMetadata[];
  previewRows?: Record<string, unknown>[];
  error?: string;
  warnings?: string[];
}

export interface BatchSheetResult {
  sheetName: string;
  datasetName: string;
  status: 'success' | 'failed' | 'skipped';
  datasetId?: string;
  tableName?: string;
  rowCount?: number;
  columnCount?: number;
  error?: string;
  reason?: string;
  dataset?: ImportedDataset;
}

export interface BatchImportResult {
  success: boolean;
  totalDetected: number;
  totalProcessed: number;
  totalImported: number;
  totalFailed: number;
  totalSkipped: number;
  results: BatchSheetResult[];
  datasets: ImportedDataset[];
  summary: string;
}
