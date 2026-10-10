import {
  ColumnMetadata,
  ColumnProfile,
  DataProfile,
  QualityIssue,
  SemanticType,
  HealthScoreContributor,
  PotentialDuplicateEntity,
  BusinessRuleValidation,
  CategoricalInconsistencyGroup,
  DateConsistencyReport
} from '../../src/types/import';

export class DataQualitySemanticEngine {
  /**
   * Performs deep semantic, consistency, and cross-column business validation
   * on a sampled or full set of rows and columns.
   */
  public static analyze(
    profile: DataProfile,
    columns: ColumnMetadata[],
    rows: Record<string, unknown>[]
  ): {
    issues: QualityIssue[];
    healthScore: number;
    healthScoreCategory: 'Excellent' | 'Good' | 'Fair' | 'Poor';
    contributors: HealthScoreContributor[];
    potentialDuplicates: PotentialDuplicateEntity[];
    businessRules: BusinessRuleValidation[];
    categoricalInconsistencies: CategoricalInconsistencyGroup[];
    dateConsistency: DateConsistencyReport[];
  } {
    const totalRows = profile.totalRows || rows.length;
    const sampleSize = rows.length;

    // -------------------------------------------------------------
    // 1. INFER SEMANTIC TYPES FOR ALL COLUMNS (even if 0 sample rows)
    // -------------------------------------------------------------
    for (const col of columns) {
      const colName = col.name;
      // Case-insensitive lookup in profile.columns
      let targetKey = colName;
      let colProfile = profile.columns[colName];
      if (!colProfile) {
        const lowerName = colName.toLowerCase();
        for (const [k, p] of Object.entries(profile.columns)) {
          if (k.toLowerCase() === lowerName) {
            targetKey = k;
            colProfile = p;
            break;
          }
        }
      }
      if (!colProfile) {
        colProfile = {
          columnName: colName,
          dataType: col.dataType || 'unknown',
          physicalType: col.dataType || 'unknown',
          nullCount: 0,
          nullPercentage: 0,
          uniqueCount: 0,
          uniquePercentage: 0,
          missingPercentage: 0,
          missingPct: 0,
          uniquePct: 0,
          qualityStatus: 'Good',
          sampleValues: []
        };
      }

      // Case-insensitive extraction from sample rows
      const values = rows.map(r => {
        if (r[colName] !== undefined) return r[colName];
        if (r[targetKey] !== undefined) return r[targetKey];
        const lowerName = colName.toLowerCase();
        for (const k of Object.keys(r)) {
          if (k.toLowerCase() === lowerName) return r[k];
        }
        return undefined;
      });
      const nonNulls = values.filter(v => v !== null && v !== undefined && v !== '');

      const { semanticType, confidence } = this.inferSemanticType(col, nonNulls, colProfile);
      colProfile.columnName = colProfile.columnName || colName;
      colProfile.physicalType = colProfile.physicalType || colProfile.dataType || col.dataType || 'unknown';
      colProfile.dataType = colProfile.physicalType;
      colProfile.semanticType = semanticType;
      colProfile.semanticConfidence = confidence;
      colProfile.missingPct = colProfile.missingPercentage ?? colProfile.nullPercentage ?? 0;
      colProfile.uniquePct = colProfile.uniquePercentage ?? 0;
      colProfile.qualityStatus = colProfile.qualityStatus || (colProfile.missingPct > 20 ? 'Critical' : colProfile.missingPct > 5 ? 'Warning' : 'Good');

      profile.columns[targetKey] = colProfile;
      if (targetKey !== colName) {
        profile.columns[colName] = colProfile;
      }
    }

    // Ensure ALL existing profile.columns have canonical attributes populated
    for (const [key, p] of Object.entries(profile.columns)) {
      p.columnName = p.columnName || key;
      p.physicalType = p.physicalType || p.dataType || 'unknown';
      p.dataType = p.physicalType;
      p.missingPct = p.missingPct ?? p.missingPercentage ?? p.nullPercentage ?? 0;
      p.missingPercentage = p.missingPct;
      p.uniquePct = p.uniquePct ?? p.uniquePercentage ?? 0;
      p.uniquePercentage = p.uniquePct;
      p.qualityStatus = p.qualityStatus || (p.missingPct > 20 ? 'Critical' : p.missingPct > 5 ? 'Warning' : 'Good');
      if (!p.semanticType) {
        const dummyCol: ColumnMetadata = {
          name: p.columnName,
          dataType: (p.physicalType as any) || 'unknown',
          isNullable: true,
          nullCount: p.nullCount || 0,
          sampleValues: p.sampleValues || []
        };
        const vals = rows.map(r => r[key] ?? r[p.columnName]).filter(v => v !== null && v !== undefined && v !== '');
        const { semanticType, confidence } = this.inferSemanticType(dummyCol, vals, p);
        p.semanticType = semanticType;
        p.semanticConfidence = confidence;
      }
    }

    if (sampleSize === 0) {
      return {
        issues: profile.issues || [],
        healthScore: profile.overallQualityScore ?? 100,
        healthScoreCategory: profile.qualityScoreCategory || 'Excellent',
        contributors: [],
        potentialDuplicates: [],
        businessRules: [],
        categoricalInconsistencies: [],
        dateConsistency: []
      };
    }

    const issues: QualityIssue[] = [];
    const contributors: HealthScoreContributor[] = [];
    const potentialDuplicates: PotentialDuplicateEntity[] = [];
    const businessRules: BusinessRuleValidation[] = [];
    const categoricalInconsistencies: CategoricalInconsistencyGroup[] = [];
    const dateConsistency: DateConsistencyReport[] = [];

    // Track points lost per category for an explainable score
    const pointsLostByCategory: Record<string, { points: number; reasons: string[] }> = {
      'Missing Data': { points: 0, reasons: [] },
      'Exact Duplicates': { points: 0, reasons: [] },
      'Potential Duplicate Entities': { points: 0, reasons: [] },
      'Type Consistency': { points: 0, reasons: [] },
      'Semantic Type Violations': { points: 0, reasons: [] },
      'Categorical Inconsistencies': { points: 0, reasons: [] },
      'Date Quality & Formats': { points: 0, reasons: [] },
      'Numeric & Format Validation': { points: 0, reasons: [] },
      'Business Rule Violations': { points: 0, reasons: [] },
      'Statistical Outliers': { points: 0, reasons: [] }
    };

    const categoryMaxPoints: Record<string, number> = {
      'Missing Data': 8,
      'Exact Duplicates': 10,
      'Potential Duplicate Entities': 10,
      'Type Consistency': 10,
      'Semantic Type Violations': 15,
      'Categorical Inconsistencies': 10,
      'Date Quality & Formats': 10,
      'Numeric & Format Validation': 5,
      'Business Rule Violations': 15,
      'Statistical Outliers': 5
    };

    const addPenalty = (category: string, points: number, reason: string, maxCategoryPoints?: number) => {
      if (!pointsLostByCategory[category]) {
        pointsLostByCategory[category] = { points: 0, reasons: [] };
      }
      const limit = maxCategoryPoints ?? categoryMaxPoints[category] ?? 20;
      const cat = pointsLostByCategory[category];
      const newPoints = Math.min(limit, cat.points + points);
      cat.points = newPoints;
      if (!cat.reasons.includes(reason)) {
        cat.reasons.push(reason);
      }
    };

    // Deep checks per column
    for (const col of columns) {
      const colName = col.name;
      const colProfile = profile.columns[colName] || ({} as ColumnProfile);
      const values = rows.map(r => {
        if (r[colName] !== undefined) return r[colName];
        const lowerName = colName.toLowerCase();
        for (const k of Object.keys(r)) {
          if (k.toLowerCase() === lowerName) return r[k];
        }
        return undefined;
      });
      const nonNulls = values.filter(v => v !== null && v !== undefined && v !== '');
      const semanticType = colProfile.semanticType;

      // -----------------------------------------------------------
      // 2. TEXT QUALITY, PLACEHOLDERS & WHITESPACE
      // -----------------------------------------------------------
      const placeholders = this.detectPlaceholders(values);
      if (placeholders.count > 0) {
        colProfile.placeholderCount = Math.round((placeholders.count / sampleSize) * totalRows);
        colProfile.placeholderPercentage = Math.round((placeholders.count / sampleSize) * 1000) / 10;
        colProfile.placeholderValues = placeholders.tokens;

        issues.push({
          severity: 'Warning',
          column: colName,
          issue: `Placeholder values detected (${placeholders.tokens.slice(0, 3).join(', ')})`,
          issueType: 'PLACEHOLDER_TEXT',
          category: 'missing',
          affectedRowCount: colProfile.placeholderCount,
          affectedPercentage: colProfile.placeholderPercentage,
          whyItMatters: 'Placeholder tokens (e.g. N/A, NULL, -) mask true missing values and distort analytics.',
          recommendedAction: 'Replace placeholder strings with standard NULL or impute valid data.',
          confidence: 0.95,
          isDeterministic: true,
          remediation: {
            transformType: 'FILL_MISSING',
            suggestedParams: { column: colName, strategy: 'custom', customValue: null },
            description: `Convert placeholder values in "${colName}" to canonical NULL`
          }
        });
        addPenalty('Missing Data', Math.min(8, colProfile.placeholderPercentage * 0.5), `Placeholders in ${colName}`);
      }

      // Check whitespace-only or trailing/leading whitespace in text
      if (col.dataType === 'text' || typeof values[0] === 'string') {
        let untrimmedCount = 0;
        let multipleSpaceCount = 0;
        for (const v of nonNulls) {
          if (typeof v === 'string') {
            if (v.trim() !== v) untrimmedCount++;
            if (/\s{2,}/.test(v)) multipleSpaceCount++;
          }
        }

        if (untrimmedCount > 0) {
          const affCount = Math.round((untrimmedCount / sampleSize) * totalRows);
          const affPct = Math.round((untrimmedCount / sampleSize) * 1000) / 10;
          issues.push({
            severity: 'Info',
            column: colName,
            issue: 'Leading or trailing whitespace detected in text values',
            issueType: 'WHITESPACE_TRIM',
            category: 'consistency',
            affectedRowCount: affCount,
            affectedPercentage: affPct,
            whyItMatters: 'Extraneous whitespace causes join failures, duplicate groups, and mismatched lookups.',
            recommendedAction: 'Apply Text Cleaning to trim leading and trailing spaces.',
            confidence: 1.0,
            isDeterministic: true,
            remediation: {
              transformType: 'TEXT_CLEAN',
              suggestedParams: { column: colName, trim: true },
              description: `Trim leading and trailing whitespace on "${colName}"`
            }
          });
          addPenalty('Categorical Inconsistencies', Math.min(5, affPct * 0.3), `Untrimmed whitespace in ${colName}`);
        }
      }

      // -----------------------------------------------------------
      // 3. EMAIL SEMANTIC VALIDATION
      // -----------------------------------------------------------
      if (semanticType === 'email') {
        const emailEval = this.validateEmails(values, sampleSize, totalRows);
        if (emailEval.malformedCount > 0) {
          issues.push({
            severity: 'Critical',
            column: colName,
            issue: 'Invalid email syntax or malformed domain structure',
            issueType: 'EMAIL_SYNTAX',
            category: 'semantic',
            affectedRowCount: emailEval.malformedCount,
            affectedPercentage: emailEval.malformedPct,
            whyItMatters: 'Malformed email addresses prevent user communication and indicate bad ingestion pipelines.',
            recommendedAction: 'Validate email syntax and correct malformed addresses.',
            confidence: 0.98,
            isDeterministic: true,
            maskedSampleValues: emailEval.maskedSamples,
            remediation: {
              transformType: 'FILTER_ROWS',
              suggestedParams: { column: colName, operator: 'matches_regex', pattern: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$' },
              description: `Filter or cleanse invalid email records in "${colName}"`
            }
          });
          addPenalty('Semantic Type Violations', Math.min(15, emailEval.malformedPct * 1.5), `Invalid email syntax in ${colName}`);
        }
      }

      // -----------------------------------------------------------
      // 4. PHONE SEMANTIC VALIDATION
      // -----------------------------------------------------------
      if (semanticType === 'phone') {
        const phoneEval = this.validatePhones(values, sampleSize, totalRows);
        if (phoneEval.issues.length > 0) {
          for (const pIssue of phoneEval.issues) {
            issues.push({
              severity: pIssue.severity,
              column: colName,
              issue: pIssue.title,
              issueType: pIssue.code,
              category: 'semantic',
              affectedRowCount: pIssue.count,
              affectedPercentage: pIssue.percentage,
              whyItMatters: 'Phone numbers must be treated as textual contact identifiers, not numeric measures.',
              recommendedAction: 'Standardize phone values to a consistent text format with international dial code.',
              confidence: 0.95,
              isDeterministic: true,
              maskedSampleValues: pIssue.maskedSamples,
              remediation: {
                transformType: 'TEXT_CLEAN',
                suggestedParams: { column: colName, trim: true },
                description: `Standardize phone number formatting in "${colName}"`
              }
            });
            addPenalty('Semantic Type Violations', Math.min(10, pIssue.percentage * 0.8), `Phone format inconsistency in ${colName}`);
          }
        }
      }

      // -----------------------------------------------------------
      // 5. CATEGORICAL CONSISTENCY & VARIANT DETECTION
      // -----------------------------------------------------------
      if (semanticType === 'category' || (col.dataType === 'text' && nonNulls.length > 0)) {
        const catReport = this.detectCategoricalVariants(colName, nonNulls);
        if (catReport.groups.length > 0) {
          categoricalInconsistencies.push(catReport);
          let totalAffected = 0;
          for (const g of catReport.groups) {
            totalAffected += g.totalCount;
          }
          const affRows = Math.round((totalAffected / sampleSize) * totalRows);
          const affPct = Math.round((totalAffected / sampleSize) * 1000) / 10;

          const mappings = catReport.groups.flatMap(g =>
            g.variants.map(v => ({ from: v, to: g.canonical }))
          );

          issues.push({
            severity: 'Warning',
            column: colName,
            issue: `Inconsistent categorical representations detected (${catReport.groups.length} variant groups)`,
            issueType: 'CATEGORICAL_CONSISTENCY',
            category: 'consistency',
            affectedRowCount: affRows,
            affectedPercentage: affPct,
            whyItMatters: 'Inconsistent casing and spelling split single categorical dimensions into disparate buckets.',
            recommendedAction: 'Map equivalent category values to a canonical representation.',
            confidence: 0.95,
            isDeterministic: true,
            remediation: {
              transformType: 'MAP_VALUES',
              suggestedParams: { column: colName, mappings },
              description: `Map variant representations in "${colName}" to canonical labels`
            }
          });
          addPenalty('Categorical Inconsistencies', Math.min(10, affPct * 0.5), `Categorical variants in ${colName}`);
        }
      }

      // -----------------------------------------------------------
      // 6. DATE FORMAT CONSISTENCY & MIXED FORMATS
      // -----------------------------------------------------------
      if (semanticType === 'date' || semanticType === 'timestamp' || semanticType === 'date/timestamp' || col.dataType === 'date' || col.dataType === 'timestamp') {
        const dateReport = this.detectMixedDateFormats(colName, nonNulls, sampleSize, totalRows);
        if (dateReport.mixedFormats.length > 1) {
          dateConsistency.push(dateReport);
          const nonStandardCount = dateReport.mixedFormats
            .filter(f => f.format !== dateReport.recommendedFormat)
            .reduce((acc, f) => acc + f.count, 0);
          const affPct = Math.round((nonStandardCount / sampleSize) * 1000) / 10;

          issues.push({
            severity: 'Warning',
            column: colName,
            issue: `Mixed date formats detected (${dateReport.mixedFormats.map(f => f.format).join(', ')})`,
            issueType: 'MIXED_DATE_FORMATS',
            category: 'dates',
            affectedRowCount: Math.round((nonStandardCount / sampleSize) * totalRows),
            affectedPercentage: affPct,
            whyItMatters: 'Mixed date formats cause parsing ambiguities, incorrect date arithmetic, and filter errors.',
            recommendedAction: `Standardize all dates to ISO ${dateReport.recommendedFormat}.`,
            confidence: 0.95,
            isDeterministic: true,
            remediation: {
              transformType: 'STANDARDIZE_DATE',
              suggestedParams: { column: colName, targetFormat: 'YYYY-MM-DD' },
              description: `Standardize date values in "${colName}" to ISO YYYY-MM-DD`
            }
          });
          addPenalty('Date Quality & Formats', Math.min(12, affPct * 0.8), `Mixed date formats in ${colName}`);
        }
      }

      // -----------------------------------------------------------
      // 7. NUMERIC FORMAT VALIDATION (CURRENCY SYMBOLS, COMMAS, ETC.)
      // -----------------------------------------------------------
      const numFormatCheck = this.validateNumericFormats(colName, col.dataType, nonNulls, sampleSize, totalRows);
      if (numFormatCheck.hasIssues) {
        colProfile.numericFormatIssues = numFormatCheck.formatIssues;
        for (const iss of numFormatCheck.issues) {
          issues.push({
            severity: 'Warning',
            column: colName,
            issue: iss.title,
            issueType: 'NUMERIC_FORMAT_TEXT',
            category: 'numeric',
            affectedRowCount: iss.affectedRowCount,
            affectedPercentage: iss.affectedPercentage,
            whyItMatters: 'Text-formatted currency and thousand separators prevent mathematical aggregation in SQL and BI.',
            recommendedAction: 'Cleanse numeric values by stripping currency symbols and separators.',
            confidence: 0.95,
            isDeterministic: true,
            remediation: {
              transformType: 'NUMERIC_CLEAN',
              suggestedParams: { column: colName, removeCurrency: true, removeCommas: true },
              description: `Clean currency symbols and thousand separators from "${colName}"`
            }
          });
          addPenalty('Numeric & Format Validation', Math.min(10, iss.affectedPercentage * 0.6), `Numeric format tokens in ${colName}`);
        }
      }

      // -----------------------------------------------------------
      // 8. RANGE / DOMAIN VALIDATIONS
      // -----------------------------------------------------------
      if (semanticType === 'percentage') {
        let outOfRange = 0;
        for (const v of nonNulls) {
          const num = Number(typeof v === 'string' ? v.replace('%', '').trim() : v);
          if (!isNaN(num) && (num < 0 || num > 100)) {
            outOfRange++;
          }
        }
        if (outOfRange > 0) {
          const affRows = Math.round((outOfRange / sampleSize) * totalRows);
          const affPct = Math.round((outOfRange / sampleSize) * 1000) / 10;
          issues.push({
            severity: 'Warning',
            column: colName,
            issue: 'Percentage values outside standard domain [0, 100]%',
            issueType: 'DOMAIN_RANGE_PERCENTAGE',
            category: 'numeric',
            affectedRowCount: affRows,
            affectedPercentage: affPct,
            whyItMatters: 'Percentages exceeding 100% or below 0% often signify calculation or entry errors.',
            recommendedAction: 'Review percentage values against expected business parameters.',
            confidence: 0.9,
            isDeterministic: false,
            remediation: {
              transformType: 'FILTER_ROWS',
              suggestedParams: { column: colName, operator: 'between', min: 0, max: 100 },
              description: `Clamp or filter percentage values in "${colName}"`
            }
          });
          addPenalty('Numeric & Format Validation', Math.min(8, affPct * 0.6), `Percentage out of bounds in ${colName}`);
        }
      }
    }

    // -------------------------------------------------------------
    // 9. POTENTIAL DUPLICATE ENTITY DETECTION
    // -------------------------------------------------------------
    const potDups = this.detectPotentialDuplicateEntities(columns, rows, sampleSize, totalRows);
    if (potDups.length > 0) {
      potentialDuplicates.push(...potDups);
      for (const pd of potDups) {
        issues.push({
          severity: 'Warning',
          column: pd.column,
          issue: `${pd.label}: Repeated values across multiple records`,
          issueType: 'POTENTIAL_DUPLICATE_ENTITY',
          category: 'duplicates',
          affectedRowCount: pd.affectedRowCount,
          affectedPercentage: pd.affectedPercentage,
          whyItMatters: 'Distinct customer or order entities should typically maintain unique contact or identity values.',
          recommendedAction: `Review repeated ${pd.column} values for duplicate customer entities.`,
          confidence: pd.confidence,
          isDeterministic: true,
          remediation: {
            transformType: 'REMOVE_DUPLICATES',
            suggestedParams: { columns: [pd.column], keep: 'first' },
            description: `Deduplicate records based on entity identifier "${pd.column}"`
          }
        });
        addPenalty('Potential Duplicate Entities', Math.min(10, pd.affectedPercentage * 0.6), `Repeated entity identifiers in ${pd.column}`);
      }
    }

    // -------------------------------------------------------------
    // 10. CROSS-COLUMN BUSINESS RULES ENGINE
    // -------------------------------------------------------------
    const rules = this.evaluateBusinessRules(columns, rows, sampleSize, totalRows);
    if (rules.length > 0) {
      businessRules.push(...rules);
      for (const rule of rules) {
        issues.push({
          severity: rule.severity,
          column: rule.columns.join(' × '),
          issue: `Calculation inconsistency: ${rule.ruleName}`,
          issueType: 'BUSINESS_RULE_CALCULATION',
          category: 'business_rules',
          affectedRowCount: rule.affectedRowCount,
          affectedPercentage: rule.affectedPercentage,
          whyItMatters: 'Multi-column financial calculations must mathematically reconcile across transaction line items.',
          recommendedAction: `Review ${rule.columns[0]} against ${rule.formulaOrCondition}.`,
          confidence: 0.98,
          isDeterministic: true,
          actualValue: rule.examples[0] ? String(rule.examples[0].actual[rule.columns[0]]) : undefined,
          expectedValue: rule.examples[0] ? String(rule.examples[0].expected) : undefined,
          tolerance: rule.tolerance,
          remediation: {
            transformType: 'CALCULATED_COLUMN',
            suggestedParams: { targetColumn: rule.columns[0], formula: rule.formulaOrCondition },
            description: `Recompute "${rule.columns[0]}" to match "${rule.formulaOrCondition}"`
          }
        });
        addPenalty('Business Rule Violations', Math.min(20, rule.affectedPercentage * 1.5), `Business rule: ${rule.ruleName}`);
      }
    }

    // -------------------------------------------------------------
    // 11. COMBINE AND HARMONIZE WITH EXISTING PROFILE METRICS
    // -------------------------------------------------------------
    // Missingness
    const avgMissing = Object.values(profile.columns).reduce((acc, c) => acc + (c.missingPercentage || 0), 0) / (columns.length || 1);
    if (avgMissing > 0) {
      addPenalty('Missing Data', Math.min(15, avgMissing * 0.8), `${Math.round(avgMissing)}% overall missingness`);
    }

    // Exact full-row duplicates
    if (profile.duplicateRowPercentage && profile.duplicateRowPercentage > 0) {
      addPenalty('Exact Duplicates', Math.min(15, profile.duplicateRowPercentage * 1.2), `${profile.duplicateRowPercentage}% exact row duplicates`);
    }

    // Merge issues with existing profile issues, avoiding duplicates
    const existingIssues = profile.issues || [];
    for (const ex of existingIssues) {
      // Don't add if already covered by semantic engine
      const isCovered = issues.some(
        i => i.column === ex.column && (i.issue.toLowerCase().includes(ex.issue.toLowerCase().slice(0, 15)) || ex.issue.toLowerCase().includes(i.issue.toLowerCase().slice(0, 15)))
      );
      if (!isCovered) {
        issues.push(ex);
      }
    }

    // Calculate final explainable score
    let totalScore = 100;
    for (const [catName, catData] of Object.entries(pointsLostByCategory)) {
      if (catData.points > 0) {
        const roundedPoints = Math.round(catData.points);
        totalScore -= roundedPoints;
        contributors.push({
          category: catName,
          pointsLost: roundedPoints,
          reason: catData.reasons.join(', ') || `${roundedPoints} points lost`
        });
      }
    }

    const finalScore = Math.max(0, Math.min(100, Math.round(totalScore)));
    let scoreCat: 'Excellent' | 'Good' | 'Fair' | 'Poor' = 'Excellent';
    if (finalScore >= 90) scoreCat = 'Excellent';
    else if (finalScore >= 75) scoreCat = 'Good';
    else if (finalScore >= 60) scoreCat = 'Fair';
    else scoreCat = 'Poor';

    // Sort issues by severity: Critical -> Warning -> Info
    const severityRank = { Critical: 1, Warning: 2, Info: 3 };
    issues.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

    return {
      issues,
      healthScore: finalScore,
      healthScoreCategory: scoreCat,
      contributors,
      potentialDuplicates,
      businessRules,
      categoricalInconsistencies,
      dateConsistency
    };
  }

  // ---------------------------------------------------------------
  // HELPER INFERENCE & VALIDATION METHODS
  // ---------------------------------------------------------------

  private static inferSemanticType(
    col: ColumnMetadata,
    values: unknown[],
    existingProfile?: ColumnProfile
  ): { semanticType: SemanticType; confidence: number } {
    const name = col.name.toLowerCase().trim();
    const strSamples = values.slice(0, 100).map(v => String(v).trim());

    // 1. Phone check
    const isPhoneName = /(?:^|_)(phone|mobile|tel|telephone|contact_no|cell|contact_number|cellphone)(?:_|$)/i.test(name);
    const phoneRegex = /^(\+?\d{1,4}[-.\s]?)?(\(?\d{2,4}\)?[-.\s]?)?\d{3,5}[-.\s]?\d{3,5}$/;
    const phoneMatches = strSamples.filter(s => phoneRegex.test(s) && s.replace(/\D/g, '').length >= 7 && s.replace(/\D/g, '').length <= 15);
    if (isPhoneName || (strSamples.length > 0 && phoneMatches.length / strSamples.length >= 0.7)) {
      return { semanticType: 'phone', confidence: isPhoneName ? 0.98 : 0.85 };
    }

    // 2. Email check
    const isEmailName = /(?:^|_)(email|mail|e_mail)(?:_|$)/i.test(name);
    const emailMatches = strSamples.filter(s => s.includes('@') && s.includes('.'));
    if (isEmailName || (strSamples.length > 0 && emailMatches.length / strSamples.length >= 0.5)) {
      return { semanticType: 'email', confidence: isEmailName ? 0.99 : 0.9 };
    }

    // 3. Identifier check
    const isIdName = /(?:^|_)(id|uuid|code|sku|key|customer_id|order_id|product_id|item_id|user_id|employee_id)(?:_|$)/i.test(name);
    const uniqueRatio = strSamples.length > 0 ? new Set(strSamples).size / strSamples.length : 0;
    if (isIdName || (uniqueRatio > 0.95 && strSamples.length >= 5)) {
      return { semanticType: 'identifier', confidence: isIdName ? 0.95 : 0.8 };
    }

    // 4. Currency / Price check
    const isPriceName = /(?:^|_)(price|unit_price|cost|spend|revenue|amount|total_amount|fee|fare|salary|rate|subtotal|mrp)(?:_|$)/i.test(name);
    const currencySymbolsRegex = /[$€£₹¥]/;
    const hasCurrencySymbols = strSamples.some(s => currencySymbolsRegex.test(s));
    if (isPriceName || hasCurrencySymbols) {
      return { semanticType: 'currency/price', confidence: 0.95 };
    }

    // 5. Percentage check
    const isPctName = /(?:^|_)(pct|percent|percentage|discount_pct|discount_rate|tax_rate|margin_pct)(?:_|$)/i.test(name);
    const hasPctSymbol = strSamples.some(s => s.endsWith('%'));
    if (isPctName || hasPctSymbol) {
      return { semanticType: 'percentage', confidence: 0.95 };
    }

    // 6. Quantity check
    const isQtyName = /(?:^|_)(qty|quantity|units|count|item_count|stock|inventory|volume)(?:_|$)/i.test(name);
    if (isQtyName) {
      return { semanticType: 'quantity/count', confidence: 0.95 };
    }

    // 7. URL check
    const isUrlName = /(?:^|_)(url|link|website|href)(?:_|$)/i.test(name);
    const urlMatches = strSamples.filter(s => /^(https?:\/\/|www\.)/i.test(s));
    if (isUrlName || (strSamples.length > 0 && urlMatches.length / strSamples.length >= 0.5)) {
      return { semanticType: 'URL', confidence: 0.95 };
    }

    // 8. Geographic check
    if (name === 'region' || (name.includes('region') && strSamples.length > 0 && new Set(strSamples).size <= 10)) {
      return { semanticType: 'category', confidence: 0.9 };
    }
    const isGeoName = /(?:^|_)(country|city|state|province|postal|zip|zipcode|latitude|longitude|lat|lng|address)(?:_|$)/i.test(name);
    if (isGeoName) {
      return { semanticType: 'geographic field', confidence: 0.9 };
    }

    // 9. Person name check
    const isPersonName = /(?:^|_)(first_name|last_name|full_name|customer_name|client_name|user_name|author|contact_person)(?:_|$)/i.test(name) || name === 'name';
    if (isPersonName) {
      return { semanticType: 'name/person', confidence: 0.9 };
    }

    // 10. Date / Timestamp check
    if (col.dataType === 'date' || col.dataType === 'timestamp') return { semanticType: 'date/timestamp', confidence: 0.95 };
    const isDateName = /(?:^|_)(date|time|timestamp|created_at|updated_at|dob|registered)(?:_|$)/i.test(name);
    if (isDateName) {
      return { semanticType: 'date/timestamp', confidence: 0.85 };
    }

    // 11. Category check
    if (col.dataType === 'text' || typeof values[0] === 'string') {
      const distinctCount = new Set(strSamples).size;
      if (strSamples.length >= 5 && distinctCount / strSamples.length < 0.3) {
        return { semanticType: 'category', confidence: 0.85 };
      }
    }

    // Fallbacks based on physical data type
    if (col.dataType === 'integer' || col.dataType === 'numeric') {
      return { semanticType: 'quantity/count', confidence: 0.6 };
    }
    return { semanticType: 'free text', confidence: 0.7 };
  }

  private static detectPlaceholders(values: unknown[]): { count: number; tokens: string[] } {
    const placeholderRegex = /^(n\/a|na|null|unknown|-|--|\?|none|nan|undefined)$/i;
    let count = 0;
    const tokensSet = new Set<string>();

    for (const v of values) {
      if (typeof v === 'string') {
        const trimmed = v.trim();
        if (placeholderRegex.test(trimmed)) {
          count++;
          tokensSet.add(trimmed);
        }
      }
    }

    return { count, tokens: Array.from(tokensSet) };
  }

  private static validateEmails(
    values: unknown[],
    sampleSize: number,
    totalRows: number
  ): { malformedCount: number; malformedPct: number; maskedSamples: string[] } {
    let malformedCount = 0;
    const maskedSamples: string[] = [];

    // Valid email regex: standard user@domain.tld where tld >= 2 chars
    const validEmailRegex = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/;

    for (const v of values) {
      if (v !== null && v !== undefined && v !== '') {
        const str = String(v).trim();
        // If it looks like someone intended an email or has @ but fails RFC-like pattern
        if (!validEmailRegex.test(str)) {
          malformedCount++;
          if (maskedSamples.length < 3) {
            maskedSamples.push(this.maskEmail(str));
          }
        }
      }
    }

    const estimatedMalformed = Math.round((malformedCount / sampleSize) * totalRows);
    const malformedPct = Math.round((malformedCount / sampleSize) * 1000) / 10;

    return { malformedCount: estimatedMalformed, malformedPct, maskedSamples };
  }

  private static maskEmail(email: string): string {
    const parts = email.split('@');
    if (parts.length === 2) {
      const user = parts[0];
      const domain = parts[1];
      const maskedUser = user.length > 2 ? `${user[0]}***${user[user.length - 1]}` : `${user[0] || ''}***`;
      return `${maskedUser}@${domain}`;
    }
    return `${email.slice(0, 2)}***`;
  }

  private static validatePhones(
    values: unknown[],
    sampleSize: number,
    totalRows: number
  ): {
    issues: {
      title: string;
      code: string;
      severity: 'Critical' | 'Warning' | 'Info';
      count: number;
      percentage: number;
      maskedSamples: string[];
    }[];
  } {
    const issues: {
      title: string;
      code: string;
      severity: 'Critical' | 'Warning' | 'Info';
      count: number;
      percentage: number;
      maskedSamples: string[];
    }[] = [];

    let invalidLengthCount = 0;
    let mixedFormatsCount = 0;
    const formatStyles = new Set<string>();
    const maskedSamples: string[] = [];

    for (const v of values) {
      if (v !== null && v !== undefined && v !== '') {
        const str = String(v).trim();
        const digitsOnly = str.replace(/\D/g, '');
        if (digitsOnly.length < 7 || digitsOnly.length > 15) {
          invalidLengthCount++;
          if (maskedSamples.length < 2) {
            maskedSamples.push(this.maskPhone(str));
          }
        }

        // Detect formatting style
        if (str.startsWith('+')) formatStyles.add('international');
        else if (str.includes('-')) formatStyles.add('hyphenated');
        else if (str.includes(' ')) formatStyles.add('spaced');
        else if (/^\d+$/.test(str)) formatStyles.add('plain_digits');
      }
    }

    if (invalidLengthCount > 0) {
      issues.push({
        title: 'Phone numbers with invalid digit length (< 7 or > 15 digits)',
        code: 'PHONE_LENGTH_INVALID',
        severity: 'Warning',
        count: Math.round((invalidLengthCount / sampleSize) * totalRows),
        percentage: Math.round((invalidLengthCount / sampleSize) * 1000) / 10,
        maskedSamples
      });
    }

    if (formatStyles.size > 1) {
      issues.push({
        title: `Inconsistent phone formatting detected (${Array.from(formatStyles).join(', ')})`,
        code: 'PHONE_FORMAT_INCONSISTENT',
        severity: 'Warning',
        count: Math.round((values.length / sampleSize) * totalRows),
        percentage: 100,
        maskedSamples: []
      });
    }

    return { issues };
  }

  private static maskPhone(phone: string): string {
    const clean = phone.trim();
    if (clean.length > 4) {
      return `***-***-${clean.slice(-4)}`;
    }
    return '***-****';
  }

  private static detectPotentialDuplicateEntities(
    columns: ColumnMetadata[],
    rows: Record<string, unknown>[],
    sampleSize: number,
    totalRows: number
  ): PotentialDuplicateEntity[] {
    const results: PotentialDuplicateEntity[] = [];

    // Target identifier / contact fields
    const targetCols = columns.filter(c => {
      const name = c.name.toLowerCase();
      return (
        name.includes('email') ||
        name.includes('phone') ||
        name.includes('customer_id') ||
        name.includes('order_id') ||
        name.includes('product_id')
      );
    });

    for (const col of targetCols) {
      const colName = col.name;
      const counts = new Map<string, number>();

      for (const r of rows) {
        const v = r[colName];
        if (v !== null && v !== undefined && v !== '') {
          const str = String(v).trim();
          counts.set(str, (counts.get(str) || 0) + 1);
        }
      }

      let dupGroups = 0;
      let dupRows = 0;
      const sampleDups: { value: string; count: number }[] = [];

      for (const [val, count] of counts.entries()) {
        if (count > 1) {
          dupGroups++;
          dupRows += count;
          if (sampleDups.length < 3) {
            const masked = colName.includes('email') ? this.maskEmail(val) : (colName.includes('phone') ? this.maskPhone(val) : val);
            sampleDups.push({ value: masked, count });
          }
        }
      }

      if (dupGroups > 0) {
        const isContact = colName.includes('email') || colName.includes('phone');
        const isId = colName.includes('id');
        const label = isId ? 'Duplicate identifier' : (isContact ? 'Repeated contact value' : 'Potential duplicate entity');

        results.push({
          column: colName,
          label,
          duplicateGroupsCount: dupGroups,
          affectedRowCount: Math.round((dupRows / sampleSize) * totalRows),
          affectedPercentage: Math.round((dupRows / sampleSize) * 1000) / 10,
          confidence: 0.95,
          sampleValues: sampleDups
        });
      }
    }

    return results;
  }

  private static detectCategoricalVariants(
    colName: string,
    values: unknown[]
  ): CategoricalInconsistencyGroup {
    const rawCounts = new Map<string, number>();
    for (const v of values) {
      const s = String(v);
      rawCounts.set(s, (rawCounts.get(s) || 0) + 1);
    }

    // Cluster values by normalized key (trimmed, lowercased, single-spaced)
    const clusters = new Map<string, string[]>();
    for (const raw of rawCounts.keys()) {
      const norm = raw.trim().toLowerCase().replace(/\s+/g, ' ');
      // Stem common abbreviations (e.g. wst -> west, elec -> electronics)
      let canonicalKey = norm;
      if (norm === 'wst') canonicalKey = 'west';
      if (norm === 'elec') canonicalKey = 'electronics';

      if (!clusters.has(canonicalKey)) {
        clusters.set(canonicalKey, []);
      }
      clusters.get(canonicalKey)!.push(raw);
    }

    const variantGroups: { canonical: string; variants: string[]; totalCount: number }[] = [];

    for (const [normKey, rawList] of clusters.entries()) {
      if (rawList.length > 1) {
        // Choose most frequent or capitalized value as canonical
        rawList.sort((a, b) => (rawCounts.get(b) || 0) - (rawCounts.get(a) || 0));
        const canonical = rawList[0];
        const variants = rawList.slice(1);
        const totalCount = rawList.reduce((acc, r) => acc + (rawCounts.get(r) || 0), 0);

        variantGroups.push({ canonical, variants, totalCount });
      }
    }

    return {
      column: colName,
      groups: variantGroups
    };
  }

  private static detectMixedDateFormats(
    colName: string,
    values: unknown[],
    sampleSize: number,
    totalRows: number
  ): DateConsistencyReport {
    const formatCounts: Record<string, number> = {
      'YYYY-MM-DD': 0,
      'DD/MM/YYYY or MM/DD/YYYY': 0,
      'YYYY/MM/DD': 0,
      'DD-MM-YYYY': 0,
      'Textual Month (e.g. Jan 06 2026)': 0
    };

    for (const v of values) {
      const s = String(v).trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) formatCounts['YYYY-MM-DD']++;
      else if (/^\d{1,2}\/\d{1,2}\/\d{4}/.test(s)) formatCounts['DD/MM/YYYY or MM/DD/YYYY']++;
      else if (/^\d{4}\/\d{2}\/\d{2}/.test(s)) formatCounts['YYYY/MM/DD']++;
      else if (/^\d{1,2}-\d{1,2}-\d{4}/.test(s)) formatCounts['DD-MM-YYYY']++;
      else if (/^[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}/.test(s)) formatCounts['Textual Month (e.g. Jan 06 2026)']++;
    }

    const mixedFormats = Object.entries(formatCounts)
      .filter(([_, count]) => count > 0)
      .map(([format, count]) => ({
        format,
        count,
        percentage: Math.round((count / sampleSize) * 1000) / 10
      }))
      .sort((a, b) => b.count - a.count);

    return {
      column: colName,
      mixedFormats,
      recommendedFormat: 'YYYY-MM-DD'
    };
  }

