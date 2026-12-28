/** "FAMILY, PEOPLE AND PRONOUNS" -> "Family, people and pronouns" */
export const sentenceCase = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();

export const signCount = (n: number): string =>
  `${n.toLocaleString('en-GH')} ${n === 1 ? 'sign' : 'signs'}`;

/** Headwords past this length switch to the narrowest cut of the display face. */
export const isLongWord = (word: string): boolean => word.length > 13;
