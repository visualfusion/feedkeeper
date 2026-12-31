/** Headings, in Japanese, that start a list of other articles. See `en.ts` for how they are used. */
export default [
  /^(?:関連記事|関連コンテンツ|おすすめ記事|オススメ記事|あわせて読みたい|人気の記事|人気記事|アクセスランキング|注目の記事|こちらもおすすめ|最新記事|新着記事|関連リンク)[:：]?$/i,
  // A site's welcome with logo and links at the end of the text.
  /^.+へようこそ!?$/i,
];
