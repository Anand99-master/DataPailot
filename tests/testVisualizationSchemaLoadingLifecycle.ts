import { SchemaLoadingManager } from '../src/services/schemaLoadingManager';
import { TableDetailsResult } from '../src/types/database';

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
}

export async function runVisualizationSchemaLoadingLifecycleTests() {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  const assertTest = (name: string, condition: boolean, errorMsg: string) => {
    try {
      assert(condition, errorMsg);
      results.push({ name, passed: true });
    } catch (e: any) {
      results.push({ name, passed: false, error: e.message });
    }
  };

  console.log('--- 72. VISUALIZATION WORKSPACE SCHEMA LOADING STATE, LIFECYCLE & STALE OVERLAY PREVENTION MATRIX ---');

  const mockTableDetailsA: TableDetailsResult = {
    schema: 'public',
    name: 'users',
    type: 'TABLE',
    columnCount: 3,
    columns: [
      { name: 'id', dataType: 'integer', isNullable: false, isPrimaryKey: true, isForeignKey: false },
      { name: 'username', dataType: 'text', isNullable: false, isPrimaryKey: false, isForeignKey: false },
      { name: 'created_at', dataType: 'timestamp', isNullable: true, isPrimaryKey: false, isForeignKey: false }
    ],
    outgoingRelationships: [],
    incomingRelationships: [],
    approximateRowCount: 1250
  };

  const mockTableDetailsB: TableDetailsResult = {
    schema: 'public',
    name: 'orders',
    type: 'TABLE',
    columnCount: 3,
    columns: [
      { name: 'order_id', dataType: 'integer', isNullable: false, isPrimaryKey: true, isForeignKey: false },
      { name: 'amount', dataType: 'numeric', isNullable: false, isPrimaryKey: false, isForeignKey: false },
      { name: 'status', dataType: 'text', isNullable: false, isPrimaryKey: false, isForeignKey: false }
    ],
    outgoingRelationships: [],
    incomingRelationships: [],
    approximateRowCount: 5400
  };

  // =========================================================================
  // 1. SUCCESSFUL SCHEMA LOAD LIFECYCLE
  // =========================================================================
  {
    const manager = new SchemaLoadingManager();
    const loadingStates: boolean[] = [];
    let receivedError: string | null = 'stale_error';
    let successKey: string | null = null;
    let successDetails: TableDetailsResult | null = null;

    await manager.loadTableSchema(
      { schema: 'public', name: 'users' },
      null,
      'database',
      async (_schema, _name) => {
        return mockTableDetailsA;
      },
      {
        onLoadingChange: (loading) => loadingStates.push(loading),
        onErrorChange: (err) => { receivedError = err; },
        onSuccess: (key, details) => {
          successKey = key;
          successDetails = details;
        }
      }
    );

    assertTest(
      '1.1 Successful schema load transitions loading true -> false',
      loadingStates.length === 2 && loadingStates[0] === true && loadingStates[1] === false,
      `Expected [true, false] but got ${JSON.stringify(loadingStates)}`
    );
    assertTest(
      '1.2 Successful schema load clears any previous schema error',
      receivedError === null,
      `Expected receivedError to be null, got ${receivedError}`
    );
    assertTest(
      '1.3 Successful schema load caches details with correct key',
      successKey === 'public.users' && successDetails?.name === 'users',
      `Expected key 'public.users', got ${successKey}`
    );
    assertTest(
      '1.4 Manager state isCurrentlyLoading is false after completion',
      manager.isCurrentlyLoading() === false,
      `Expected isCurrentlyLoading to be false`
    );
    assertTest(
      '1.5 Cache contains the fetched table schema',
      Boolean(manager.getCachedTable('public.users')),
      `Expected table in manager cache`
    );
  }

  // =========================================================================
  // 2. SCHEMA ERROR LIFECYCLE & GUARANTEED FINALLY CLEANUP
  // =========================================================================
  {
    const manager = new SchemaLoadingManager();
    const loadingStates: boolean[] = [];
    let receivedError: string | null = null;
    let successCalled = false;

    await manager.loadTableSchema(
      { schema: 'public', name: 'missing_table' },
      null,
      'database',
      async () => {
        throw new Error('Connection timeout while introspecting table schema');
      },
      {
        onLoadingChange: (loading) => loadingStates.push(loading),
        onErrorChange: (err) => { receivedError = err; },
        onSuccess: () => { successCalled = true; }
      }
    );

    assertTest(
      '2.1 Schema load failure transitions loading true -> false via guaranteed finally',
      loadingStates.length === 2 && loadingStates[0] === true && loadingStates[1] === false,
      `Expected [true, false] but got ${JSON.stringify(loadingStates)}`
    );
    assertTest(
      '2.2 Schema error message is properly captured and reported',
      receivedError !== null && receivedError.includes('Connection timeout'),
      `Expected error with timeout, got: ${receivedError}`
    );
    assertTest(
      '2.3 Success callback is not called on error',
      !successCalled,
      `Expected onSuccess not to be called`
    );
    assertTest(
      '2.4 Manager isCurrentlyLoading is false after error',
      manager.isCurrentlyLoading() === false,
      `Expected isCurrentlyLoading to be false`
    );
    assertTest(
      '2.5 Cache does not store invalid entry on failure',
      manager.getCachedTable('public.missing_table') === undefined,
      `Expected missing_table not to be cached`
    );
  }

  // =========================================================================
  // 3. EMPTY SCHEMA RESULT HANDLING
  // =========================================================================
  {
    const manager = new SchemaLoadingManager();
    const loadingStates: boolean[] = [];
    let receivedError: string | null = null;

    // Table with 0 columns
    await manager.loadTableSchema(
      { schema: 'public', name: 'empty_table' },
      null,
      'database',
      async () => ({
        schema: 'public',
        name: 'empty_table',
        type: 'TABLE',
        columnCount: 0,
        columns: [],
        outgoingRelationships: [],
        incomingRelationships: [],
        approximateRowCount: 0
      }),
      {
        onLoadingChange: (loading) => loadingStates.push(loading),
        onErrorChange: (err) => { receivedError = err; },
        onSuccess: () => {}
      }
    );

    assertTest(
      '3.1 Empty schema clears loading state immediately (loading -> false)',
      loadingStates[loadingStates.length - 1] === false,
      `Expected final loading state to be false, got ${JSON.stringify(loadingStates)}`
    );
    assertTest(
      '3.2 Empty schema sets clear user-facing error message',
      Boolean(receivedError && receivedError.includes('no visible columns or an empty schema')),
      `Expected empty schema warning, got: ${receivedError}`
    );
    assertTest(
      '3.3 Manager loading state is false after empty schema',
      manager.isCurrentlyLoading() === false,
      `Expected isCurrentlyLoading to be false`
    );
  }

  // =========================================================================
  // 4. CONCURRENT / RACING REQUESTS (TOKEN-BASED SUPERSESSION)
  // =========================================================================
  {
    const manager = new SchemaLoadingManager();
    const successfulKeys: string[] = [];
    const loadingHistory: boolean[] = [];

    // Slow Request 1 for 'users' (resolves in 60ms)
    const p1 = manager.loadTableSchema(
      { schema: 'public', name: 'users' },
      null,
      'database',
      () => new Promise((resolve) => setTimeout(() => resolve(mockTableDetailsA), 60)),
      {
        onLoadingChange: (loading) => loadingHistory.push(loading),
        onErrorChange: () => {},
        onSuccess: (key) => successfulKeys.push(key)
      }
    );

    // Fast Request 2 for 'orders' issued shortly after (resolves in 15ms)
    await new Promise(r => setTimeout(r, 5));
    const p2 = manager.loadTableSchema(
      { schema: 'public', name: 'orders' },
      null,
      'database',
      () => new Promise((resolve) => setTimeout(() => resolve(mockTableDetailsB), 15)),
      {
        onLoadingChange: (loading) => loadingHistory.push(loading),
        onErrorChange: () => {},
        onSuccess: (key) => successfulKeys.push(key)
      }
    );

    await Promise.all([p1, p2]);

    assertTest(
      '4.1 Newer request supersedes older request and only latest updates state',
      successfulKeys.length === 1 && successfulKeys[0] === 'public.orders',
      `Expected only ['public.orders'], got ${JSON.stringify(successfulKeys)}`
    );
    assertTest(
      '4.2 Loading state ends in false after concurrent resolution',
      loadingHistory[loadingHistory.length - 1] === false,
      `Expected final loading state false, got ${JSON.stringify(loadingHistory)}`
    );
    assertTest(
      '4.3 Stale request did not overwrite cache for active request',
      manager.getCachedTable('public.orders')?.name === 'orders',
      `Expected orders in cache`
    );
    assertTest(
      '4.4 Manager isCurrentlyLoading is false after all concurrent requests complete',
      manager.isCurrentlyLoading() === false,
      `Expected isCurrentlyLoading to be false`
    );
  }

  // =========================================================================
  // 5. CACHE HIT LIFECYCLE (INSTANT RESOLUTION WITHOUT DANGLING LOADING)
  // =========================================================================
  {
    const manager = new SchemaLoadingManager({ 'public.users': mockTableDetailsA });
    let fetchCalled = false;
    const loadingStates: boolean[] = [];
    let receivedKey: string | null = null;

    await manager.loadTableSchema(
      { schema: 'public', name: 'users' },
      null,
      'database',
      async () => {
        fetchCalled = true;
        return mockTableDetailsA;
      },
      {
        onLoadingChange: (loading) => loadingStates.push(loading),
        onErrorChange: () => {},
        onSuccess: (key) => { receivedKey = key; }
      }
    );

    assertTest(
      '5.1 Cache hit does not execute fetch function',
      !fetchCalled,
      `Expected fetchFn not to be called`
    );
    assertTest(
      '5.2 Cache hit immediately guarantees loading is false',
      loadingStates.length === 1 && loadingStates[0] === false,
      `Expected [false], got ${JSON.stringify(loadingStates)}`
    );
    assertTest(
      '5.3 Cache hit immediately resolves target table',
      receivedKey === 'public.users',
      `Expected key 'public.users', got ${receivedKey}`
    );
  }

  // =========================================================================
  // 6. PARENT PROP MATCH (selectedTable PROP MATCHES CURRENT TABLE)
  // =========================================================================
  {
    const manager = new SchemaLoadingManager();
    let fetchCalled = false;
    const loadingStates: boolean[] = [];

    await manager.loadTableSchema(
      { schema: 'public', name: 'users' },
      mockTableDetailsA,
      'database',
      async () => {
        fetchCalled = true;
        return mockTableDetailsA;
      },
      {
        onLoadingChange: (loading) => loadingStates.push(loading),
        onErrorChange: () => {},
        onSuccess: () => {}
      }
    );

    assertTest(
      '6.1 Matching selectedTable prop does not trigger remote fetch',
      !fetchCalled,
      `Expected fetchFn not to be called`
    );
    assertTest(
      '6.2 Matching selectedTable prop immediately sets loading to false',
      loadingStates.includes(false),
      `Expected loading false in ${JSON.stringify(loadingStates)}`
    );
    assertTest(
      '6.3 Matching selectedTable is stored in cache',
      manager.getCachedTable('public.users')?.name === 'users',
      `Expected users in cache`
    );
  }

  // =========================================================================
  // 7. COMPONENT UNMOUNT & CANCELLATION HANDLING
  // =========================================================================
  {
    const manager = new SchemaLoadingManager();
    let unmounted = false;
    let postUnmountSuccessCalled = false;
    let postUnmountErrorCalled = false;
    const loadingStates: boolean[] = [];

    const pendingPromise = manager.loadTableSchema(
      { schema: 'public', name: 'users' },
      null,
      'database',
      () => new Promise((resolve) => setTimeout(() => resolve(mockTableDetailsA), 40)),
      {
        onLoadingChange: (loading) => loadingStates.push(loading),
        onErrorChange: () => {
          if (unmounted) postUnmountErrorCalled = true;
        },
        onSuccess: () => {
          if (unmounted) postUnmountSuccessCalled = true;
        }
      }
    );

    // Simulate component unmount during in-flight request
    unmounted = true;
    manager.setIsMounted(false);

    await pendingPromise;

    assertTest(
      '7.1 Unmounted component does not trigger onSuccess callback post-unmount',
      !postUnmountSuccessCalled,
      `Expected onSuccess not to be called post-unmount`
    );
    assertTest(
      '7.2 Unmounted component does not trigger onErrorChange callback post-unmount',
      !postUnmountErrorCalled,
      `Expected onErrorChange not to be called post-unmount`
    );
    assertTest(
      '7.3 Unmounting clears manager loading state',
      manager.isCurrentlyLoading() === false,
      `Expected isCurrentlyLoading false on unmount`
    );
  }

  // =========================================================================
  // 8. RELOAD & INVALIDATION (FRESH RE-FETCH CYCLE)
  // =========================================================================
  {
    const manager = new SchemaLoadingManager({ 'public.users': mockTableDetailsA });
    assertTest('8.1 Table is initially in cache', Boolean(manager.getCachedTable('public.users')), 'Expected cached table');

    // Invalidate for refresh/reload
    manager.invalidateTable('public.users');
    assertTest('8.2 Invalidation removes table from cache', manager.getCachedTable('public.users') === undefined, 'Expected empty cache for users');

    let freshFetchCalled = false;
    const loadingStates: boolean[] = [];

    await manager.loadTableSchema(
      { schema: 'public', name: 'users' },
      null,
      'database',
      async () => {
        freshFetchCalled = true;
        return mockTableDetailsA;
      },
      {
        onLoadingChange: (loading) => loadingStates.push(loading),
        onErrorChange: () => {},
        onSuccess: () => {}
      }
    );

    assertTest('8.3 Fresh fetch is executed after invalidation', freshFetchCalled, 'Expected fetchFn to be called');
    assertTest(
      '8.4 Reload lifecycle properly turns loading on then off',
      loadingStates[0] === true && loadingStates[loadingStates.length - 1] === false,
      `Expected [true, ..., false], got ${JSON.stringify(loadingStates)}`
    );
    assertTest('8.5 Re-fetched table is stored back into cache', Boolean(manager.getCachedTable('public.users')), 'Expected cached table');
  }

  // =========================================================================
  // 9. NON-DATABASE MODE & NULL TABLE GUARDS
  // =========================================================================
  {
    const manager = new SchemaLoadingManager();
    const loadingStates: boolean[] = [];

    await manager.loadTableSchema(
      null,
      null,
      'database',
      async () => mockTableDetailsA,
      {
        onLoadingChange: (loading) => loadingStates.push(loading),
        onErrorChange: () => {},
        onSuccess: () => {}
      }
    );

    assertTest(
      '9.1 Null table immediately sets loading to false',
      loadingStates[0] === false,
      `Expected loading false, got ${JSON.stringify(loadingStates)}`
    );

    const loadingStatesImported: boolean[] = [];
    await manager.loadTableSchema(
      { schema: 'main', name: 'sales' },
      null,
      'imported',
      async () => mockTableDetailsA,
      {
        onLoadingChange: (loading) => loadingStatesImported.push(loading),
        onErrorChange: () => {},
        onSuccess: () => {}
      }
    );

    assertTest(
      '9.2 Imported mode immediately sets loading to false',
      loadingStatesImported[0] === false,
      `Expected loading false for imported mode, got ${JSON.stringify(loadingStatesImported)}`
    );
  }

  // =========================================================================
  // 10. UI OVERLAY SEPARATION VALIDATION
  // =========================================================================
  {
    // Validate logic for showing "Loading database table schema..." vs "Querying and aggregating..."
    function shouldShowSchemaLoadingOverlay(isLoadingTableDetails: boolean): boolean {
      return isLoadingTableDetails;
    }

    function shouldShowQueryLoadingOverlay(isLoadingTableDetails: boolean, isQueryLoading: boolean): boolean {
      return !isLoadingTableDetails && isQueryLoading;
    }

    function getOverlayMessage(isLoadingTableDetails: boolean, isQueryLoading: boolean): string | null {
      if (shouldShowSchemaLoadingOverlay(isLoadingTableDetails)) {
        return 'Loading database table schema...';
      }
      if (shouldShowQueryLoadingOverlay(isLoadingTableDetails, isQueryLoading)) {
        return 'Querying and aggregating database table...';
      }
      return null;
    }

    // State A: Schema is actively fetching
    assertTest(
      '10.1 Schema loading shows schema overlay',
      getOverlayMessage(true, false) === 'Loading database table schema...',
      'Expected schema loading message'
    );

    // State B: Schema completed, query is running
    assertTest(
      '10.2 When schema loading finishes and query is running, schema overlay is NOT visible',
      getOverlayMessage(false, true) === 'Querying and aggregating database table...',
      'Expected query loading message, not schema loading'
    );

    // State C: Both completed, chart visible
    assertTest(
      '10.3 When both schema and query are done, no loading overlay is shown',
      getOverlayMessage(false, false) === null,
      'Expected null overlay message'
    );

    // State D: Query running does NOT cause schema loading text to appear
    assertTest(
      '10.4 Query loading cannot display "Loading database table schema..." when isLoadingTableDetails is false',
      getOverlayMessage(false, true) !== 'Loading database table schema...',
      'Should not show schema text during query loading'
    );
  }

  console.log(`\nResults: ${results.filter(r => r.passed).length}/${results.length} passed.`);
  return results;
}

if (process.argv[1]?.endsWith('testVisualizationSchemaLoadingLifecycle.ts')) {
  runVisualizationSchemaLoadingLifecycleTests().then(results => {
    const failed = results.filter(r => !r.passed);
    if (failed.length > 0) {
      console.error(`${failed.length} test(s) failed.`);
      process.exit(1);
    } else {
      console.log('All Visualization Schema Loading Lifecycle tests passed!');
      process.exit(0);
    }
  });
}
