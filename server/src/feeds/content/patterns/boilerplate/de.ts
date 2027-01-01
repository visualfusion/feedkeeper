/**
 * Blocks, in German, that publishers put into their text without being part of the story. A block counts only when its whole text is one
 * of these lines (see `noise/boilerplate.ts`), so a sentence of the story that contains the words stays.
 */
export const ANYWHERE: readonly RegExp[] = [
  // Aufrufe, der Seite bei Google oder in anderen Diensten zu folgen.
  /^(?:Uns|Folge uns|Folgen Sie uns|[^.!?]{2,40}) (?:auf|bei) Google(?: News| Discover)? folgen$/i,
  /^(?:Wähle|Wählen Sie|Füge|Fügen Sie) [^.!?]{2,50} (?:als |bei Google als )?(?:bevorzugte|bevorzugten|bevorzugter)\b[^.!?]{0,80}\.?$/i,
  // „Als bevorzugte Quelle bei Google hinzufügen“, ohne den Namen der Seite.
  /^Als bevorzugte[nr]? (?:Google-)?Quelle (?:bei Google )?(?:hinzufügen|auswählen|wählen|festlegen|aktivieren|hinterlegen)\.?$/i,
  /^(?:Noch mehr [^.!?]{2,50} bei Google finden\?\s*)?(?:Jetzt\s+)?[^.!?]{1,50} als bevorzugte[nr]? (?:Google-)?Quelle (?:aktivieren|hinterlegen|festlegen|einstellen|hinzufügen|auswählen|wählen)\.?$/i,
  // „Füge X bei Google hinzu:“ / „X bei Google hinzufügen:“
  /^(?:Füge|Fügen Sie) [^.!?]{1,40} (?:bei|zu) Google hinzu:?$/i,
  /^[^.!?]{1,40} bei Google hinzufügen:?$/i,
  // „★ ifun.de bei Google bevorzugen ★“ und ähnliche Bitten, die Seite als bevorzugte Quelle zu wählen.
  /^★?\s*[^★!?]{2,40} bei Google bevorzugen\s*★?$/i,
  /^So verpassen Sie unsere Updates bei Google nicht mehr\b[\s\S]{0,300}$/i,
  /^(?:Klicken Sie auf den Link|Setzen Sie im Google-Men[üu]e? das H[äa]kchen)[\s\S]{0,240}Google[\s\S]{0,120}$/i,
  // Texte von Download-Schaltflächen, deren Grafik nicht mehr da ist.
  /^(?:Laden im (?:App|Mac App|Google Play) Store|Im (?:App|Mac App) Store laden|Jetzt bei Google Play|Bei Google Play herunterladen|Laden bei Google Play|[^.!?]{2,40} für (?:Android|iOS|iPhone|iPad) bei Google Play)$/i,
  // Der Dateiname eines Bildes, den ein Link oder eine Beschriftung als Text zeigt.
  /^[\w\-. ]{3,120}\.(?:jpe?g|png|webp|gif|avif)$/i,
  /^(?:Freunde einladen|Diesen Beitrag teilen|Kommentar hinterlassen)\.?$/i,
];

/** Verwaiste Empfehlungs-/Rubrik-Überschriften ohne nachfolgende Liste. */
export const ORPHAN_HEADINGS: readonly RegExp[] = [
  /^(?:Topaktuell|Mehr zum Thema|Weitere (?:Artikel|Meldungen|Beiträge(?: zum Thema)?)|Ähnliche Artikel|Verwandte Artikel|Passend zum Artikel|Empfehlungen der Redaktion|Auch interessant|Meistgelesen(?:e Artikel)?|Beliebte Artikel|Top-Kommentare|Bereit für mehr\?|(?:Diesen )?(?:Artikel|Beitrag) teilen\s*:?|Newsletter\s*[:：]?)$/i,
];

