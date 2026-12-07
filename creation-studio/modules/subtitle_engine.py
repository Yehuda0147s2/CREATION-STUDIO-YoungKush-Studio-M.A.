import re
from dataclasses import dataclass

HEBREW_RE = re.compile(r"[\u0590-\u05FF]")
LTR_TOKEN_RE = re.compile(r"([A-Za-z0-9][A-Za-z0-9._:/-]*)")


@dataclass
class SubtitleCue:
    idx: int
    start_ms: int
    end_ms: int
    text: str
    translated_text: str = ""


def format_bidi_rtl(text: str) -> str:
    """Wrap RTL Hebrew text in Unicode RLI/PDI and isolate embedded LTR tokens without reversing characters."""
    cleaned = text.strip()
    if not cleaned or not HEBREW_RE.search(cleaned):
        return cleaned
    isolated = LTR_TOKEN_RE.sub(lambda m: f"\u2066{m.group(1)}\u2069", cleaned)
    return f"\u2067{isolated}\u2069"


def format_srt_ms(ms: int) -> str:
    safe = max(0, int(ms))
    h = safe // 3_600_000
    m = (safe % 3_600_000) // 60_000
    s = (safe % 60_000) // 1000
    rem = safe % 1000
    return f"{h:02d}:{m:02d}:{s:02d},{rem:03d}"


def format_ass_ms(ms: int) -> str:
    safe = max(0, int(ms))
    h = safe // 3_600_000
    m = (safe % 3_600_000) // 60_000
    s = (safe % 60_000) // 1000
    cs = (safe % 1000) // 10
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def serialize_srt(cues: list[SubtitleCue], use_translated: bool = False) -> str:
    blocks = []
    for i, c in enumerate(cues, start=1):
        txt = (c.translated_text if use_translated and c.translated_text else c.text).strip()
        blocks.append(f"{i}\n{format_srt_ms(c.start_ms)} --> {format_srt_ms(c.end_ms)}\n{txt}")
    return "\n\n".join(blocks) + "\n"


def serialize_ass(cues: list[SubtitleCue], use_translated: bool = False, width: int = 1280, height: int = 720) -> str:
    lines = [
        "[Script Info]",
        "ScriptType: v4.00+",
        f"PlayResX: {width}",
        f"PlayResY: {height}",
        "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        "Style: Default,DejaVu Sans,36,&H00FFFFFF,&H00FFFFFF,&H000B0D10,&H6E000000,0,0,0,0,100,100,0,0,3,2,1,2,36,36,36,1",
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    for c in cues:
        raw = (c.translated_text if use_translated and c.translated_text else c.text).strip()
        bidi = format_bidi_rtl(raw).replace("\n", "\\N")
        lines.append(f"Dialogue: 0,{format_ass_ms(c.start_ms)},{format_ass_ms(c.end_ms)},Default,,0,0,0,,{bidi}")
    return "\n".join(lines) + "\n"


def translate_en_to_he_offline(text: str) -> tuple[str, list[str]]:
    glossary = {
        "creation studio": "קריאיישן סטודיו",
        "welcome": "ברוכים הבאים",
        "scene": "סצנה",
        "subtitles": "כתוביות",
        "timeline": "ציר זמן",
    }
    out = text
    for k, v in glossary.items():
        out = re.sub(rf"\b{re.escape(k)}\b", v, out, flags=re.IGNORECASE)
    return format_bidi_rtl(out), [
        "Offline glossary adapter used; install Argos Translate en->he weights for neural translation."
    ]
