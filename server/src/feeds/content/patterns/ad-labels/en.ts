/** Advertisement, sponsorship, and affiliate disclosure patterns in English. */
export default {
  labels: [
    "Advertisement",
    "Advertising",
    "Advertorial",
    "Ads?",
    "Sponsored(?: content| post)?",
    "Paid (?:content|post)",
    "Buy\\s+PR",
    "Special\\s*PR",
    "Promoted",
    "PR",
  ],
  slotLabels: ["Advertisement", "Advertising", "Ads?"],
  productLabels: ["Product (?:notice|recommendation)"],
  disclosures: [
    /^(?:This (?:post|article|page) (?:contains|includes) (?:some )?affiliate links)/i,
  ],
  ads: [
    /^(?:Advertisement|Advertorial|Sponsored|Promoted)\s*:?$/i,
    /\b(?:affiliate|partner)[- ]?links?\b/i,
    /\bwe (?:may|might) (?:receive|earn) a commission\b/i,
    /^FTC:/i,
    /\bClick Here to Buy\b/i,
    /^Hurry,/i,
    /^Worth checking out on Amazon/i,
  ],
};
