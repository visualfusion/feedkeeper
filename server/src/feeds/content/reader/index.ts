import { loadingPlaceholders } from "../noise/loading.js";
import { trackingPixels } from "../noise/pixels.js";
import { emptyContents } from "../noise/emptyContents.js";
import { pageChrome } from "../noise/pageChrome.js";
import { boilerplate } from "../noise/boilerplate.js";
import { sidebars } from "../noise/sidebars.js";
import { permalinkGlyphs } from "../noise/permalinkGlyphs.js";
import { stateHidden } from "../noise/stateHidden.js";
import { teaserLinks } from "../noise/teaserLinks.js";
import { markVideoTeasers } from "../noise/videoTeasers.js";
import type { NoiseStats } from "../shared.js";
import { createReaderContext } from "./context.js";
import { cleanEmptyDetails, cleanEmptyLists, cleanInitialDomHygiene, cleanStructuredData, cleanTrailingDomHygiene } from "./domHygiene.js";
import { cleanBreadcrumbsAndLists, cleanInlineBreadcrumbs, cleanTrailingTaxonomyRows } from "./breadcrumbs.js";
import { cleanAdCustomElements, cleanEmptyAdSlots, cleanProductCards, cleanStandaloneAdLabels } from "./adsAndProducts.js";
import { cleanBylinesAndMetadata, cleanScreenReaderBylineLists } from "./metadata.js";
import { cleanOrphanHeadingsAndComments, cleanSignupBoxes, cleanTailCutsAndLabels } from "./tailSections.js";
import { cleanConsentNotices } from "./consentNotices.js";

export function removeReaderNoise(
  root: DocumentFragment,
  title: string | null | undefined,
  stats: NoiseStats,
  author?: string | null,
  url?: string | null,
): boolean {
  const ctx = createReaderContext(root, title, stats, author, url);

  // Feed-level rules that also apply to extracted or feed HTML.
  if (teaserLinks.apply(root, stats)) ctx.markChanged();
  if (permalinkGlyphs.apply(root, stats)) ctx.markChanged();
  if (loadingPlaceholders.apply(root, stats)) ctx.markChanged();
  if (trackingPixels.apply(root, stats)) ctx.markChanged();
  if (pageChrome.apply(root, stats)) ctx.markChanged();
  if (stateHidden.apply(root, stats)) ctx.markChanged();
  if (emptyContents.apply(root, stats)) ctx.markChanged();
  if (sidebars.apply(root, stats)) { ctx.chars.invalidate(); ctx.markChanged(); }

  cleanInitialDomHygiene(root, ctx);
  cleanBreadcrumbsAndLists(root, ctx);
  cleanScreenReaderBylineLists(root, ctx);
  cleanInlineBreadcrumbs(root, ctx);
  cleanEmptyLists(root, ctx);
  cleanProductCards(root, ctx);
  cleanStructuredData(root, ctx);
  cleanBylinesAndMetadata(root, ctx);
  cleanTailCutsAndLabels(root, ctx);
  cleanEmptyAdSlots(root, ctx);
  cleanSignupBoxes(root, ctx);
  cleanAdCustomElements(root, ctx);
  cleanOrphanHeadingsAndComments(root, ctx);
  cleanEmptyDetails(root, ctx);
  cleanTrailingTaxonomyRows(root, ctx);
  cleanStandaloneAdLabels(root, ctx);
  cleanConsentNotices(root, ctx);

  // Last, so that orphan headings with surrounding <hr> are handled before boilerplate removes bare headings.
  if (boilerplate.apply(root, stats)) { ctx.chars.invalidate(); ctx.markChanged(); }
  cleanTrailingDomHygiene(root, ctx);
  if (markVideoTeasers(root, title, stats)) ctx.markChanged();

  return ctx.changed;
}
