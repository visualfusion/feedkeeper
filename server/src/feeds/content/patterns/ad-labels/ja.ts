/** Advertisement, sponsorship, and affiliate disclosure patterns in Japanese. */
export default {
  labels: ["広告", "広告掲載", "スポンサー(?:記事|コンテンツ)?", "宣伝"],
  slotLabels: ["広告", "広告掲載", "宣伝"],
  productLabels: ["商品紹介", "商品案内", "製品紹介"],
  disclosures: [
    /^※?\s*(?:本ページ|当サイト|この記事|本記事)[^。\n]{0,40}(?:アフィリエイト|広告|プロモーション)/,
  ],
  ads: [] as readonly RegExp[],
};