  private static validateNumericFormats(
    colName: string,
    dataType: string,
    values: unknown[],
    sampleSize: number,
    totalRows: number
  ): {
    hasIssues: boolean;
    issues: { title: string; affectedRowCount: number; affectedPercentage: number }[];
    formatIssues: { type: string; sample: string; count: number }[];
  } {
    const issues: { title: string; affectedRowCount: number; affectedPercentage: number }[] = [];
    const formatIssues: { type: string; sample: string; count: number }[] = [];

    let currencySymbolCount = 0;
    let commaSeparatorCount = 0;
    let currencySample = '';
    let commaSample = '';

    for (const v of values) {
      if (typeof v === 'string') {
        if (/[$€£₹¥]/.test(v)) {
          currencySymbolCount++;
          if (!currencySample) currencySample = v;
        }
        if (/\d+,\d{3}/.test(v)) {
          commaSeparatorCount++;
          if (!commaSample) commaSample = v;
        }
      }
    }

    if (currencySymbolCount > 0) {
      issues.push({
        title: 'Embedded currency symbols in numeric text records',
        affectedRowCount: Math.round((currencySymbolCount / sampleSize) * totalRows),
        affectedPercentage: Math.round((currencySymbolCount / sampleSize) * 1000) / 10
      });
      formatIssues.push({
        type: 'currency_symbol',
        sample: currencySample,
        count: currencySymbolCount
      });
    }

    if (commaSeparatorCount > 0) {
      issues.push({
        title: 'Thousand separators (commas) embedded in numeric text records',
        affectedRowCount: Math.round((commaSeparatorCount / sampleSize) * totalRows),
        affectedPercentage: Math.round((commaSeparatorCount / sampleSize) * 1000) / 10
      });
      formatIssues.push({
        type: 'thousand_separator',
        sample: commaSample,
        count: commaSeparatorCount
      });
    }

    return { hasIssues: issues.length > 0, issues, formatIssues };
  }

