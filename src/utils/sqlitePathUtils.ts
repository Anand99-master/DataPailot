/**
 * Safely extracts the filename from a SQLite database file path.
 * Handles both Windows (\) and Unix (/) style paths, relative paths, and safe fallbacks.
 *
 * Example:
 *   "C:\\Users\\amans\\Desktop\\Data Analysis Project\\DataPailot\\data\\datapilot_demo.sqlite"
 *   -> "datapilot_demo.sqlite"
 *   "data/datapilot_demo.sqlite"
 *   -> "datapilot_demo.sqlite"
 */
export function extractSqliteFilename(filePath?: string): string {
  if (!filePath || typeof filePath !== 'string') {
    return 'SQLite Database';
  }

  const trimmed = filePath.trim();
  if (!trimmed) {
    return 'SQLite Database';
  }

  // Normalize all backslashes to forward slashes for cross-platform handling
  const normalized = trimmed.replace(/\\/g, '/');

  // If path ends with a slash (folder path), no filename is present
  if (normalized.endsWith('/')) {
    return 'SQLite Database';
  }

  // Get final component
  const parts = normalized.split('/');
  const filename = parts.pop();

  if (!filename || filename.trim() === '' || filename === ':memory:') {
    return filename === ':memory:' ? 'In-Memory SQLite' : 'SQLite Database';
  }

  return filename.trim();
}
