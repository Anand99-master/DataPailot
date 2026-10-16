import { Logger } from '../utils/logger';

export interface StructuredAiSqlResponse {
  understanding?: string;
  sql?: string;
  tablesUsed?: string[];
  explanation?: string;
  analyticalPlan?: string[];
  assumptions?: string[];
  warnings?: string[];
  clarificationNeeded?: boolean;
  clarificationQuestion?: string;
  clarificationOptions?: string[];
  suggestedVisualizations?: any[];
  validationPassed?: boolean;
  [key: string]: any;
}

export interface ParseSqlResult {
  success: boolean;
  repaired: boolean;
  fallbackUsed: boolean;
  sqlPreserved: boolean;
  rawSql?: string;
  data: StructuredAiSqlResponse;
  userMessage?: string;
  errors?: string[];
}

export interface ParseGenericJsonResult<T = any> {
  success: boolean;
  data: T;
  repaired: boolean;
  fallbackUsed: boolean;
  errors?: string[];
}

/**
 * Robust, resilient parser and repair engine for AI-generated structured responses.
 * Prevents crashes from malformed JSON (missing commas, unclosed braces, raw newlines, etc.)
 * and preserves valid SQL and analytical context even when JSON metadata is corrupted.
 */
export class AiResponseParser {
  public static readonly PRESERVED_SQL_USER_MESSAGE =
    'The AI response format was invalid. The query itself was preserved. Please retry.';

  public static readonly INVALID_FORMAT_USER_MESSAGE =
    'The AI response format was invalid. Please retry.';

  /**
   * Main entry point for parsing AI-generated SQL responses.
   * Guarantees never throwing unhandled JSON syntax errors and preserves valid SQL.
   */
  public static parseSqlResponse(
    rawText: string,
    context?: { question?: string; defaultDialect?: string }
  ): ParseSqlResult {
    const question = context?.question || '';
    const trimmed = (rawText || '').trim();

    if (!trimmed) {
      return {
        success: false,
        repaired: false,
        fallbackUsed: true,
        sqlPreserved: false,
        data: {
          understanding: question,
          sql: '',
          tablesUsed: [],
          explanation: this.INVALID_FORMAT_USER_MESSAGE,
          assumptions: [],
          warnings: [this.INVALID_FORMAT_USER_MESSAGE],
          validationPassed: false
        },
        userMessage: this.INVALID_FORMAT_USER_MESSAGE,
        errors: ['Empty AI response received']
      };
    }

    // Step 1: Attempt standard JSON.parse directly
    try {
      const parsed = JSON.parse(trimmed);
      const schemaCheck = this.validateSqlResponseSchema(parsed);
      if (schemaCheck.isValid) {
        return {
          success: true,
          repaired: false,
          fallbackUsed: false,
          sqlPreserved: Boolean(parsed.sql && parsed.sql.trim()),
          rawSql: parsed.sql?.trim(),
          data: this.normalizeSqlResponse(parsed, question)
        };
      }
      // If parsed as JSON but failed schema (e.g. number, boolean, array, unrelated object)
      // Check if it's an array or unrelated object
    } catch {
      // Proceed to Step 2
    }

    // Step 2: Safe cleanup (markdown fences, conversational prefixes/suffixes)
    const cleaned = this.stripMarkdownFences(trimmed);
    try {
      const parsed = JSON.parse(cleaned);
      const schemaCheck = this.validateSqlResponseSchema(parsed);
      if (schemaCheck.isValid) {
        return {
          success: true,
          repaired: true,
          fallbackUsed: false,
          sqlPreserved: Boolean(parsed.sql && parsed.sql.trim()),
          rawSql: parsed.sql?.trim(),
          data: this.normalizeSqlResponse(parsed, question)
        };
      }
    } catch {
      // Proceed to Step 3
    }

    // Step 3: One deterministic repair attempt on the JSON text
    const repairedText = this.repairJson(cleaned);
    try {
      const parsed = JSON.parse(repairedText);
      const schemaCheck = this.validateSqlResponseSchema(parsed);
      if (schemaCheck.isValid) {
        Logger.info('Successfully repaired malformed AI JSON response', {
          originalLength: trimmed.length,
          repairedLength: repairedText.length
        });
        return {
          success: true,
          repaired: true,
          fallbackUsed: false,
          sqlPreserved: Boolean(parsed.sql && parsed.sql.trim()),
          rawSql: parsed.sql?.trim(),
          data: this.normalizeSqlResponse(parsed, question)
        };
      }
    } catch (repairErr: any) {
      Logger.warn('Deterministic JSON repair attempt was unable to produce valid JSON', {
        error: String(repairErr?.message || repairErr)
      });
    }

    // Step 4: Fallback - Extract valid SQL if present, preserving the analytical query
    const extractedSql = this.extractSqlFromText(trimmed);
    if (extractedSql && this.isPlausibleSql(extractedSql)) {
      Logger.info('Preserved valid SQL from malformed AI response', {
        extractedSqlLength: extractedSql.length
      });

      return {
        success: true,
        repaired: true,
        fallbackUsed: true,
        sqlPreserved: true,
        rawSql: extractedSql,
        data: {
          understanding: question || 'Analytical query',
          sql: extractedSql,
          tablesUsed: [],
          explanation: this.PRESERVED_SQL_USER_MESSAGE,
          assumptions: [],
          warnings: [this.PRESERVED_SQL_USER_MESSAGE],
          validationPassed: true
        },
        userMessage: this.PRESERVED_SQL_USER_MESSAGE
      };
    }

    // Step 5: Fallback - Plain-text handling when no valid SQL was found
    const plainText = this.extractPlainTextContent(trimmed);
    return {
      success: false,
      repaired: false,
      fallbackUsed: true,
      sqlPreserved: false,
      data: {
        understanding: question,
        sql: '',
        tablesUsed: [],
        explanation: plainText || this.INVALID_FORMAT_USER_MESSAGE,
        assumptions: [],
        warnings: [this.INVALID_FORMAT_USER_MESSAGE],
        validationPassed: false
      },
      userMessage: this.INVALID_FORMAT_USER_MESSAGE,
      errors: ['Failed to parse structured AI response and no valid SQL could be preserved']
    };
  }

