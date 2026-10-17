import { TableDetailsResult } from '../types/database';

export interface SchemaLoadingCallbacks {
  onLoadingChange: (isLoading: boolean) => void;
  onErrorChange: (error: string | null) => void;
  onSuccess: (key: string, details: TableDetailsResult) => void;
}

export interface TableIdentifier {
  schema: string;
  name: string;
}

/**
 * SchemaLoadingManager
 *
 * Guarantees reliable, race-condition-free schema loading lifecycle management:
 * 1. Monotonically increasing request tokens ensure stale/out-of-order responses cannot overwrite state.
 * 2. Guaranteed finally cleanup prevents "Loading database table schema..." from getting stuck.
 * 3. Cache and selectedTable hits immediately clear loading state without dangling promises.
 * 4. Proper cancellation and unmount handling prevent memory leaks and post-unmount state updates.
 * 5. Distinctly separates schema loading state from query data loading and chart rendering.
 */
export class SchemaLoadingManager {
  private activeRequestId: number = 0;
  private isMounted: boolean = true;
  private cache: Record<string, TableDetailsResult> = {};
  private currentLoading: boolean = false;
  private lastCallbacks: SchemaLoadingCallbacks | null = null;

  constructor(initialCache: Record<string, TableDetailsResult> = {}) {
    this.cache = { ...initialCache };
    this.activeRequestId = 0;
    this.isMounted = true;
  }

  public getCache(): Record<string, TableDetailsResult> {
    return { ...this.cache };
  }

  public getCachedTable(key: string): TableDetailsResult | undefined {
    return this.cache[key];
  }

  public setCachedTable(key: string, details: TableDetailsResult): void {
    this.cache[key] = details;
  }

  public invalidateTable(key: string): void {
    delete this.cache[key];
  }

  public clearAllCache(): void {
    this.cache = {};
  }

  public getActiveRequestId(): number {
    return this.activeRequestId;
  }

  public isCurrentlyLoading(): boolean {
    return this.currentLoading;
  }

  public setIsMounted(mounted: boolean): void {
    this.isMounted = mounted;
    if (!mounted) {
      this.cancelPending(false);
    }
  }

  /**
   * Cancel any pending schema requests without triggering stale callbacks.
   */
  public cancelPending(notifyLoadingFalse: boolean = true): void {
    // Invalidate current request token
    this.activeRequestId++;
    if (this.currentLoading) {
      this.currentLoading = false;
      if (notifyLoadingFalse && this.lastCallbacks) {
        this.lastCallbacks.onLoadingChange(false);
      }
    }
  }

  /**
   * Request database table schema with guaranteed lifecycle resolution.
   */
  public async loadTableSchema(
    currentTable: TableIdentifier | null | undefined,
    selectedTable: TableDetailsResult | null | undefined,
    dataSourceMode: string,
    fetchFn: (schema: string, name: string) => Promise<TableDetailsResult | null | undefined>,
    callbacks: SchemaLoadingCallbacks
  ): Promise<void> {
    this.lastCallbacks = callbacks;

    // 1. Guard against non-database modes or missing target table
    if (dataSourceMode !== 'database' || !currentTable || !currentTable.name) {
      this.cancelPending(true);
      callbacks.onLoadingChange(false);
      callbacks.onErrorChange(null);
      return;
    }

    const key = `${currentTable.schema}.${currentTable.name}`;

    // 2. Parent prop match: If parent already supplied table details with columns
    if (
      selectedTable &&
      selectedTable.schema === currentTable.schema &&
      selectedTable.name === currentTable.name &&
      Array.isArray(selectedTable.columns) &&
      selectedTable.columns.length > 0
    ) {
      this.cancelPending(false);
      this.cache[key] = selectedTable;
      this.currentLoading = false;
      callbacks.onSuccess(key, selectedTable);
      callbacks.onErrorChange(null);
      callbacks.onLoadingChange(false);
      return;
    }

    // 3. Cache Hit: If this table schema is already cached
    const cached = this.cache[key];
    if (cached && Array.isArray(cached.columns) && cached.columns.length > 0) {
      this.cancelPending(false);
      this.currentLoading = false;
      callbacks.onSuccess(key, cached);
      callbacks.onErrorChange(null);
      callbacks.onLoadingChange(false);
      return;
    }

    // 4. Fresh Fetch: Allocate a new request ID token
    const requestId = ++this.activeRequestId;
    this.currentLoading = true;
    callbacks.onLoadingChange(true);
    callbacks.onErrorChange(null);

    try {
      const details = await fetchFn(currentTable.schema, currentTable.name);

      // Verify this request is still the active one and component remains mounted
      if (!this.isMounted || this.activeRequestId !== requestId) {
        return;
      }

      if (details && Array.isArray(details.columns) && details.columns.length > 0) {
        this.cache[key] = details;
        callbacks.onSuccess(key, details);
        callbacks.onErrorChange(null);
      } else {
        // Empty schema returned
        const errorMsg = `Database table "${currentTable.name}" has no visible columns or an empty schema.`;
        callbacks.onErrorChange(errorMsg);
      }
    } catch (err: any) {
      if (!this.isMounted || this.activeRequestId !== requestId) {
        return;
      }
      const errorMsg = err?.message || `Failed to load schema for table "${currentTable.name}".`;
      callbacks.onErrorChange(errorMsg);
    } finally {
      // Guaranteed cleanup: Only clear loading if this is still the active request
      if (this.isMounted && this.activeRequestId === requestId) {
        this.currentLoading = false;
        callbacks.onLoadingChange(false);
      }
    }
  }
}
