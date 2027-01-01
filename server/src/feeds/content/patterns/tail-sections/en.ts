/** Tail section, comment/consent-wall, signup promo, and taxonomy heading patterns in English. */
export default {
  commentRules: [
    "(?:Comment(?:ing)?|Community|Discussion|House) (?:rules|guidelines|policy|policies)",
    "Rules for comments",
    "Commenting rules",
  ],
  consentWall: [
    "Continue with (?:ads|advertising|personalized advertising)",
    "(?:Accept|Agree) and continue",
    "Welcome to [^.!?]{2,40}!?",
    "Cookie (?:and|&) (?:privacy|tracking) settings",
    "Privacy (?:and|&) cookie policy",
  ],
  signupPromo: [
    "register as a new user",
    "sign up (?:to|for|now to) (?:use|get|unlock)",
    "what you can do with signing up",
    "create (?:a )?free account to",
  ],
  emptyAuthorHeading: ["About the author"],
  emptyCommentHeading: ["Comments?", "Top[- ]Comments?"],
  taxonomyPrefix: ["Tags?", "Categories", "Category", "Topics?"],
  mentionedHeading: ["Mentioned in this article"],
};
