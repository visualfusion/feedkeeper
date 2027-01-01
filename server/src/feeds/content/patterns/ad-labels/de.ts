/** Advertisement, sponsorship, and affiliate disclosure patterns in German. */
export default {
  labels: ["Anzeige", "Werbung", "Gesponsert"],
  slotLabels: ["Anzeige", "Werbung"],
  productLabels: ["Produkthinweis", "Produktempfehlung"],
  disclosures: [
    /^(?:Dieser (?:Beitrag|Artikel) enthält (?:Affiliate|Werbe)[- ]?links?)/i,
  ],
  ads: [
    /^(?:Anzeige|Werbung|Gesponsert)\s*:?$/i,
    /\bProvision\b.{0,60}\b(?:Links?|Einkäufe|Käufe)\b/i,
  ],
};
