import {
  DatabaseConnectionParams,
  ConnectionTestResult,
  SanitizedConnectionInfo,
  DiscoveredTable,
  TableDetailsResult,
  DatabaseRelationship,
  QueryExecutionResult,
  AiSqlGenerationResult,
  AiExplainSqlResult,
  AiExplainResultsResult,
  AiFixSqlResult,
  AiStatus,
  AiProviderCapabilities,
  SanitizedAiProviderConfig,
  AiModelInfo,
  SavedDatabaseConnection,
  SaveConnectionInput,
  UpdateSavedConnectionInput
} from '../types/database';

export class DatabaseApiClient {
  private static workspaceId: string = (typeof localStorage !== 'undefined' && localStorage.getItem('datapilot_active_workspace_id')) || 'ws_primary';
  private static projectId: string | null = (typeof localStorage !== 'undefined' && localStorage.getItem('datapilot_active_project_id')) || null;

  public static setWorkspaceId(id: string) {
    this.workspaceId = id;
  }

  public static getWorkspaceId(): string {
    return this.workspaceId;
  }

  public static setProjectId(id: string | null) {
    this.projectId = id && id.trim() && id !== 'null' && id !== 'undefined' ? id.trim() : null;
  }

  public static getProjectId(): string | null {
    return this.projectId;
  }

  private static getHeaders(extraHeaders: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = {
      'x-workspace-id': this.workspaceId,
      ...extraHeaders
    };
    if (this.projectId) {
      headers['x-project-id'] = this.projectId;
    }
    return headers;
  }