  /**
   * Generic JSON parser with safe cleanup, deterministic repair, and fallback value.
   * Useful for other AI endpoints (cleaning, explanations, diagnostics).
   */
  public static parseGenericJson<T = any>(rawText: string, fallback: T): ParseGenericJsonResult<T> {
    const trimmed = (rawText || '').trim();
    if (!trimmed) {
      return { success: false, data: fallback, repaired: false, fallbackUsed: true };
    }

    // 1. Standard parse
    try {
      const parsed = JSON.parse(trimmed);
      return { success: true, data: parsed, repaired: false, fallbackUsed: false };
    } catch {}

    // 2. Fence cleanup
    const cleaned = this.stripMarkdownFences(trimmed);
    try {
      const parsed = JSON.parse(cleaned);
      return { success: true, data: parsed, repaired: true, fallbackUsed: false };
    } catch {}

    // 3. Deterministic repair
    try {
      const repaired = this.repairJson(cleaned);
      const parsed = JSON.parse(repaired);
      return { success: true, data: parsed, repaired: true, fallbackUsed: false };
    } catch (err: any) {
      return {
        success: false,
        data: fallback,
        repaired: false,
        fallbackUsed: true,
        errors: [String(err?.message || err)]
      };
    }
  }

  /**
   * Deterministic JSON repair function.
   * Corrects common model anomalies:
   * - missing commas between properties or array elements
   * - unescaped newlines and carriage returns inside string literals
   * - missing closing braces or brackets (truncated JSON)
   * - unclosed quotes
   * - single-quoted keys/strings
   * - trailing commas
   */
  public static repairJson(input: string): string {
    let str = input.trim();

    // 1. Strip markdown fences if still present
    str = this.stripMarkdownFences(str);

    // 2. Extract substring between first { or [ and last } or ] if conversational text surrounds it
    const firstBrace = str.indexOf('{');
    const firstBracket = str.indexOf('[');
    let startIdx = -1;
    if (firstBrace !== -1 && firstBracket !== -1) {
      startIdx = Math.min(firstBrace, firstBracket);
    } else {
      startIdx = firstBrace !== -1 ? firstBrace : firstBracket;
    }

    if (startIdx > 0) {
      str = str.substring(startIdx);
    }

    // 3. Convert single-quoted JSON keys and strings to double-quoted if string is mostly single-quoted
    if (str.startsWith("{'") || str.startsWith("[\'") || /'([a-zA-Z0-9_]+)'\s*:/.test(str)) {
      str = str.replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, '"$1"');
    }

    // 4. Sanitize raw newlines, carriage returns, tabs, and unescaped control chars inside string literals
    str = this.sanitizeStringLiterals(str);

