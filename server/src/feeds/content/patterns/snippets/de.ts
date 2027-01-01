/** Snippet/lead line and inline cleanup patterns, in German. */
export default {
  lines: [
    /^(Der|Die|Das) Beitrag .+ (erschien|wurde) zuerst\b.*$/i,
    /^Zum Beitrag:.*$/i,
    /^(?:Mehr|Weiterlesen)$/i,
    /^Wo du uns folgen kannst:.*$/i,
    /^Auf dem Laufenden bleiben\?$/i,
    /^Fügt uns doch bei Google.*$/i,
  ],
  inline: [
    /\s*(Der|Die|Das) Beitrag [^\n]+? (erschien|wurde) zuerst (auf|bei|beim) [^\n]*?\.(?=\s|$)(\s*(Folge uns auch auf|Über unseren Newsletter)[^\n]*?\.(?=\s|$))*/gi,
    /\s*Über unseren Newsletter [^\n]*?\.(?=\s|$)/gi,
    /^(?:Guten\s+(?:Morgen|Tag|Abend)\.\s+)?(?:Du\s+liest|Sie\s+lesen)\s+(?:gerade\s+)?(?:den|unseren)\s+[^.!?\n]{2,60}[- ]?Newsletter\.\s*/i,
    /^Bleib(?:e|en\s+Sie)?\s+mit\s+unserem\s+[^.!?\n]{2,60}[- ]?Newsletter\s+auf\s+dem\s+Laufenden\.\s*/i,
    /\s*Melde\s+dich\s+in\s+deinem\s+[\w.-]+[- ]?Konto\s+an\.?(?=\s|$)/gi,
    /^(?:Hintergrund|Marktbericht|Analyse|Kommentar|Interview|Gastbeitrag|Einordnung|Faktencheck|Presseschau)\s+(?=\p{Lu}[\p{L}]+(?:\s+\p{Ll}|\s+\p{Lu}))/u,
    /^(?:Video|Audio|Liveticker)\s+(?=\p{Lu}[\p{L}]+(?:\s+[\p{L}\p{N}]))/u,
    /^(?:Symbolbild|Archivbild)(?:\s*[-–—:]\s*(?:KI-generiert|AI-generated|dpa|imago|Getty))?\s+(?=\S)/i,
    /\s*weiterlesen\s+auf\s+[\w.-]+\s*$/i,
    /^[\p{Lu}][\p{L}'’.-]+\s+[\p{Lu}][\p{L}'’.-]+\s+(?:schreibt\s+über\s+|berichtet\s+über\s+|ist\s+Redakteur(?:in)?\s+)[^.!?\n]{10,160}\.\s+(?=\S)/u,
    /^[^\n]{0,160}\b(?:Bildquelle|Bildnachweis|Fotoquelle)\s*:\s*[\p{L}\p{N}.'’/&-]+(?:\s+(?!(?:Seit|Der|Die|Das|Ein|Eine|Im|In|Nach|Bei|Vor|Am|Mit|Auf|Für|Über|Von|Auch|The|A|An)\s+\p{Ll})[\p{Lu}\p{N}][\p{L}\p{N}.'’/&-]*){0,3}\s+(?=\S)/u,
  ],
};
