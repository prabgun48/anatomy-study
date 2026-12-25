// Turns pasted notes into text cards, one per line.

// Tried in this order, so the clearest separator on a line wins.
const SEPARATORS = [/\t+/, /\s*\|\s*/, /\s*::\s*/, /\s*=\s*/, /\s+[–—]\s+/, /\s+-\s+/, /:\s+/];
// List markers as Word, Google Docs and PDF files paste them. Word's second level is an "o" and a tab.
const BULLET = /^(?:[•●○◦▪■‣⁃∙·*–—\uf0a7\uf0b7-]|o(?=\t)|\d{1,3}[.)])(?:\s+|$)/;

/**
 * Each line becomes { front, back }, or { line } when no separator was found.
 * Handles notes ("Distal - farther from the trunk"), Quizlet exports and spreadsheet
 * columns (tab), and "question | answer".
 */
export function parseCards(text) {
  return text.split(/\r?\n/).map((l) => l.trim().replace(BULLET, '')).filter(Boolean).map((line) => {
    for (const separator of SEPARATORS) {
      const found = separator.exec(line);
      const front = found && line.slice(0, found.index).trim();
      const back = found && line.slice(found.index + found[0].length).trim();
      if (front && back) return { front, back };
    }
    return { line };
  });
}