    // 5. Insert missing commas between properties and array objects:
    // e.g. "value"\n "nextKey": -> "value",\n "nextKey":
    // or: 123\n "nextKey": -> 123,\n "nextKey":
    // or: true\n "nextKey": -> true,\n "nextKey":
    // or: }\n "nextKey": -> },\n "nextKey":
    // or: ]\n "nextKey": -> ],\n "nextKey":
    str = str.replace(
      /("(?:[^"\\]|\\.)*"|\btrue\b|\bfalse\b|\bnull\b|-?\d+(?:\.\d+)?|\]|\})\s*\n\s*(?="[a-zA-Z0-9_]+"\s*:)/g,
      '$1,\n'
    );

    // Missing commas between objects in an array:
    // }\n { -> },\n {
    str = str.replace(/\}\s*\n\s*\{/g, '},\n{');
    str = str.replace(/\}\s*\{/g, '}, {');
    str = str.replace(/\]\s*\n\s*\[/g, '],\n[');

    // Inline missing commas between string property and next property:
    // "prop1": "val1" "prop2": "val2"
    str = str.replace(
      /("(?:[^"\\]|\\.)*")\s+("[a-zA-Z0-9_]+"\s*:)/g,
      '$1, $2'
    );

    // Missing commas between strings in arrays:
    // ["item1"\n "item2"] -> ["item1",\n "item2"]
    str = str.replace(
      /("(?:[^"\\]|\\.)*")\s*\n\s*(?="(?:[^"\\]|\\.)*")/g,
      '$1,\n'
    );

    // 6. Remove trailing commas before closing braces/brackets
    str = str.replace(/,\s*([}\]])/g, '$1');

    // 7. Ensure unclosed strings and braces are properly closed
    str = this.closeUnclosedJson(str);

    return str;
  }

  /**
   * Sanitizes unescaped newlines and control characters inside double-quoted string literals.
   */
  public static sanitizeStringLiterals(str: string): string {
    let inString = false;
    let isEscaped = false;
    let result = '';

    for (let i = 0; i < str.length; i++) {
      const ch = str[i];

      if (inString) {
        if (isEscaped) {
          isEscaped = false;
          result += ch;
        } else if (ch === '\\') {
          isEscaped = true;
          result += ch;
        } else if (ch === '"') {
          inString = false;
          result += ch;
        } else if (ch === '\n') {
          result += '\\n';
        } else if (ch === '\r') {
          // Skip carriage return or fold with \n
          if (str[i + 1] === '\n') {
            i++;
          }
          result += '\\n';
        } else if (ch === '\t') {
          result += '\\t';
        } else {
          result += ch;
        }
      } else {
        if (ch === '"') {
          inString = true;
        }
        result += ch;
      }
    }

    return result;
  }

  /**
   * Closes unclosed quotes and matching brackets/braces for truncated JSON responses.
   */
  public static closeUnclosedJson(str: string): string {
    let inString = false;
    let isEscaped = false;
    const stack: ('{' | '[')[] = [];

    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (inString) {
        if (isEscaped) {
          isEscaped = false;
        } else if (ch === '\\') {
          isEscaped = true;
        } else if (ch === '"') {
          inString = false;
        }
      } else {
        if (ch === '"') {
          inString = true;
        } else if (ch === '{') {
          stack.push('{');
        } else if (ch === '[') {
          stack.push('[');
        } else if (ch === '}') {
          if (stack.length > 0 && stack[stack.length - 1] === '{') {
            stack.pop();
          }
        } else if (ch === ']') {
          if (stack.length > 0 && stack[stack.length - 1] === '[') {
            stack.pop();
          }
        }
      }
    }

    let closed = str;

    // If string was left open, close it
    if (inString) {
      closed += '"';
    }

    // Remove any trailing comma before closing
    closed = closed.replace(/,\s*$/, '');

    // Close remaining open brackets in reverse order
    while (stack.length > 0) {
      const open = stack.pop();
      if (open === '{') {
        closed += '}';
      } else if (open === '[') {
        closed += ']';
      }
    }

    return closed;
  }

  /**
   * Strips markdown code fences (```json ... ``` or ``` ... ```) and extracts outermost JSON.
   */
  public static stripMarkdownFences(str: string): string {
    let result = str.trim();

    // Match code block containing JSON
    const codeBlockMatch = result.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (codeBlockMatch && codeBlockMatch[1]) {
      result = codeBlockMatch[1].trim();
    } else {
      // Remove any loose fence markers
      result = result.replace(/```json/gi, '').replace(/```/g, '').trim();
    }

    // If there's conversational text before or after the JSON structure, extract between outermost delimiters
    const firstBrace = result.indexOf('{');
    const lastBrace = result.lastIndexOf('}');
    const firstBracket = result.indexOf('[');
    const lastBracket = result.lastIndexOf(']');

    let startIdx = -1;
    let endIdx = -1;

    if (firstBracket !== -1 && (firstBrace === -1 || firstBracket < firstBrace) && lastBracket !== -1 && lastBracket > firstBracket) {
      startIdx = firstBracket;
      endIdx = lastBracket + 1;
    } else if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      startIdx = firstBrace;
      endIdx = lastBrace + 1;
    }

    if (startIdx !== -1 && endIdx > startIdx) {
      result = result.substring(startIdx, endIdx).trim();
    }

    return result;
  }

  /**
   * Strictly validates that parsed object adheres to the expected AI SQL response schema.
   */
  public static validateSqlResponseSchema(obj: any): { isValid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return { isValid: false, errors: ['Response must be a non-null JSON object'] };
    }

    // Must have at least one recognized AI response property
    const hasRecognizedField =
      'sql' in obj ||
      'clarificationNeeded' in obj ||
      'explanation' in obj ||
      'understanding' in obj;

    if (!hasRecognizedField) {
      return { isValid: false, errors: ['Missing required response fields (sql, clarificationNeeded, or explanation)'] };
    }

    if ('sql' in obj && obj.sql !== null && typeof obj.sql !== 'string') {
      errors.push('Field "sql" must be a string');
    }

    if ('clarificationNeeded' in obj && obj.clarificationNeeded !== null && typeof obj.clarificationNeeded !== 'boolean') {
      errors.push('Field "clarificationNeeded" must be a boolean');
    }

    if ('tablesUsed' in obj && obj.tablesUsed !== null && !Array.isArray(obj.tablesUsed)) {
      errors.push('Field "tablesUsed" must be an array');
    }

    if ('assumptions' in obj && obj.assumptions !== null && !Array.isArray(obj.assumptions)) {
      errors.push('Field "assumptions" must be an array');
    }

    if ('warnings' in obj && obj.warnings !== null && !Array.isArray(obj.warnings)) {
      errors.push('Field "warnings" must be an array');
    }

    return { isValid: errors.length === 0, errors };
  }

  /**
   * Normalizes and sanitizes parsed response fields into StructuredAiSqlResponse.
   */
  public static normalizeSqlResponse(parsed: any, defaultUnderstanding: string): StructuredAiSqlResponse {
    return {
      understanding: typeof parsed.understanding === 'string' && parsed.understanding.trim()
        ? parsed.understanding.trim()
        : defaultUnderstanding,
      sql: typeof parsed.sql === 'string' ? parsed.sql.trim() : '',
      tablesUsed: Array.isArray(parsed.tablesUsed)
        ? parsed.tablesUsed.filter((t: any) => typeof t === 'string' && t.trim()).map((t: string) => t.trim())
        : [],
      explanation: typeof parsed.explanation === 'string' && parsed.explanation.trim()
        ? parsed.explanation.trim()
        : '',
      analyticalPlan: Array.isArray(parsed.analyticalPlan)
        ? parsed.analyticalPlan.filter((s: any) => typeof s === 'string' && s.trim()).map((s: string) => s.trim())
        : (typeof parsed.analyticalPlan === 'string' && parsed.analyticalPlan.trim() ? [parsed.analyticalPlan.trim()] : undefined),
      assumptions: Array.isArray(parsed.assumptions)
        ? parsed.assumptions.filter((a: any) => typeof a === 'string')
        : [],
      warnings: Array.isArray(parsed.warnings)
        ? parsed.warnings.filter((w: any) => typeof w === 'string')
        : [],
      clarificationNeeded: Boolean(parsed.clarificationNeeded),
      clarificationQuestion: typeof parsed.clarificationQuestion === 'string'
        ? parsed.clarificationQuestion
        : undefined,
      clarificationOptions: Array.isArray(parsed.clarificationOptions)
        ? parsed.clarificationOptions
        : undefined,
      suggestedVisualizations: Array.isArray(parsed.suggestedVisualizations)
        ? parsed.suggestedVisualizations
        : undefined,
      validationPassed: true
    };
  }

  /**
   * Extracts valid SQL query from text even if the surrounding JSON structure was malformed.
   */
  public static extractSqlFromText(text: string): string | null {
    if (!text) return null;

    // Pattern 1: Explicit "sql": "..." property with standard or escaped quotes
    const sqlPropMatch = text.match(/"sql"\s*:\s*"((?:[^"\\]|\\.)*)"/s);
    if (sqlPropMatch && sqlPropMatch[1]) {
      const unescaped = sqlPropMatch[1]
        .replace(/\\"/g, '"')
        .replace(/\\n/g, '\n')
        .replace(/\\t/g, '\t')
        .replace(/\\\\/g, '\\')
        .trim();
      if (this.isPlausibleSql(unescaped)) {
        return unescaped;
      }
    }

    // Pattern 2: "sql": followed by multiline text until next JSON key or closing brace
    const sqlLooseMatch = text.match(/"sql"\s*:\s*"([\s\S]*?)(?:",|"\s*\n\s*"|\s*\}$|\s*"[a-zA-Z0-9_]+"\s*:)/);
    if (sqlLooseMatch && sqlLooseMatch[1]) {
      const candidate = sqlLooseMatch[1]
        .replace(/\\"/g, '"')
        .replace(/\\n/g, '\n')
        .trim();
      if (this.isPlausibleSql(candidate)) {
        return candidate;
      }
    }

    // Pattern 3: Triple quoted "sql": """..."""
    const tripleQuoteMatch = text.match(/"sql"\s*:\s*"""([\s\S]*?)"""/);
    if (tripleQuoteMatch && tripleQuoteMatch[1]) {
      const candidate = tripleQuoteMatch[1].trim();
      if (this.isPlausibleSql(candidate)) {
        return candidate;
      }
    }

    // Pattern 4: Markdown SQL code block ```sql ... ```
    const codeBlockMatch = text.match(/```(?:sql)?\s*([\s\S]*?)\s*```/i);
    if (codeBlockMatch && codeBlockMatch[1]) {
      const candidate = codeBlockMatch[1].trim();
      if (this.isPlausibleSql(candidate)) {
        return candidate;
      }
    }

    // Pattern 5: Raw SQL statement starting with SELECT or WITH ending with semicolon or line break
    const rawSqlMatch = text.match(/\b((?:WITH\s+[\s\S]+?SELECT|SELECT)\s+[\s\S]+?(?:;|(?=\n\n|\n[a-zA-Z0-9_]+:|$|```)))/i);
    if (rawSqlMatch && rawSqlMatch[1]) {
      const candidate = rawSqlMatch[1].trim();
      // Clean trailing JSON remnants
      const cleanedCandidate = candidate.replace(/["}\]\s]+$/, '').trim();
      if (this.isPlausibleSql(cleanedCandidate)) {
        return cleanedCandidate;
      }
    }

    return null;
  }

  /**
   * Verifies if a string looks like a plausible SQL query.
   */
  public static isPlausibleSql(sql: string): boolean {
    if (!sql || typeof sql !== 'string') return false;
    const trimmed = sql.trim().replace(/;$/, '').trim();
    if (trimmed.length < 10) return false;

    const startsWithSelectOrWith = /^(?:WITH\s+[\s\S]+?SELECT|SELECT)\b/i.test(trimmed);
    if (!startsWithSelectOrWith) return false;

    // Reject incomplete queries ending in dangling keywords, punctuation, or operators
    if (/\b(?:WHERE|AND|OR|JOIN|ON|BY|GROUP|ORDER|HAVING|FROM|IN|NOT|LIKE|IS|BETWEEN|,)\s*$/i.test(trimmed)) {
      return false;
    }

    // Must have FROM clause with an identifier, or a complete constant expression
    const hasFromWithTable = /\bFROM\s+(?!WHERE\b|ORDER\b|GROUP\b|LIMIT\b|HAVING\b|SELECT\b)["`'a-zA-Z0-9_.]+/i.test(trimmed);
    const isConstantSelect = /^SELECT\s+[\d+\-*/()\s]+$/i.test(trimmed);

    if (!hasFromWithTable && !isConstantSelect) {
      return false;
    }

    // Must have a projection list after SELECT
    if (hasFromWithTable && !/^WITH\b/i.test(trimmed)) {
      const selectProjection = trimmed.match(/^SELECT\s+([\s\S]+?)\s+\bFROM\b/i);
      if (!selectProjection || !selectProjection[1].trim()) {
        return false;
      }
    }

    return true;
  }

  /**
   * Extracts clean plain-text explanation when structured parsing completely fails.
   */
  public static extractPlainTextContent(text: string): string {
    if (!text) return '';

    // If text contains an explanation property, extract its content
    const explanationMatch = text.match(/"explanation"\s*:\s*"((?:[^"\\]|\\.)*)"/s);
    if (explanationMatch && explanationMatch[1]) {
      return explanationMatch[1]
        .replace(/\\"/g, '"')
        .replace(/\\n/g, '\n')
        .trim();
    }

    // Strip markdown code fences
    const stripped = text.replace(/```[\s\S]*?```/g, '').trim();
    // Return first clean paragraph if readable
    const lines = stripped.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('{') && !l.endsWith('}'));
    if (lines.length > 0) {
      return lines.join(' ');
    }

    return '';
  }
}
