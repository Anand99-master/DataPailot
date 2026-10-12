import { SqlParser, ParsedSqlQuery } from './SqlParser';
import { SqlDialectValidator, DialectValidationResult, SupportedSqlDialect } from './SqlDialectValidator';
import { SchemaValidator, SchemaValidationResult } from './SchemaValidator';
import { QuerySafetyValidator, SafetyValidationResult } from '../database/QuerySafetyValidator';
import { SqlRepairEngine, RepairResult } from './SqlRepairEngine';
import { TableSchemaContext } from './SchemaContextService';

export interface PipelineValidationResult {
  isValid: boolean;
  sql: string;
  originalSql: string;
  wasRepaired: boolean;
  repairDetails?: string;
  dialect: SupportedSqlDialect;
  safety: SafetyValidationResult;
  dialectValidation: DialectValidationResult;
  schemaValidation: SchemaValidationResult;
  relations: {
    physicalTables: string[];
    views: string[];
    ctes: string[];
    subqueries: string[];
    columnAliases: string[];
  };
  errors: string[];
  warnings: string[];
}

export class SqlValidationPipeline {
  /**
   * Complete validation and repair pipeline:
   * AI SQL Generation
   * -> SQL Parsing / Structural Validation
   * -> Dialect Validation
   * -> Physical Schema Validation
   * -> CTE/Subquery Validation
   * -> Read-Only Safety Validation
   * -> Automatic SQL Repair if needed
   * -> Revalidate
   */
  public static validateAndRepair(
    sql: string,
    dialectName: string,
    knownTables: TableSchemaContext[] = [],
    options: {
      autoRepair?: boolean;
      compoundIsolationMode?: 'subquery' | 'cte';
    } = {}
  ): PipelineValidationResult {
    const dialect = SqlDialectValidator.normalizeDialect(dialectName);
    const originalSql = (sql || '').trim();
    let currentSql = originalSql;
    let wasRepaired = false;
    let repairDetails: string | undefined;

    // Phase 1: Initial Safety Check
    const initialSafety = QuerySafetyValidator.validate(currentSql);
    if (!initialSafety.isValid) {
      return {
        isValid: false,
        sql: currentSql,
        originalSql,
        wasRepaired: false,
        dialect,
        safety: initialSafety,
        dialectValidation: { isValid: false, dialect, issues: [], errors: [initialSafety.error || 'Safety violation'], warnings: [] },
        schemaValidation: { isValid: false, invalidTables: [], invalidColumns: [], details: initialSafety.error },
        relations: { physicalTables: [], views: [], ctes: [], subqueries: [], columnAliases: [] },
        errors: [initialSafety.error || 'Query blocked by safety validator'],
        warnings: []
      };
    }

    // Phase 2: Structural Parse
    let parsed: ParsedSqlQuery = SqlParser.parse(currentSql, knownTables);

    // Phase 3: Dialect Validation
    let dialectVal: DialectValidationResult = SqlDialectValidator.validate(currentSql, dialect, parsed);

    // Phase 4: Schema & CTE/Subquery Validation
    let schemaVal: SchemaValidationResult = SchemaValidator.validate(currentSql, knownTables);

    // Check if repair is needed:
    // Either structural invalid branch ordering/limit, or dialect errors
    const needsRepair =
      (parsed.hasInvalidBranchOrderingOrLimit || !dialectVal.isValid) &&
      options.autoRepair !== false;

    if (needsRepair) {
      const repairResult: RepairResult = SqlRepairEngine.repair(currentSql, dialect, {
        compoundIsolationMode: options.compoundIsolationMode || 'subquery',
        knownTables
      });

      if (repairResult.wasRepaired) {
        currentSql = repairResult.repairedSql;
        wasRepaired = true;
        repairDetails = repairResult.repairDetails;

        // Phase 5: Re-validate Repaired SQL across all stages
        const reSafety = QuerySafetyValidator.validate(currentSql);
        if (!reSafety.isValid) {
          // Reverted if repair introduced safety violation
          return {
            isValid: false,
            sql: originalSql,
            originalSql,
            wasRepaired: false,
            repairDetails: `Repair rejected: ${reSafety.error}`,
            dialect,
            safety: reSafety,
            dialectValidation: dialectVal,
            schemaValidation: schemaVal,
            relations: { physicalTables: [], views: [], ctes: [], subqueries: [], columnAliases: [] },
            errors: [reSafety.error || 'Repaired query failed safety check'],
            warnings: []
          };
        }

        parsed = SqlParser.parse(currentSql, knownTables);
        dialectVal = SqlDialectValidator.validate(currentSql, dialect, parsed);
        schemaVal = SchemaValidator.validate(currentSql, knownTables);
      }
    }

    const finalSafety = QuerySafetyValidator.validate(currentSql);
    const isValid = finalSafety.isValid && dialectVal.isValid && schemaVal.isValid;

    const allErrors: string[] = [];
    if (!finalSafety.isValid && finalSafety.error) allErrors.push(finalSafety.error);
    allErrors.push(...dialectVal.errors);
    if (!schemaVal.isValid && schemaVal.details) allErrors.push(schemaVal.details);

    const allWarnings: string[] = [...dialectVal.warnings];

    return {
      isValid,
      sql: currentSql,
      originalSql,
      wasRepaired,
      repairDetails,
      dialect,
      safety: finalSafety,
      dialectValidation: dialectVal,
      schemaValidation: schemaVal,
      relations: {
        physicalTables: schemaVal.relationDetails?.physicalTables || [],
        views: schemaVal.relationDetails?.views || [],
        ctes: schemaVal.relationDetails?.ctes || [],
        subqueries: schemaVal.relationDetails?.subqueries || [],
        columnAliases: schemaVal.relationDetails?.columnAliases || []
      },
      errors: allErrors,
      warnings: allWarnings
    };
  }

  /**
   * Execution Feedback Repair:
   * Takes database runtime error and SQL, diagnoses issue, and applies safe deterministic repair
   */
  public static repairExecutionFeedback(
    failedSql: string,
    errorMessage: string,
    dialectName: string,
    knownTables: TableSchemaContext[] = []
  ): PipelineValidationResult {
    const dialect = SqlDialectValidator.normalizeDialect(dialectName);
    const repairResult = SqlRepairEngine.repairExecutionError(failedSql, errorMessage, dialect, knownTables);

    if (repairResult.wasRepaired) {
      // Revalidate repaired SQL
      return this.validateAndRepair(repairResult.repairedSql, dialect, knownTables, { autoRepair: false });
    }

    // If repair was not possible, return current state with error
    return this.validateAndRepair(failedSql, dialect, knownTables, { autoRepair: false });
  }
}
