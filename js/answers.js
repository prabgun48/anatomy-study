// Typed-answer checking. Pure functions.

/** Fold differences that never matter: case, accents, punctuation, "&" for "and", leading articles. */
export function normalize(text) {
  return String(text ?? '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’‘`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}+]+/gu, ' ')
    .trim()
    .replace(/^((the|a|an) )+(?=\S)/, '');
}

/** The ways an accepted answer may be typed: as written, or without a part in (parentheses). */
const forms = (answer) => [answer, String(answer).replace(/\([^)]*\)/g, ' ')].map(normalize).filter(Boolean);

/** Spaces and hyphens are optional: "antero-posterior" and "anteroposterior" are the same answer. */
const same = (a, b) => a.replaceAll(' ', '') === b.replaceAll(' ', '');

/** Edit distance where swapping two neighbouring letters counts as one edit. */
export function distance(a, b) {
  let before = [], prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        row[j] = Math.min(row[j], before[j - 2] + 1);
      }
    }
    before = prev;
    prev = row;
  }
  return prev[b.length];
}

const allowedTypos = (len) => (len >= 9 ? 2 : len >= 5 ? 1 : 0);

/**
 * Compare a typed answer with the accepted answers.
 * result: 'blank' | 'correct' | 'close' | 'wrong'
 *
 * 'close' is never treated as correct: one letter can be a different structure
 * (ilium / ileum). `otherTerms` are answers belonging to other items; typing one
 * of those exactly is 'wrong' even when it is one letter away.
 */
export function checkAnswer(input, answers, otherTerms = []) {
  const typed = normalize(input);
  if (!typed) return { result: 'blank' };
  const accepted = answers.flatMap(forms);
  if (accepted.some((a) => same(a, typed))) return { result: 'correct' };
  const other = otherTerms.find((t) => forms(t).some((f) => same(f, typed)));
  if (other) return { result: 'wrong', confusedWith: other };
  const near = accepted.some((a) => distance(typed, a) <= allowedTypos(a.length));
  return { result: near ? 'close' : 'wrong' };
}

/** Rating to highlight after a single typed answer. Blank means self-graded: no suggestion. */
export const suggestForAnswer = (result) =>
  ({ correct: 'good', close: 'hard', wrong: 'again' })[result] ?? null;

/** Rating to highlight after a labeling exercise. */
export function suggestForLabels(right, total) {
  if (right === total) return 'good';
  return right / total >= 0.8 ? 'hard' : 'again';
}
