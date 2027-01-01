/**
 * Blocks, in English, that publishers put into their text without being part of the story. A block counts only when its whole text is one
 * of these lines (see `noise/boilerplate.ts`), so a sentence of the story that contains the words stays.
 */
export const ANYWHERE: readonly RegExp[] = [
  // Calls to follow the site on Google or elsewhere.
  /^(?:Follow us|Follow [^.!?]{2,40}) on Google(?: News| Discover)?$/i,
  /^Add [^.!?]{1,40} (?:on|to) Google:?$/i,
  /^Add(?: [^.!?]{2,50})? as a preferred (?:source|publisher)(?: on Google)?[^.!?]{0,80}\.?$/i,
  /^Set(?: [^.!?]{1,50})? as (?:a |your )?preferred (?:news )?source(?: on Google)?[^.!?]{0,80}\.?$/i,
  /^(?:Never|Don't) miss our updates on Google\b[\s\S]{0,300}$/i,
  // The text of download buttons whose picture is gone.
  /^(?:Download on the (?:App|Mac App) Store|Get it on Google Play|Available on Google Play|[^.!?]{2,40} (?:for Android )?on Google Play)$/i,
  // A picture's filename shown as text.
  /^[\w\-. ]{3,120}\.(?:jpe?g|png|webp|gif|avif)$/i,
  // Newsletter footer chrome (Substack, Ghost, Beehiiv): action links and sign-off lines that arrive inside the article body.
  /^(?:View (?:this email |it )?in (?:your )?browser|Subscribe(?: now| here| to [^.!?]{1,80})?|Share(?: this (?:post|article|story))?|Refer a friend|Unsubscribe(?: here)?|Get the app|Leave a comment)\.?$/i,
  /^Forwarded this email\?(?:\s+Subscribe[^.!?]{0,80}\.?)?$/i,
  /^You(?:'re| are) receiving this (?:email )?because you subscribed to [^.!?]{1,80}\.?$/i,
  /^(?:skip past|after)\s+newsletter\s+promotion\.?$/i,
];

/** Orphaned recommendation headings without a following list. */
export const ORPHAN_HEADINGS: readonly RegExp[] = [
  /^(?:Top Stories|Trending(?: Now| Stories)?|More (?:Stories|Articles|on this topic)|Related (?:Articles|Stories|Posts)|Editors'? Picks|Editorial Recommendations|Most (?:Read|Popular)|Recommended(?: for you)?|Top Comments|Ready for more\?|Share this (?:story|article|post)\s*:?|Newsletter\s*[:：]?)$/i,
];

/** Footers at the end of the text; they count only in the second half. */
export const TRAILING: readonly RegExp[] = [
  /^(?:This|The) (?:article|post),? .{3,200} (?:first )?appeared (?:first )?on .{2,100}\.?$/i,
  /^Discuss this (?:article|story|post)\b.{0,40}$/i,
  // MacRumors: the related links under every article.
  /^Related Roundups?:.{0,300}$/i,
  /^(?:Tag|Tags|Buyer's Guides?|Related Forums?):.{0,200}$/i,
  // The Verge: the box that offers to follow the story's topics and authors.
  /^Follow topics and authors from this story\b.{0,200}$/i,
  // Author social follow lines at the end of an article.
  /^Follow [^.!?]{1,60}:\s*(?:X(?:\s*\/\s*Twitter)?|Twitter|Bluesky|Mastodon|Threads|Instagram|Facebook|YouTube|LinkedIn|TikTok|RSS)\b.{0,120}$/i,
  ...ORPHAN_HEADINGS,
  // Calls at the end of an article to follow on Google News or download the app.
  /^(?:Want more [^.!?]{2,50}\?\s*)?(?:Then\s+)?follow\s+[^.!?]{2,50}\s+on\s+Google(?:\s+News|\s+Discover)?(?:\s+or\s+(?:get|download)\s+our\s+app)?\.?$/i,
  // Social follow prompts at the end of an article.
  /^(?:Images?\s+©[^●•\n]{1,60}\s*[●•]\s*)?(?:(?:Want to (?:hear|know|read) (?:about|more)[^.!?]{0,120}\?|Found this (?:article|story|post) interesting\?|If you (?:liked|enjoyed) this (?:article|story|post),\s*)\s*)?Follow us on (?:Facebook|Twitter|X|Instagram|Bluesky|Mastodon|Threads|Google News|LinkedIn|Reddit|YouTube)\b[^.!?\n]{0,160}[.!]?(?:\s*\[\s*Read[^\]]*\])?$/i,
  // Podcast host privacy and AdChoices footers (Acast, Simplecast/AdsWizz, Megaphone, PodcastChoices, Omny Studio, ART19).
  /^Hosted (?:on|by) [A-Za-z0-9 .,'’-]{2,60}\.\s+See [^\s]{3,100} for (?:more )?information\b[^\n]{0,140}\.?$/i,
  /^Learn more about your ad choices\.?\s*Visit [^\s]{3,100}(?:adchoices|privacy)[^\s]{0,40}\.?$/i,
  /^See (?:Privacy Policy at )?[^\s]{3,120}(?:privacy|\/listener)[^\s]{0,60}(?: for privacy information| and California Privacy Notice at [^\s]{3,140})?\.?$/i,
  /^Hébergé par [A-Za-z0-9 .-]{2,40}\.\s+Visitez [^\s]{3,100}privacy[^\s]{0,40} pour plus d['’]informations\.?$/i,
  // Medium cross-post footer.
  /^.{3,200} was originally published in .{2,80} on Medium(?:, where people are continuing the conversation.*)?\.?$/i,
  // Trailing copyright notice line (keeps adjacent editorial notices intact when separated by <br>).
  /^(?:Copyright\s*)?©\s*[^\n]{2,120}All Rights Reserved\.?$/i,
  // Trailing multi-word teaser link blocks (never bare "More").
  /^(?:Read more|Continue reading|Read (?:the )?full (?:story|article))(?:\s*(?:…|\.\.\.|»|>|→))?$/i,
  /^Our best editor-vetted [^.!?]{2,50} deals right now\.?$/i,
  /^Deals are selected by our commerce team\.?$/i,
  /^Report (?:a )?(?:typo|error|mistake)\.?$/i,
  /^Thanks for reading [^.!?]{1,80}!\s*This post is public so feel free to share it\.?$/i,
  /^(?:[^.!?\n]{0,180}\b(?:quality|independent|trusted)\s+journalism\b[^.!?\n]{0,120}[.!]\s*)?By subscribing,\s+you can help us\b[^.!?\n]{0,120}[.!]?$/i,
  /^Support\s+(?:our\s+)?(?:independent|quality)\s+journalism\b[^.!?\n]{0,160}(?:subscrib|member|donat)[^.!?\n]{0,120}[.!]?$/i,
];

/** Copy of a newsletter signup box (container with a form before Readability, or orphaned box afterwards). */
export const NEWSLETTER_BOX: readonly RegExp[] = [
  /(?:\b(?:daily|weekly|monthly|free)\b.{0,30}newsletter|\bnewsletter.{0,220}(?:inbox|e-?mail|subscribe|subscription|sign[- ]?up|free)|\bfree\s+(?:daily|weekly|monthly)\s+newsletter\b[\s\S]{0,160}\b(?:sign up|subscribe)\b)/i,
];
