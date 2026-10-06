export type AiIntentType =
  | 'DATA_QUERY'
  | 'CONVERSATIONAL'
  | 'HELP'
  | 'AMBIGUOUS'
  | 'DATASET_ANALYSIS'
  | 'CLEANING_RECOMMENDATION';

export interface IntentClassificationResult {
  intent: AiIntentType;
  confidence: number;
  response?: string;
  clarificationQuestion?: string;
  clarificationOptions?: string[];
}

export class IntentClassificationService {
  private static readonly GREETING_REGEX = /^(hi+|hello+|hey+|heya|howdy|hola|greetings)(\s+there|\s+datapilot|\s+ai)?$/i;
  private static readonly THANKS_REGEX = /^(thanks+|thank\s+you(\s+so\s+much|\s+very\s+much)?|thx|appreciate\s+it|much\s+appreciated)$/i;
  private static readonly WELLBEING_REGEX = /^(how\s+are\s+you(\s+doing)?|how('s|\s+is)\s+it\s+going|what('s|\s+is)\s+up|sup|how\s+are\s+things)\??$/i;
  private static readonly IDENTITY_REGEX = /^(who\s+are\s+you|what\s+are\s+you|what\s+can\s+you\s+do|help\s+me)\??$/i;
  private static readonly FAREWELL_REGEX = /^(bye+|goodbye+|cya|see\s+you(\s+later)?|talk\s+to\s+you\s+later)$/i;
  private static readonly TIME_GREETING_REGEX = /^(good\s+(morning|afternoon|evening|day|night))(\s+there|\s+datapilot|\s+ai)?$/i;
  private static readonly PLEASANTRY_REGEX = /^(ok+|okay|great|cool|awesome|nice|perfect|got\s+it|sounds\s+good|sure)$/i;

  /**
   * Deterministically classifies user input into CONVERSATIONAL, HELP, AMBIGUOUS, or DATA_QUERY
   */
  public static classify(input: string): IntentClassificationResult {
    const raw = (input || '').trim();
    if (!raw) {
      return {
        intent: 'CONVERSATIONAL',
        confidence: 1.0,
        response: 'Hi! 👋 What would you like to analyze?'
      };
    }

    // Normalized text (lower case, stripped excess punctuation)
    const normalized = raw.toLowerCase().replace(/[.!,?~]+$/, '').trim();

    // 1. Check CONVERSATIONAL greetings & pleasantries
    if (this.GREETING_REGEX.test(normalized)) {
      return {
        intent: 'CONVERSATIONAL',
        confidence: 1.0,
        response: 'Hi! 👋 What would you like to analyze?'
      };
    }

    if (this.TIME_GREETING_REGEX.test(normalized)) {
      const match = normalized.match(/good\s+(morning|afternoon|evening|day|night)/i);
      const timeOfDay = match ? match[1].toLowerCase() : 'day';
      return {
        intent: 'CONVERSATIONAL',
        confidence: 1.0,
        response: `Good ${timeOfDay}! 👋 What would you like to analyze today?`
      };
    }

    if (this.WELLBEING_REGEX.test(normalized)) {
      return {
        intent: 'CONVERSATIONAL',
        confidence: 1.0,
        response: "I'm doing well, thank you! 😊 Ready to help you query, visualize, and analyze your data. What would you like to explore?"
      };
    }

    if (this.THANKS_REGEX.test(normalized)) {
      return {
        intent: 'CONVERSATIONAL',
        confidence: 1.0,
        response: "You're very welcome! Let me know if you need any more queries, calculations, or visualizations."
      };
    }

    if (this.FAREWELL_REGEX.test(normalized)) {
      return {
        intent: 'CONVERSATIONAL',
        confidence: 1.0,
        response: 'Goodbye! Happy analyzing, and feel free to return whenever you have questions about your data.'
      };
    }

    if (this.PLEASANTRY_REGEX.test(normalized)) {
      return {
        intent: 'CONVERSATIONAL',
        confidence: 0.95,
        response: 'Sounds good! Whenever you are ready, ask me a question about your connected data.'
      };
    }

    if (this.IDENTITY_REGEX.test(normalized)) {
      return {
        intent: 'CONVERSATIONAL',
        confidence: 1.0,
        response: "I'm DataPilot AI, your schema-aware database analyst. I can write optimized, read-only SQL queries, build dashboards, explain data trends, and assist with data quality and cleaning. What would you like to analyze?"
      };
    }

    // 2. Check HELP intents (how to use DataPilot features)
    const helpResult = this.checkHelpIntent(normalized, raw);
    if (helpResult) {
      return helpResult;
    }

    // 3. Check AMBIGUOUS single-keyword or vague topic inputs (e.g. "sales", "orders")
    const ambiguousResult = this.checkAmbiguousIntent(normalized, raw);
    if (ambiguousResult) {
      return ambiguousResult;
    }

    // 4. Default: DATA_QUERY
    return {
      intent: 'DATA_QUERY',
      confidence: 0.9
    };
  }

