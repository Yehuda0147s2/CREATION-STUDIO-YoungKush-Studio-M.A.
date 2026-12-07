export interface SubtitleSegmentInput {
  id?: string;
  idx: number;
  startMs: number;
  endMs: number;
  text: string;
  translatedText?: string;
  confidence?: number;
  warnings?: string[];
}

export interface SubtitleStyle {
  fontFamily: string;
  fontSize: number;
  primaryColor: string;
  outlineColor: string;
  outlineWidth: number;
  shadowDepth: number;
  backColor: string;
  bgEnabled: boolean;
  alignment: number; // ASS numpad alignment 1..9 (2=bottom-center, 8=top-center, 5=center)
  marginV: number;
  lineSpacing: number;
}

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  fontFamily: 'DejaVu Sans',
  fontSize: 44,
  primaryColor: '#FFFFFF',
  outlineColor: '#0B0D10',
  outlineWidth: 2.5,
  shadowDepth: 1.5,
  backColor: '#000000',
  bgEnabled: true,
  alignment: 2,
  marginV: 48,
  lineSpacing: 4,
};

const HEBREW_CHAR_RE = /[\u0590-\u05FF]/;
const ARABIC_CHAR_RE = /[\u0600-\u06FF]/;
const LTR_CHAR_RE = /[A-Za-z]/;

export function detectTextDirection(text: string): 'rtl' | 'ltr' {
  if (HEBREW_CHAR_RE.test(text) || ARABIC_CHAR_RE.test(text)) {
    return 'rtl';
  }
  return 'ltr';
}

/**
 * Formats bidirectional text cleanly with Unicode Bidirectional Isolates (RLI/LRI/PDI)
 * and Right-To-Left Marks so mixed Hebrew/English/numbers render accurately without
 * manually reversing strings.
 */
export function formatBidiText(text: string, direction: 'rtl' | 'ltr' | 'auto' = 'auto'): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  const dir = direction === 'auto' ? detectTextDirection(trimmed) : direction;
  if (dir === 'ltr') {
    return trimmed;
  }
  // Wrap embedded LTR runs (e.g. "4K", "H.264", "YoungKush") in LRI (\u2066) ... PDI (\u2069)
  // while wrapping the full RTL line in RLI (\u2067) ... PDI (\u2069).
  const hasLtr = LTR_CHAR_RE.test(trimmed);
  if (!hasLtr) {
    return `\u2067${trimmed}\u2069`;
  }
  const isolated = trimmed.replace(/([A-Za-z0-9][A-Za-z0-9._:/-]*)/g, '\u2066$1\u2069');
  return `\u2067${isolated}\u2069`;
}

export function formatSrtTimestamp(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3600000);
  const mins = Math.floor((safe % 3600000) / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const millis = safe % 1000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

export function formatVttTimestamp(ms: number): string {
  return formatSrtTimestamp(ms).replace(',', '.');
}

export function formatAssTimestamp(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3600000);
  const mins = Math.floor((safe % 3600000) / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const centis = Math.floor((safe % 1000) / 10);
  return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export function parseTimestampToMs(raw: string): number {
  const clean = raw.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length === 3) {
    const h = Number.parseInt(parts[0], 10) || 0;
    const m = Number.parseInt(parts[1], 10) || 0;
    const s = Number.parseFloat(parts[2]) || 0;
    return Math.round((h * 3600 + m * 60 + s) * 1000);
  }
  if (parts.length === 2) {
    const m = Number.parseInt(parts[0], 10) || 0;
    const s = Number.parseFloat(parts[1]) || 0;
    return Math.round((m * 60 + s) * 1000);
  }
  return 0;
}

export function parseSrtOrVtt(content: string): SubtitleSegmentInput[] {
  const normalized = content
    .replace(/^\uFEFF/, '')
    .replace(/^WEBVTT[^\n]*\n+/i, '')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!normalized) return [];

  const blocks = normalized.split(/\n{2,}/);
  const result: SubtitleSegmentInput[] = [];
  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;
    const timeLineIndex = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIndex === -1) continue;
    const [rawStart, rawEnd] = lines[timeLineIndex].split('-->').map((s) => s.trim().split(' ')[0]);
    const startMs = parseTimestampToMs(rawStart);
    const endMs = Math.max(startMs + 200, parseTimestampToMs(rawEnd));
    const text = lines.slice(timeLineIndex + 1).join('\n').trim();
    if (!text) continue;
    result.push({
      idx: result.length + 1,
      startMs,
      endMs,
      text,
    });
  }
  return result;
}

export function serializeToSrt(segments: SubtitleSegmentInput[], useTranslated = false): string {
  return segments
    .map((seg, i) => {
      const content = (useTranslated && seg.translatedText ? seg.translatedText : seg.text).trim();
      return `${i + 1}\n${formatSrtTimestamp(seg.startMs)} --> ${formatSrtTimestamp(seg.endMs)}\n${content}`;
    })
    .join('\n\n')
    .concat('\n');
}

export function serializeToVtt(segments: SubtitleSegmentInput[], useTranslated = false): string {
  const body = segments
    .map((seg, i) => {
      const content = (useTranslated && seg.translatedText ? seg.translatedText : seg.text).trim();
      return `${i + 1}\n${formatVttTimestamp(seg.startMs)} --> ${formatVttTimestamp(seg.endMs)}\n${content}`;
    })
    .join('\n\n');
  return `WEBVTT\n\n${body}\n`;
}

export function hexToAssColor(hex: string, alpha = 0): string {
  const clean = hex.replace('#', '').padEnd(6, '0').slice(0, 6);
  const r = clean.slice(0, 2).toUpperCase();
  const g = clean.slice(2, 4).toUpperCase();
  const b = clean.slice(4, 6).toUpperCase();
  const a = Math.max(0, Math.min(255, alpha)).toString(16).padStart(2, '0').toUpperCase();
  return `&H${a}${b}${g}${r}`;
}

