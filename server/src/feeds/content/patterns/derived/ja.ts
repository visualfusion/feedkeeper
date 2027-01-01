/** Patterns for derived plain text (`derivedText`), in Japanese. */
export default {
  credits: [] as readonly RegExp[],
  headMeta: [
    /^公開日時\s*[:：]\s*\d{4}[/年-]\d{1,2}[/月-]\d{1,2}/,
    /^目次\s*[:：]?$/,
    /^[^\n]{0,40}バックナンバー\s+最新号を読む/,
    /^\d{1,3}分で読める$/,
    /^\d{1,3}分で読め(?:る|ます)\s+(?:公開日時|更新日時|投稿日時|配信日時)\s*[:：]\s*\d{4}/u,
  ],
  ctas: [] as readonly RegExp[],
  comments: [] as readonly RegExp[],
  tagLabels: [] as readonly string[],
  sectionLabels: ["下に関連記事が続きます", "あなたにおすすめ"],
  leadingKickers: ["解説", "分析", "特集", "速報"],
};
