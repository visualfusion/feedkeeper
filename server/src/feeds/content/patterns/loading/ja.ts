/**
 * Whole-line placeholders, in Japanese, that a script replaces with content. A reader that does not run the script
 * keeps them as text. Only a block that holds nothing else counts.
 */
export default [
  /^(?:読み込み中|ロード中|少々お待ちください)(?:\s*(?:\.{3}|…))?$/i,
  // スクリプトが埋めるコメント欄の見出し。
  /^(?:ここまでの感想は|ディスカッションに参加(?:する)?)[?？]?$/i,
  /^[（(\[]?javascript(?:を有効にしてください|が必要です|を有効にする必要があります)[^\n]{0,80}[）)\]]?$/iu,
];