  /**
   * Identifies product usage/help questions and returns targeted guidance
   */
  private static checkHelpIntent(normalized: string, _raw: string): IntentClassificationResult | null {
    // Distinguish help from data questions (e.g. "How many orders" is data query, "How do I create a dashboard" is help)
    const isHelpQuestion =
      /^(how\s+(do|can|to|would)\s+i|where\s+(do|can)\s+i|can\s+i|help\s+with|how\s+to\s+use)\b/i.test(normalized) ||
      /\b(how\s+to\s+create|how\s+to\s+export|how\s+to\s+connect)\b/i.test(normalized);

    if (!isHelpQuestion) {
      return null;
    }

    // Check specific DataPilot features
    if (/\b(dashboard|dashboards|widget|widgets)\b/i.test(normalized)) {
      return {
        intent: 'HELP',
        confidence: 0.95,
        response:
          'To create or manage dashboards in DataPilot:\n\n' +
          '1. Click **Dashboards** in the top navigation bar.\n' +
          '2. Click **Create New Dashboard** or use **Generate with AI** to create automated layouts.\n' +
          '3. Add chart widgets (Bar, Line, Area, Pie, KPI metric cards) connected to your database tables.\n' +
          '4. Drag and resize widgets on the interactive canvas, then save or share your dashboard.'
      };
    }

    if (/\b(export|csv|excel|xlsx|json|download)\b/i.test(normalized)) {
      return {
        intent: 'HELP',
        confidence: 0.95,
        response:
          'To export your data from DataPilot:\n\n' +
          '1. Execute your query in the **SQL** workspace or browse tables.\n' +
          '2. In the query results panel, click the **Export** button in the top-right toolbar.\n' +
          '3. Choose your format: **CSV**, **Excel (.xlsx)**, or **JSON**.\n' +
          'DataPilot supports full dataset exports up to 100,000 rows with background processing.'
      };
    }

    if (/\b(connect|connection|postgresql|postgres|mysql|sqlite|oracle|sql\s*server)\b/i.test(normalized)) {
      return {
        intent: 'HELP',
        confidence: 0.95,
        response:
          'To connect a database in DataPilot:\n\n' +
          '1. Click **Connect Database** in the top navigation.\n' +
          '2. Select your dialect: **PostgreSQL**, **MySQL**, **SQLite**, **SQL Server**, or **Oracle**.\n' +
          '3. Enter your connection credentials (Host, Port, Database, User, Password) or select an SQLite file.\n' +
          '4. Click **Test Connection** to verify reachability, then **Connect**.\n' +
          'Credentials are encrypted server-side with AES-256.'
      };
    }

    if (/\b(clean|cleaning|deduplicate|duplicates|outlier|outliers|missing\s*values|pipeline)\b/i.test(normalized)) {
      return {
        intent: 'HELP',
        confidence: 0.95,
        response:
          'To clean and prepare data in DataPilot:\n\n' +
          '1. Click **Cleaning** in the top navigation bar.\n' +
          '2. Select your active table from the left schema sidebar.\n' +
          '3. Use automated remediation: remove duplicates, impute missing values, cap outliers (IQR/Z-Score), or standardize casing.\n' +
          '4. Preview step diffs before applying or export the cleaned dataset directly.'
      };
    }

    if (/\b(lineage|dependencies|impact)\b/i.test(normalized)) {
      return {
        intent: 'HELP',
        confidence: 0.95,
        response:
          'To view data lineage in DataPilot:\n\n' +
          '1. Click **Lineage** in the top navigation bar.\n' +
          '2. Inspect upstream source tables, foreign key relationships, downstream queries, and dashboards.\n' +
          '3. Click on any node to view column mappings, schema dependencies, and impact analysis.'
      };
    }

    if (/\b(ai\s*provider|change\s*model|openai|ollama|gemini|groq|openrouter)\b/i.test(normalized)) {
      return {
        intent: 'HELP',
        confidence: 0.95,
        response:
          'To configure your AI Provider and Model in DataPilot:\n\n' +
          '1. Open the AI Assistant panel and click the **Settings (gear)** icon in the header.\n' +
          '2. Select your provider (**Gemini**, **OpenAI**, **Ollama**, **OpenRouter**, **Groq**, or **Custom OpenAI-Compatible**).\n' +
          '3. Enter your API key and model (or click "Fetch Available Models").\n' +
          '4. Click **Test Connection** then **Save Settings**.\n' +
          'API keys are stored encrypted server-side and never sent to the browser.'
      };
    }

    // General help response
    return {
      intent: 'HELP',
      confidence: 0.85,
      response:
        'DataPilot is your all-in-one database and analytics workspace. Here is what you can do:\n\n' +
        '- **SQL Workspace**: Run read-only queries with schema autocomplete, linting, and export.\n' +
        '- **AI Copilot**: Ask questions in plain English to generate optimized queries and insights.\n' +
        '- **Visuals & Dashboards**: Build charts and interactive reporting dashboards.\n' +
        '- **Data Cleaning & Quality**: Automated profiling, deduplication, and anomaly detection.\n\n' +
        'What specific feature would you like to learn more about?'
    };
  }