  private static async handleResponse<T>(res: Response): Promise<T> {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `HTTP error ${res.status}`);
    }
    return data;
  }

  public static async testConnection(params: DatabaseConnectionParams): Promise<ConnectionTestResult> {
    const res = await fetch('/api/database/test', {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(params)
    });
    return this.handleResponse<ConnectionTestResult>(res);
  }

  public static async connect(params: DatabaseConnectionParams): Promise<SanitizedConnectionInfo> {
    const res = await fetch('/api/database/connect', {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(params)
    });
    const data = await this.handleResponse<{ success: boolean; connection: SanitizedConnectionInfo }>(res);
    return data.connection;
  }

  public static async disconnect(): Promise<void> {
    const res = await fetch('/api/database/disconnect', {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' })
    });
    await this.handleResponse(res);
  }

  public static async getStatus(): Promise<{ isConnected: boolean; connection: SanitizedConnectionInfo | null }> {
    const res = await fetch('/api/database/status', {
      headers: this.getHeaders()
    });
    return this.handleResponse(res);
  }

  public static async getSavedConnections(): Promise<SavedDatabaseConnection[]> {
    const res = await fetch('/api/database/saved-connections', {
      headers: this.getHeaders()
    });
    const data = await this.handleResponse<{ success: boolean; connections: SavedDatabaseConnection[]; count: number }>(res);
    return data.connections;
  }

  public static async saveConnection(input: SaveConnectionInput): Promise<SavedDatabaseConnection> {
    const res = await fetch('/api/database/saved-connections', {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(input)
    });
    const data = await this.handleResponse<{ success: boolean; connection: SavedDatabaseConnection }>(res);
    return data.connection;
  }

  public static async updateSavedConnection(id: string, input: UpdateSavedConnectionInput): Promise<SavedDatabaseConnection> {
    const res = await fetch(`/api/database/saved-connections/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(input)
    });
    const data = await this.handleResponse<{ success: boolean; connection: SavedDatabaseConnection }>(res);
    return data.connection;
  }

  public static async deleteSavedConnection(id: string): Promise<void> {
    const res = await fetch(`/api/database/saved-connections/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.getHeaders()
    });
    await this.handleResponse(res);
  }

  public static async connectSavedConnection(id: string): Promise<SanitizedConnectionInfo> {
    const res = await fetch(`/api/database/saved-connections/${encodeURIComponent(id)}/connect`, {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' })
    });
    const data = await this.handleResponse<{ success: boolean; connection: SanitizedConnectionInfo }>(res);
    return data.connection;
  }

  public static async getSchemas(): Promise<string[]> {
    const res = await fetch('/api/database/schemas', {
      headers: this.getHeaders()
    });
    const data = await this.handleResponse<{ success: boolean; schemas: string[]; count: number }>(res);
    return data.schemas;
  }

  public static async getTables(schema?: string): Promise<DiscoveredTable[]> {
    const url = schema ? `/api/database/tables?schema=${encodeURIComponent(schema)}` : '/api/database/tables';
    const res = await fetch(url, {
      headers: this.getHeaders()
    });
    const data = await this.handleResponse<{ success: boolean; tables: DiscoveredTable[]; count: number }>(res);
    return data.tables;
  }

  public static async getTableDetails(schema: string, tableName: string): Promise<TableDetailsResult> {
    const res = await fetch(`/api/database/tables/${encodeURIComponent(schema)}/${encodeURIComponent(tableName)}`, {
      headers: this.getHeaders()
    });
    const data = await this.handleResponse<{ success: boolean; table: TableDetailsResult }>(res);
    return data.table;
  }

  public static async getDataQualityProfile(schema: string, tableName: string): Promise<any> {
    const res = await fetch(`/api/quality/profile/${encodeURIComponent(schema)}/${encodeURIComponent(tableName)}`, {
      headers: this.getHeaders()
    });
    const data = await this.handleResponse<{ success: boolean; profile: any }>(res);
    return data.profile;
  }

  public static async refreshSchema(schema?: string): Promise<{
    tables: DiscoveredTable[];
    relationships: DatabaseRelationship[];
    tableCount: number;
    relationshipCount: number;
  }> {
    const res = await fetch('/api/database/refresh', {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ schema })
    });
    return this.handleResponse(res);
  }

  public static async getRelationships(schema?: string): Promise<DatabaseRelationship[]> {
    const url = schema ? `/api/database/relationships?schema=${encodeURIComponent(schema)}` : '/api/database/relationships';
    const res = await fetch(url, {
      headers: this.getHeaders()
    });
    const data = await this.handleResponse<{ success: boolean; relationships: DatabaseRelationship[] }>(res);
    return data.relationships;
  }

  public static async executeQuery(
    sql: string,
    maxRows = 1000,
    signal?: AbortSignal
  ): Promise<QueryExecutionResult> {
    const startTime = Date.now();
    try {
      const res = await fetch('/api/database/query', {
        method: 'POST',
        headers: this.getHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ sql, maxRows }),
        signal
      });
      const data = await this.handleResponse<{
        success: boolean;
        result: {
          query: string;
          columns: { name: string; dataType: string }[];
          rows: Record<string, unknown>[];
          rowCount: number;
          executionTimeMs: number;
          isTruncated?: boolean;
          totalAvailableRows?: number;
          status: 'success';
        };
      }>(res);

      return {
        query: sql,
        columns: data.result.columns,
        rows: data.result.rows,
        rowCount: data.result.rowCount,
        executionTimeMs: data.result.executionTimeMs,
        isTruncated: data.result.isTruncated,
        totalAvailableRows: data.result.totalAvailableRows,
        status: 'success',
        timestamp: new Date()
      };
    } catch (err: any) {
      if (err.name === 'AbortError' || signal?.aborted) {
        return {
          query: sql,
          columns: [],
          rows: [],
          rowCount: 0,
          executionTimeMs: Date.now() - startTime,
          status: 'cancelled',
          errorMessage: 'Query execution was cancelled by user.',
          timestamp: new Date()
        };
      }

      return {
        query: sql,
        columns: [],
        rows: [],
        rowCount: 0,
        executionTimeMs: Date.now() - startTime,
        status: 'error',
        errorMessage: err.message || 'Failed to execute query',
        timestamp: new Date()
      };
    }
  }

  // AI Assistant & Provider Services
  public static async getAiStatus(): Promise<AiStatus & { providerId?: string; providerName?: string; config?: SanitizedAiProviderConfig; providers?: AiProviderCapabilities[] }> {
    const res = await fetch('/api/database/ai/status', {
      headers: this.getHeaders()
    });
    const data = await this.handleResponse<{
      success: boolean;
      configured: boolean;
      model: string;
      providerId?: string;
      providerName?: string;
      config?: SanitizedAiProviderConfig;
      providers?: AiProviderCapabilities[];
    }>(res);
    return {
      configured: Boolean(data.configured),
      model: data.model || 'gemini-3.8-flash',
      providerId: data.providerId || 'gemini',
      providerName: data.providerName || 'Google Gemini',
      config: data.config,
      providers: data.providers
    };
  }

  public static async getAiModels(providerId?: string, baseUrl?: string): Promise<AiModelInfo[]> {
    const params = new URLSearchParams();
    if (providerId) params.set('providerId', providerId);
    if (baseUrl) params.set('baseUrl', baseUrl);

    const res = await fetch(`/api/database/ai/models?${params.toString()}`, {
      headers: this.getHeaders()
    });
    const data = await this.handleResponse<{ success: boolean; models: AiModelInfo[] }>(res);
    return data.models || [];
  }

  public static async testAiProvider(data: {
    providerId: string;
    model?: string;
    apiKey?: string;
    baseUrl?: string;
  }): Promise<{ success: boolean; latencyMs?: number; error?: string }> {
    const res = await fetch('/api/database/ai/test-provider', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...this.getHeaders()
      },
      body: JSON.stringify(data)
    });
    return await this.handleResponse<{ success: boolean; latencyMs?: number; error?: string }>(res);
  }

  public static async saveAiProvider(data: {
    providerId: string;
    model: string;
    apiKey?: string;
    baseUrl?: string;
  }): Promise<SanitizedAiProviderConfig> {
    const res = await fetch('/api/database/ai/save-provider', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...this.getHeaders()
      },
      body: JSON.stringify(data)
    });
    const result = await this.handleResponse<{ success: boolean; config: SanitizedAiProviderConfig }>(res);
    return result.config;
  }

  public static async generateSqlWithAi(
    question: string,
    selectedTable?: { schema: string; name: string; datasetId?: string },
    conversationHistory?: { role: 'user' | 'assistant'; content: string; sql?: string }[],
    datasetId?: string,
    sourceType?: 'CONNECTED_DATABASE' | 'IMPORTED_DATASET',
    options?: { executeImmediately?: boolean; correlationId?: string; signal?: AbortSignal }
  ): Promise<AiSqlGenerationResult> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (options?.correlationId) {
      headers['X-Correlation-Id'] = options.correlationId;
    }
    const res = await fetch('/api/database/ai/generate-sql', {
      method: 'POST',
      headers: this.getHeaders(headers),
      signal: options?.signal,
      body: JSON.stringify({
        question,
        selectedTable,
        conversationHistory,
        datasetId,
        sourceType,
        executeImmediately: options?.executeImmediately
      })
    });
    const data = await this.handleResponse<{ success: boolean; data: AiSqlGenerationResult }>(res);
    return data.data;
  }

  public static async cancelAiOperation(correlationId: string): Promise<boolean> {
    try {
      const res = await fetch('/api/database/ai/cancel', {
        method: 'POST',
        headers: this.getHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ correlationId })
      });
      const data = await res.json();
      return Boolean(data.success && data.cancelled);
    } catch {
      return false;
    }
  }

  public static async explainSqlWithAi(sql: string): Promise<AiExplainSqlResult> {
    const res = await fetch('/api/database/ai/explain-sql', {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ sql })
    });
    const data = await this.handleResponse<{ success: boolean; data: AiExplainSqlResult }>(res);
    return data.data;
  }

  public static async explainResultsWithAi(
    query: string,
    columns: { name: string; type?: string }[],
    rows: Record<string, unknown>[],
    rowCount: number,
    executionTimeMs: number
  ): Promise<AiExplainResultsResult> {
    const res = await fetch('/api/database/ai/explain-results', {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ query, columns, rows, rowCount, executionTimeMs })
    });
    const data = await this.handleResponse<{ success: boolean; data: AiExplainResultsResult }>(res);
    return data.data;
  }

  public static async fixSqlWithAi(failedSql: string, errorMessage: string): Promise<AiFixSqlResult> {
    const res = await fetch('/api/database/ai/fix-error', {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ failedSql, errorMessage })
    });
    const data = await this.handleResponse<{ success: boolean; data: AiFixSqlResult }>(res);
    return data.data;
  }

  public static async generateDashboardWithAi(prompt: string): Promise<{
    dashboardTitle: string;
    dashboardDescription: string;
    widgets: {
      title: string;
      description: string;
      chartType: any;
      colSpan: 3 | 4 | 6 | 8 | 12;
      height: number;
      sql: string;
      sourceTable?: string;
      explanation: string;
    }[];
    warnings: string[];
  }> {
    const res = await fetch('/api/database/ai/generate-dashboard', {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prompt })
    });
    const data = await this.handleResponse<{ success: boolean; data: any }>(res);
    return data.data;
  }

  public static async generateDashboardInsightsWithAi(
    dashboardName: string,
    widgetSummaries: any[]
  ): Promise<{
    insights: {
      id: string;
      title: string;
      text: string;
      type: 'trend' | 'outlier' | 'benchmark' | 'metric';
      widgetSourceTitle?: string;
      evidence?: string;
    }[];
  }> {
    const res = await fetch('/api/database/ai/dashboard-insights', {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ dashboardName, widgetSummaries })
    });
    const data = await this.handleResponse<{ success: boolean; data: any }>(res);
    return data.data;
  }


  public static async generateAnalysis(method: string, ...args: any[]): Promise<any> {
    const res = await fetch('/api/database/analysis/generate', {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ method, args })
    });
    const data = await this.handleResponse<{ result: any }>(res);
    return data.result;
  }

  public static async getFilterValues(
    column: string,
    table?: string,
    schema?: string
  ): Promise<{ values: string[]; column: string; table: string | null }> {
    const params = new URLSearchParams({ column });
    if (table) params.append('table', table);
    if (schema) params.append('schema', schema);
    const res = await fetch(`/api/database/filter-values?${params.toString()}`, {
      headers: this.getHeaders()
    });
    const data = await this.handleResponse<{
      success: boolean;
      values: string[];
      column: string;
      table: string | null;
    }>(res);
    return {
      values: data.values || [],
      column: data.column,
      table: data.table
    };
  }
}
