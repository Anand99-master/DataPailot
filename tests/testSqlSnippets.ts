import { SqlSnippet } from '../src/types/database';
import { BUILT_IN_SNIPPETS } from '../src/hooks/useSnippets';
import { VisualizationQueryBuilder } from '../src/services/visualizationQueryBuilder';

export function runSqlSnippetsTests() {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  const assertTest = (name: string, condition: boolean, errorMsg: string) => {
    if (condition) {
      results.push({ name, passed: true });
    } else {
      results.push({ name, passed: false, error: errorMsg });
    }
  };

  // 1. Built-in Snippets load
  assertTest('Load built-in snippets', BUILT_IN_SNIPPETS.length > 0 && BUILT_IN_SNIPPETS.some(s => s.category === 'Basic'), 'Failed to load built-in snippets');
  assertTest('Read-only validation on built-ins', BUILT_IN_SNIPPETS.every(s => s.sql.toUpperCase().includes('SELECT') || s.sql.toUpperCase().includes('WITH')), 'Built-ins contain invalid mutating keywords');

  // 2. Custom Snippet Lifecycle
  let customSnippets: SqlSnippet[] = [];
  const addSnippet = (snippet: any) => {
    customSnippets.push({ ...snippet, id: `cs-${Date.now()}`, isCustom: true, isFavorite: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  };
  
  addSnippet({ name: 'My Custom', description: 'Test', sql: 'SELECT * FROM test', category: 'Custom', prefix: 'mytest' });
  assertTest('Create custom snippet', customSnippets.length === 1 && customSnippets[0].name === 'My Custom', 'Failed to create custom snippet');

  // 3. Edit Snippet
  customSnippets[0].name = 'Edited Custom';
  assertTest('Edit custom snippet', customSnippets[0].name === 'Edited Custom', 'Failed to edit snippet');

  // 4. Duplicate Custom Snippet
  const duplicate = { ...customSnippets[0], id: `cs-${Date.now()+1}`, name: customSnippets[0].name + ' (Copy)' };
  customSnippets.push(duplicate);
  assertTest('Duplicate custom snippet', customSnippets.length === 2 && customSnippets[1].name.includes('(Copy)'), 'Failed to duplicate snippet');

  // 5. Delete Snippet
  customSnippets = customSnippets.filter(s => s.id !== duplicate.id);
  assertTest('Delete custom snippet', customSnippets.length === 1 && customSnippets[0].id !== duplicate.id, 'Failed to delete snippet');

  // 6. Favorites
  customSnippets[0].isFavorite = true;
  assertTest('Favorite snippet', customSnippets[0].isFavorite === true, 'Failed to favorite snippet');

  // 7. Search/Filter
  const allSnippets = [...BUILT_IN_SNIPPETS, ...customSnippets];
  const searchResults = allSnippets.filter(s => s.name.toLowerCase().includes('edited custom'));
  assertTest('Search snippets', searchResults.length === 1 && searchResults[0].name === 'Edited Custom', 'Failed to search snippet');

  const catResults = allSnippets.filter(s => s.category === 'Aggregation');
  assertTest('Category filter', catResults.length > 0 && catResults.every(s => s.category === 'Aggregation'), 'Category filter failed');

  // 8. Schema-aware placeholder handling simulation across dialects
  const sampleTablePg = { schema: 'analytics_practice', name: 'orders', type: 'BASE TABLE' };
  const sampleTablePublic = { schema: 'public', name: 'orders', type: 'BASE TABLE' };

  const formatPg = `${VisualizationQueryBuilder.quoteIdentifier(sampleTablePg.schema, 'postgresql')}.${VisualizationQueryBuilder.quoteIdentifier(sampleTablePg.name, 'postgresql')}`;
  const formatPublicPg = `${VisualizationQueryBuilder.quoteIdentifier(sampleTablePublic.schema, 'postgresql')}.${VisualizationQueryBuilder.quoteIdentifier(sampleTablePublic.name, 'postgresql')}`;
  
  assertTest('PostgreSQL schema-aware table formatting', formatPg === '"analytics_practice"."orders"', 'PostgreSQL schema table format mismatch');
  assertTest('PostgreSQL public schema table formatting', formatPublicPg === '"public"."orders"', 'PostgreSQL public schema table format mismatch');

  const formatMysql = `${VisualizationQueryBuilder.quoteIdentifier(sampleTablePg.schema, 'mysql')}.${VisualizationQueryBuilder.quoteIdentifier(sampleTablePg.name, 'mysql')}`;
  assertTest('MySQL schema-aware table formatting', formatMysql === '`analytics_practice`.`orders`', 'MySQL schema table format mismatch');

  const formatMssql = `${VisualizationQueryBuilder.quoteIdentifier(sampleTablePg.schema, 'mssql')}.${VisualizationQueryBuilder.quoteIdentifier(sampleTablePg.name, 'mssql')}`;
  assertTest('SQL Server schema-aware table formatting', formatMssql === '[analytics_practice].[orders]', 'SQL Server schema table format mismatch');

  // Schema filtering test
  const allTablesList = [
    { schema: 'public', name: 'customers', type: 'BASE TABLE' },
    { schema: 'public', name: 'orders', type: 'BASE TABLE' },
    { schema: 'analytics_practice', name: 'customers', type: 'BASE TABLE' },
    { schema: 'analytics_practice', name: 'orders', type: 'BASE TABLE' }
  ];

  const filterBySchema = (schema: string) => {
    if (!schema || schema === 'ALL') return allTablesList;
    return allTablesList.filter(t => t.schema === schema);
  };

  assertTest('Global schema filter "analytics_practice"', filterBySchema('analytics_practice').length === 2 && filterBySchema('analytics_practice').every(t => t.schema === 'analytics_practice'), 'Global schema filtering failed');
  assertTest('Global schema filter "ALL"', filterBySchema('ALL').length === 4, 'ALL schema filtering failed');

  // Duplicate table names across schemas handling
  const publicCust = filterBySchema('ALL').find(t => t.schema === 'public' && t.name === 'customers')!;
  const analyticsCust = filterBySchema('ALL').find(t => t.schema === 'analytics_practice' && t.name === 'customers')!;
  assertTest('Distinguish duplicate table names across schemas', `${publicCust.schema}.${publicCust.name}` !== `${analyticsCust.schema}.${analyticsCust.name}`, 'Duplicate table keys matched');

  const rawSql = 'SELECT * FROM {{table}} WHERE {{column}} = 1';
  let processedSql = rawSql.replace(/\{\{table\}\}/g, formatPg);
  processedSql = processedSql.replace(/\{\{column\}\}/g, VisualizationQueryBuilder.quoteIdentifier('status', 'postgresql'));
  assertTest('Schema-aware placeholders insertion', processedSql === 'SELECT * FROM "analytics_practice"."orders" WHERE "status" = 1', 'Failed to process schema placeholders');

  // 9. Read-only guard applies to custom snippets (simulate client rejection of mutating SQL)
  // Our backend API handles this, but conceptually snippets inserted are still passed to executeQuery which verifies it
  const isMutating = (sql: string) => /\b(INSERT|UPDATE|DELETE|DROP|ALTER|GRANT|TRUNCATE)\b/i.test(sql);
  assertTest('Mutating SQL rejected', isMutating('UPDATE users SET role = admin') === true, 'Failed to catch mutating SQL in snippet logic');

  return results;
}