export function serializeToAss(
  segments: SubtitleSegmentInput[],
  style: Partial<SubtitleStyle> = {},
  options: { width?: number; height?: number; useTranslated?: boolean; title?: string } = {}
): string {
  const s: SubtitleStyle = { ...DEFAULT_SUBTITLE_STYLE, ...style };
  const width = options.width ?? 1920;
  const height = options.height ?? 1080;
  const primary = hexToAssColor(s.primaryColor, 0);
  const outline = hexToAssColor(s.outlineColor, 0);
  const back = hexToAssColor(s.backColor, s.bgEnabled ? 110 : 255);
  const borderStyle = s.bgEnabled ? 3 : 1;

  const header = [
    '[Script Info]',
    `Title: ${options.title || 'CREATION STUDIO Subtitles'}`,
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${s.fontFamily},${s.fontSize},${primary},${primary},${outline},${back},0,0,0,0,100,100,0,0,${borderStyle},${s.outlineWidth},${s.shadowDepth},${s.alignment},48,48,${s.marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const events = segments.map((seg) => {
    const raw = (options.useTranslated && seg.translatedText ? seg.translatedText : seg.text).trim();
    const formatted = formatBidiText(raw, 'auto').replace(/\n/g, '\\N');
    return `Dialogue: 0,${formatAssTimestamp(seg.startMs)},${formatAssTimestamp(seg.endMs)},Default,,0,0,0,,${formatted}`;
  });

  return [...header, ...events, ''].join('\n');
}

const EN_TO_HE_PHRASES: Array<[RegExp, string]> = [
  [/\bwelcome to creation studio\b/gi, 'ברוכים הבאים אל קריאיישן סטודיו'],
  [/\bcreation studio\b/gi, 'קריאיישן סטודיו'],
  [/\byoungkush studio\b/gi, 'יאנגקוש סטודיו'],
  [/\bscene breakdown\b/gi, 'פירוק סצנות'],
  [/\bbehind the scenes\b/gi, 'מאחורי הקלעים'],
  [/\bcamera movement\b/gi, 'תנועת מצלמה'],
  [/\baudio levels\b/gi, 'רמות שמע'],
  [/\bready to render\b/gi, 'מוכן לרינדור'],
  [/\blocal production\b/gi, 'הפקה מקומית'],
  [/\bopen source\b/gi, 'קוד פתוח'],
  [/\bsubtitles\b/gi, 'כתוביות'],
  [/\bvoiceover\b/gi, 'קריינות'],
  [/\btimeline\b/gi, 'ציר זמן'],
  [/\brender\b/gi, 'רינדור'],
  [/\bstudio\b/gi, 'סטודיו'],
  [/\bvideo\b/gi, 'וידאו'],
  [/\bscene\b/gi, 'סצנה'],
  [/\bcamera\b/gi, 'מצלמה'],
  [/\blight\b/gi, 'תאורה'],
  [/\bsound\b/gi, 'סאונד'],
  [/\bexport\b/gi, 'ייצוא'],
  [/\bproject\b/gi, 'פרויקט'],
];

const HE_TO_EN_PHRASES: Array<[RegExp, string]> = [
  [/ברוכים הבאים אל קריאיישן סטודיו/g, 'Welcome to Creation Studio'],
  [/קריאיישן סטודיו/g, 'Creation Studio'],
  [/פירוק סצנות/g, 'scene breakdown'],
  [/מאחורי הקלעים/g, 'behind the scenes'],
  [/כתוביות/g, 'subtitles'],
  [/ציר זמן/g, 'timeline'],
  [/קריינות/g, 'voiceover'],
  [/סטודיו/g, 'studio'],
  [/וידאו/g, 'video'],
  [/סצנה/g, 'scene'],
  [/מצלמה/g, 'camera'],
];

export interface LocalTranslationResult {
  translatedText: string;
  engine: string;
  warnings: string[];
}

export function translateSegmentLocal(
  text: string,
  sourceLang: string,
  targetLang: string
): LocalTranslationResult {
  const src = sourceLang.toLowerCase();
  const dst = targetLang.toLowerCase();
  if (src === dst) {
    return { translatedText: text, engine: 'passthrough', warnings: [] };
  }

  let output = text;
  let replacements = 0;
  if (src.startsWith('en') && dst.startsWith('he')) {
    for (const [pattern, target] of EN_TO_HE_PHRASES) {
      if (pattern.test(output)) {
        output = output.replace(pattern, target);
        replacements += 1;
      }
    }
    return {
      translatedText: formatBidiText(output, 'rtl'),
      engine: 'local-glossary-adapter',
      warnings: [
        'Offline phrase-glossary translation used because Argos Translate / local NMT weights are not installed. Review Hebrew phrasing before final render.',
        ...(replacements === 0 ? ['No matching phrase found in built-in glossary; original terms retained with RTL isolation.'] : []),
      ],
    };
  }

  if (src.startsWith('he') && dst.startsWith('en')) {
    for (const [pattern, target] of HE_TO_EN_PHRASES) {
      if (pattern.test(output)) {
        output = output.replace(pattern, target);
        replacements += 1;
      }
    }
    return {
      translatedText: output,
      engine: 'local-glossary-adapter',
      warnings: [
        'Offline phrase-glossary translation used because Argos Translate / local NMT weights are not installed. Review English phrasing before final render.',
      ],
    };
  }

  return {
    translatedText: text,
    engine: 'untranslated-fallback',
    warnings: [`No local translation model installed for ${sourceLang} -> ${targetLang}. Install Argos Translate language pack for full neural translation.`],
  };
}