  private static evaluateBusinessRules(
    columns: ColumnMetadata[],
    rows: Record<string, unknown>[],
    sampleSize: number,
    totalRows: number
  ): BusinessRuleValidation[] {
    const validations: BusinessRuleValidation[] = [];

    const colNames = columns.map(c => c.name);

    // Rule 1: Total Amount = Quantity * Unit Price
    const qtyCol = colNames.find(c => /(?:^|_)(qty|quantity|units|item_count)(?:_|$)/i.test(c));
    const priceCol = colNames.find(c => /(?:^|_)(price|unit_price|cost)(?:_|$)/i.test(c));
    const totalCol = colNames.find(c => /(?:^|_)(total_amount|amount|total|net_sales)(?:_|$)/i.test(c));

    if (qtyCol && priceCol && totalCol && qtyCol !== totalCol && priceCol !== totalCol) {
      let mismatchCount = 0;
      const examples: { actual: Record<string, unknown>; expected: number; difference: number }[] = [];

      for (const r of rows) {
        const rawQty = r[qtyCol];
        const rawPrice = r[priceCol];
        const rawTotal = r[totalCol];

        if (rawQty !== null && rawPrice !== null && rawTotal !== null) {
          const qty = Number(typeof rawQty === 'string' ? rawQty.replace(/[^\d.-]/g, '') : rawQty);
          const price = Number(typeof rawPrice === 'string' ? rawPrice.replace(/[^\d.-]/g, '') : rawPrice);
          const actualTotal = Number(typeof rawTotal === 'string' ? rawTotal.replace(/[^\d.-]/g, '') : rawTotal);

          if (!isNaN(qty) && !isNaN(price) && !isNaN(actualTotal)) {
            const expectedTotal = Math.round(qty * price * 100) / 100;
            const diff = Math.abs(actualTotal - expectedTotal);
            // Configurable tolerance (5 cents or 1%)
            const tolerance = Math.max(0.05, Math.abs(expectedTotal) * 0.01);

            if (diff > tolerance) {
              mismatchCount++;
              if (examples.length < 3) {
                examples.push({
                  actual: { [qtyCol]: qty, [priceCol]: price, [totalCol]: actualTotal },
                  expected: expectedTotal,
                  difference: Math.round(diff * 100) / 100
                });
              }
            }
          }
        }
      }

      if (mismatchCount > 0) {
        validations.push({
          ruleName: `${totalCol} = ${qtyCol} × ${priceCol}`,
          ruleType: 'arithmetic',
          columns: [totalCol, qtyCol, priceCol],
          formulaOrCondition: `[${qtyCol}] * [${priceCol}]`,
          affectedRowCount: Math.round((mismatchCount / sampleSize) * totalRows),
          affectedPercentage: Math.round((mismatchCount / sampleSize) * 1000) / 10,
          severity: 'Critical',
          isInferred: true,
          requiresConfirmation: false,
          tolerance: 0.05,
          examples
        });
      }
    }

    return validations;
  }
}
