/**
 * Blocks, in Japanese, that publishers put into their text without being part of the story. A block counts only when its whole text is one
 * of these lines (see `noise/boilerplate.ts`), so a sentence of the story that contains the words stays.
 */
export const ANYWHERE: readonly RegExp[] = [
  // Calls to follow the site on Google or elsewhere.
  /^(?:Google(?: ニュース)?でフォロー(?:する)?|Google ニュースで[^.!?。]{2,40}をフォロー)$/i,
  /^Google(?:ニュース)?に[^.!?。]{1,40}を追加[：:]?$/i,
  /^(?:Googleで)?[^.!?。]{0,40}優先(?:ソース|的なソース)(?:として|に)(?:追加|設定)(?:する)?[^.!?。]{0,60}[。.]?$/i,
  /^Google(?:ニュース|検索)?で(?:最新記事|アップデート)を見逃さない(?:ように|ために)[\s\S]{0,200}$/u,
  /^Google(?:ニュース|検索)?で[^。！？\n]{1,40}(?:の記事を)?優先的に表示できます[。.]?$/u,
  // The text of download buttons whose picture is gone.
  /^(?:App Storeからダウンロード|Google Playで手に入れよう|Google Playで入手|App Storeでダウンロード|Google Playで[^.!?。]{2,40}を入手)$/i,
  // A picture's filename shown as text.
  /^[\w\-. ]{3,120}\.(?:jpe?g|png|webp|gif|avif)$/i,
  /^(?:友達に紹介(?:する)?|この記事を共有(?:する)?|コメントを残す)[。.]?$/u,
];

/** Orphaned recommendation headings without a following list. */
export const ORPHAN_HEADINGS: readonly RegExp[] = [
  /^(?:関連記事|この記事に関連する記事|関連トピック|おすすめ記事|オススメ記事|編集部のおすすめ|あなたにおすすめ|人気の記事|人気記事|最新記事|新着記事|注目の記事|トップコメント|もっと読む[？?]|この記事を(?:シェア|共有)(?:する)?\s*[：:]?|ニュースレター\s*[:：]?)$/i,
];

/** Footers at the end of the text; they count only in the second half. */
export const TRAILING: readonly RegExp[] = [
  /^(?:この記事|本記事|本稿).{3,120}(?:で初出|に初出|で公開|に掲載|転載).*$/i,
  /^(?:この記事について(?:話し合う|語る|コメント)|コメントする)\b.{0,40}$/i,
  /^(?:関連記事|トピック|タグ|関連タグ):.{0,200}$/i,
  // Author social follow lines at the end of an article.
  /^[^.!?。]{1,40}(?:をフォロー|のSNS)\s*[:：]\s*(?:X(?:\s*\/\s*Twitter)?|Twitter|Bluesky|Mastodon|Threads|Instagram|Facebook|YouTube|LinkedIn|TikTok|RSS)\b.{0,120}$/i,
  ...ORPHAN_HEADINGS,
  // Calls at the end of an article to follow on Google News or download the app.
  /^(?:さらに[^.!?。]{2,40}[？?]\s*)?(?:Google(?:ニュース|ディスカバー)?で[^.!?。]{2,40}をフォロー(?:するか、公式アプリを入手)?|公式アプリを入手)[。.]?$/i,
  // Social follow prompts at the end of an article.
  /^(?:画像\s*©[^●•\n]{1,60}\s*[●•]\s*)?(?:最新記事[^。？?]{0,80}[？?]\s*|この記事が気に入ったら、?\s*)?(?:Facebook|Twitter|X|Instagram|Bluesky|Mastodon|Threads|Googleニュース|LinkedIn|Reddit|YouTube)[^。！？\n]{0,60}でフォロー[^。！？\n]{0,60}[。！!]?$/i,
  // Podcast host privacy & AdChoices footers.
  /^[A-Za-z0-9 .-]{2,40}でホスティングされています。.*プライバシー.*$/i,
  /^広告の(?:選択|設定)について詳しくは\s*[^\s]{3,100}\s*をご覧ください[。.]?$/u,
  /^プライバシー(?:ポリシー|情報)については\s*[^\s]{3,100}\s*をご覧ください[。.]?$/u,
  // Trailing teaser link lines.
  /^(?:続きを読む|続きはこちら|記事を読む|全文を読む)$/u,
  /^(?:誤字|間違い)を報告(?:する)?[。.]?$/u,
  /^下に関連記事が続きます[。.]?$/u,
  /^(?:この(?:連載|シリーズ|特集|著者|カテゴリー?)の記事をもっと見る|関連記事をもっと見る|記事一覧を見る)[。.]?$/u,
  /^[^。！？\n]{1,30}の他の記事$/u,
  /^[※＊*]?(?:『[^』]{1,30}』による)?[^。！？\n]{0,40}(?:関連記事|特集記事)はこちら[。.]?$/u,
  /^[^。！？\n]{1,60}をお読みいただきありがとうございます[！!]?\s*この記事は公開[^。！？\n]{0,40}共有[^。！？\n]{0,20}[。.]?$/u,
  /^(?:[^。！？\n]{0,100}(?:質の高い|独立した)ジャーナリズム[^。！？\n]{0,80}[。！]\s*)?(?:定期)?購読(?:する|いただく)ことで[^。！？\n]{0,100}(?:支援|サポート|支え)[^。！？\n]{0,40}[。！.]?$/u,
];

/** Copy of a newsletter signup box (container with a form before Readability, or orphaned box afterwards). */
export const NEWSLETTER_BOX: readonly RegExp[] = [
  /(?:(?:日刊|週刊|月刊|無料).{0,20}(?:ニュースレター|メルマガ)|(?:ニュースレター|メルマガ).{0,120}(?:登録|購読|受信|メールボックス|無料))/,
];
