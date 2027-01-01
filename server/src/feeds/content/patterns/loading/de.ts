/** Placeholders, in German, that a script replaces with content. Without the script they stay in the text. See `en.ts`. */
export default [
  /^(?:wird geladen|lädt|bitte warten)(?:\s*(?:\.{3}|…))?$/i,
  // Die Überschrift eines Kommentarfelds, das ein Skript füllt.
  /^(?:was (?:denkst|meinst) du(?: bisher)?|was denken sie(?: bisher)?|diskutieren sie mit|diskutiere mit)\??$/i,
  /^[([]?(?:bitte\s+(?:aktiviere|aktivieren\s+Sie)\s+javascript|javascript\s+(?:ist\s+erforderlich|wird\s+benötigt|muss\s+aktiviert\s+sein))\b[^\n]{0,120}[)\]]?$/i,
  /^(?:etwas ist schiefgelaufen|ein fehler ist aufgetreten)\.?\s*(?:bitte\s+)?(?:lade|laden\s+sie)\s+die\s+seite\s+neu[^\n]{0,80}\.?$/i,
  /^(?:[^\s!?\n]+(?:\s+[^\s!?\n]+){0,5})\s+benötigt\s+javascript\b[^\n]{0,160}$/i,
];