  /**
   * Detects ambiguous single-word or vague requests (e.g. "sales", "orders")
   * and asks for clarification instead of generating a generic fallback SELECT * query.
   */
  private static checkAmbiguousIntent(normalized: string, raw: string): IntentClassificationResult | null {
    // Strip punctuation
    const words = normalized.split(/\s+/).filter(Boolean);

    // If query has 3 or more words, it usually has sufficient query intent (e.g. "show total sales")
    if (words.length > 2) {
      return null;
    }

    // Words indicating intentional action should NOT be treated as ambiguous
    const actionWords = [
      'show', 'list', 'select', 'get', 'find', 'count', 'sum', 'avg', 'average',
      'min', 'max', 'total', 'top', 'bottom', 'group', 'order', 'where', 'how',
      'which', 'who', 'what', 'when', 'why'
    ];

    const hasActionWord = words.some(w => actionWords.includes(w));
    if (hasActionWord && words.length > 1) {
      return null;
    }

    // Common vague noun topics
    const commonTopics: Record<string, { name: string; options: string[] }> = {
      sales: {
        name: 'sales',
        options: ['Total sales revenue', 'Sales by month', 'Top selling products', 'Sales by customer']
      },
      orders: {
        name: 'orders',
        options: ['Total order count', 'Recent orders', 'Orders by status', 'Average order value']
      },
      customers: {
        name: 'customers',
        options: ['Total customer count', 'Top customers by spend', 'New customers by month', 'Customers by region']
      },
      products: {
        name: 'products',
        options: ['Product catalog listing', 'Top products by revenue', 'Low stock products', 'Products by category']
      },
      revenue: {
        name: 'revenue',
        options: ['Total revenue to date', 'Monthly revenue trend', 'Revenue by product', 'Revenue by country']
      },
      users: {
        name: 'users',
        options: ['Total user count', 'Active users', 'User signups over time']
      },
      inventory: {
        name: 'inventory',
        options: ['Current inventory levels', 'Low stock alerts', 'Inventory value by category']
      }
    };

    const firstWord = words[0];
    if (commonTopics[firstWord]) {
      const topic = commonTopics[firstWord];
      return {
        intent: 'AMBIGUOUS',
        confidence: 0.95,
        clarificationQuestion: `What would you like to know about ${topic.name}—for example, total ${topic.name}, ${topic.name} by month, or top ${topic.name}?`,
        clarificationOptions: topic.options
      };
    }

    // For single standalone words without actions (e.g. "data", "stats", "metrics")
    if (words.length === 1 && !hasActionWord && words[0].length >= 3) {
      const term = words[0];
      return {
        intent: 'AMBIGUOUS',
        confidence: 0.9,
        clarificationQuestion: `What would you like to analyze about "${raw}"? For example, total count, breakdown by category, or recent trends?`,
        clarificationOptions: [`Total count of ${term}`, `${term} trends over time`, `Top ${term}`]
      };
    }

    return null;
  }
}
