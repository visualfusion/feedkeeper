/** Tail section, comment/consent-wall, signup promo, and taxonomy heading patterns in Japanese. */
export default {
  commentRules: [] as readonly string[],
  consentWall: [
    "広告(?:付き|に同意して)で?続ける",
    "同意して(?:続ける|進む)",
    ".+へようこそ!?",
    "Cookie(?:と|および)プライバシーの?設定",
  ],
  signupPromo: [
    "新規登録して",
    "会員登録して",
    "アカウントを作成して",
    "登録するとできること",
  ],
  emptyAuthorHeading: ["この記事の著者", "著者プロフィール", "著者情報", "執筆者"],
  emptyCommentHeading: ["コメント", "トップコメント"],
  taxonomyPrefix: ["カテゴリー?", "タグ"],
  mentionedHeading: ["この記事で紹介した[^\\n]{0,20}"],
};
