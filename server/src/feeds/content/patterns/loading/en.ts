/**
 * Whole-line placeholders that a script replaces with content (a comment box, a gallery, a player). A reader that does not run the
 * script keeps them as text. Only a block that holds nothing else counts, so a sentence that contains the word stays.
 */
export default [
  /^(?:loading|please wait)(?:\s*(?:\.{3}|…))?$/i,
  // The heading of a comment box that a script fills.
  /^(?:what do you think(?: so far)?|join the (?:conversation|discussion))\??$/i,
  /^[([]?(?:please\s+enable\s+javascript|javascript\s+(?:is\s+required|must\s+be\s+enabled))\b[^\n]{0,120}[)\]]?$/i,
  /^something went wrong\.?\s*(?:please\s+)?(?:refresh|reload)\s+the\s+page(?:\s+and\/or\s+try\s+again)?\.?$/i,
  /^(?:[^\s!?\n]+(?:\s+[^\s!?\n]+){0,5})\s+requires?\s+javascript\b[^\n]{0,160}$/i,
];