/** Fußzeilen am Ende des Textes; sie zählen nur in der zweiten Hälfte. */
export const TRAILING: readonly RegExp[] = [
  /^(?:Der Beitrag|Dieser Beitrag|Der Artikel|Dieser Artikel) .{3,200} (?:erschien|erschien zuerst|erschien erstmals) (?:zuerst )?(?:auf|bei) .{2,100}\.?$/i,
  /^Der Beitrag .{3,200} wurde (?:zuerst|erstmals) (?:auf|bei) .{2,60} veröffentlicht\.?$/i,
  /^Diskutiere (?:diesen|den) (?:Artikel|Beitrag) .{0,40}$/i,
  // Autoren-Follow-Zeilen am Artikelende.
  /^(?:Folge|Folgen Sie)\s+[^.!?]{1,60}:\s*(?:X(?:\s*\/\s*Twitter)?|Twitter|Bluesky|Mastodon|Threads|Instagram|Facebook|YouTube|LinkedIn|TikTok|RSS)\b.{0,120}$/i,
  ...ORPHAN_HEADINGS,
  // Aufrufe am Artikelende, der Seite bei Google News zu folgen oder die App herunterzuladen.
  /^(?:Noch mehr [^.!?]{2,50}\?\s*)?(?:Dann\s+)?(?:folge|folgen Sie)\s+[^.!?]{2,50}\s+(?:bei|auf)\s+Google(?:\s+News|\s+Discover)?(?:\s+oder\s+(?:hol|holen Sie)\s+(?:dir|sich)\s+unsere\s+App)?\.?$/i,
  /^(?:Hat (?:dir|euch|Ihnen) der (?:Beitrag|Artikel) gefallen\?\s*)?(?:Folge|Folgen Sie) uns auf (?:MSN|Google|Facebook|X|Instagram|Bluesky|Mastodon|WhatsApp)\b[^.!?\n]{0,160}(?:bevorzuge|bevorzugen|Google|Neuigkeit|verpasse)[^.!?\n]{0,120}[.!]?$/i,
  // Social-Follow-Aufrufe am Artikelende.
  /^(?:(?:Bilder?|Fotos?)\s+©[^●•\n]{1,60}\s*[●•]\s*)?(?:Du möchtest [^.!?]{0,100}\?\s*|Möchtest du [^.!?]{0,100}\?\s*|Wenn (?:dir|Ihnen|euch) dieser (?:Artikel|Beitrag) gefallen hat,\s*)?(?:Folge|Folgen Sie)\s+uns\s+auf\s+(?:Facebook|Twitter|X|Instagram|Bluesky|Mastodon|Threads|WhatsApp|Google News|LinkedIn|Reddit|YouTube)\b[^.!?\n]{0,160}[.!]?(?:\s*\[\s*(?:Weiterlesen|Mehr)\b[^\]]*\])?$/i,
  // Podcast-Hoster-Datenschutz- und Werbeoptionen-Fußzeilen (z. B. Acast, Megaphone).
  /^(?:Gehostet|Bereitgestellt) (?:auf|von) [A-Za-z0-9 .-]{2,40}\.\s+(?:Weitere Informationen|Infos) zum Datenschutz unter [^\s]{3,100}\.?$/i,
  /^(?:Erfahre|Erfahren Sie) mehr über (?:deine|Ihre) Werbe(?:optionen|einstellungen)\.?\s*(?:Besuche|Besuchen Sie|Unter|Mehr unter)\s+[^\s]{3,100}\.?$/i,
  /^(?:Siehe|Weitere) Datenschutz(?:hinweise|informationen) unter [^\s]{3,120}\.?$/i,
  // Abschließende mehrwortige Teaser-Link-Zeilen (niemals bloßes „Mehr“).
  /^(?:Weiterlesen|Mehr lesen|Zum Artikel|Vollständigen Artikel lesen)(?:\s*(?:…|\.\.\.|»|>|→))?$/i,
  /^(?:Tippfehler|Fehler) melden\.?$/i,
  /^Danke fürs Lesen von [^.!?]{1,80}!\s*Dieser Beitrag ist öffentlich[^.!?\n]{0,60}teilen\.?$/i,
  /^(?:[^.!?\n]{0,180}\b(?:Qualitätsjournalismus|unabhängige[rn]?\s+Journalismus)\b[^.!?\n]{0,120}[.!]\s*)?(?:Mit einem Abo|Indem (?:du|Sie) abonnier(?:st|en))\s+(?:hilfst du|helfen Sie|unterstützt du|unterstützen Sie)\s+uns\b[^.!?\n]{0,120}[.!]?$/i,
  /^(?:Unterstütze|Unterstützen Sie)\s+(?:unseren\s+)?(?:unabhängigen\s+)?(?:Qualitäts)?journalismus\b[^.!?\n]{0,160}(?:Abo|abonnier|Mitglied|spende)[^.!?\n]{0,120}[.!]?$/i,
];

/** Hinweise einer Newsletter-Anmeldebox (Container mit Formular vor Readability oder verwaiste Box danach). */
export const NEWSLETTER_BOX: readonly RegExp[] = [
  /(?:\b(?:täglicher?|wöchentlicher?|monatlicher?|kostenloser?)\b.{0,30}Newsletter|\bNewsletter.{0,240}(?:Postfach|Inbox|E-Mail|anmelden|Anmeldung|abonnieren|kostenlos))/i,
];
