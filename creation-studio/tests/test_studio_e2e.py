import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from config import StudioConfig
from core.database import connect_db
from core.hardware_detector import detect_hardware
from core.logger import MediaValidationError, PathTraversalError
from core.security import resolve_safe_path, sanitize_filename, validate_media_extension
from modules.models_automation import discover_local_models, run_automation_steps
from modules.project_media import ProjectManager, register_media_file
from modules.render_engine import generate_synthetic_mp4, render_vertical_short, render_with_subtitles
from modules.subtitle_engine import (
    SubtitleCue,
    format_bidi_rtl,
    serialize_ass,
    serialize_srt,
    translate_en_to_he_offline,
)
from modules.video_intelligence import analyze_video_file, build_remake_plan


class CreationStudioIntegrationTests(unittest.TestCase):
    def test_security_path_confinement_and_extensions(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            safe = resolve_safe_path(base, "clip.mp4")
            self.assertTrue(str(safe).startswith(str(base.resolve())))
            with self.assertRaises(PathTraversalError):
                resolve_safe_path(base, "../../etc/passwd")
            self.assertEqual(sanitize_filename("../my clip?.mp4"), "my_clip_.mp4")
            self.assertEqual(validate_media_extension("demo.MP4"), ".mp4")
            with self.assertRaises(MediaValidationError):
                validate_media_extension("payload.exe")

    def test_hebrew_rtl_bidi_and_subtitles(self) -> None:
        mixed = "שלום Creation Studio 1080p"
        formatted = format_bidi_rtl(mixed)
        # Verify string is never naively reversed and contains RLI + LRI isolates
        self.assertIn("שלום", formatted)
        self.assertIn("Creation", formatted)
        self.assertTrue(formatted.startswith("\u2067"))
        self.assertTrue(formatted.endswith("\u2069"))

        cues = [
            SubtitleCue(idx=1, start_ms=200, end_ms=1800, text="Welcome to Creation Studio", translated_text=mixed),
        ]
        srt = serialize_srt(cues)
        self.assertIn("00:00:00,200 --> 00:00:01,800", srt)
        ass = serialize_ass(cues, use_translated=True)
        self.assertIn("Dialogue: 0,0:00:00.20,0:00:01.80", ass)
        translated, warnings = translate_en_to_he_offline("Welcome to Creation Studio")
        self.assertIn("קריאיישן סטודיו", translated)
        self.assertGreater(len(warnings), 0)

    def test_end_to_end_video_pipeline_with_ffmpeg(self) -> None:
        hw = detect_hardware()
        self.assertIn(hw.profile, {"low-resource", "standard", "high-performance"})
        self.assertTrue(hw.ffmpeg_available, "FFmpeg is required for E2E video pipeline test")
        self.assertTrue(hw.ffprobe_available, "FFprobe is required for E2E video pipeline test")

        with tempfile.TemporaryDirectory() as tmp:
            cfg = StudioConfig.from_env(Path(tmp))
            conn = connect_db(cfg.db_path)
            try:
                pm = ProjectManager(conn)
                proj = pm.create("E2E Integration Project", "Automated verification")
                self.assertEqual(proj["name"], "E2E Integration Project")

                # 1. Generate synthetic MP4 source
                src_mp4 = cfg.workspace_dir / "media" / "synthetic_source.mp4"
                generate_synthetic_mp4(src_mp4, duration_sec=2.5, width=640, height=360)
                self.assertTrue(src_mp4.exists())

                # 2. Register & probe via FFprobe
                asset = register_media_file(conn, proj["id"], src_mp4)
                self.assertEqual(asset["media_type"], "video")
                self.assertEqual(asset["width"], 640)
                self.assertGreater(asset["duration"], 2.0)

                # 3. Analyze scenes & extract frames
                report = analyze_video_file(conn, proj["id"], asset["id"], src_mp4, cfg.workspace_dir / "analysis")
                self.assertGreaterEqual(report["scene_count"], 1)

                # 4. Build Remake Plan
                plan = build_remake_plan(report, "E2E Remake Plan")
                self.assertGreater(len(plan["storyboard"]), 0)

                # 5. Render master with burned-in Hebrew/English ASS subtitles
                ass_file = cfg.workspace_dir / "subtitles" / "e2e.ass"
                cues = [SubtitleCue(idx=1, start_ms=100, end_ms=2000, text="Creation Studio Test", translated_text="קריאיישן סטודיו 1080p")]
                ass_file.write_text(serialize_ass(cues, use_translated=True, width=640, height=360), encoding="utf-8")
                master_out = cfg.exports_dir / "video" / "e2e_master.mp4"
                render_with_subtitles(src_mp4, ass_file, master_out, width=640, height=360)
                self.assertTrue(master_out.exists())
                self.assertGreater(master_out.stat().st_size, 1000)

                # 6. Render 9:16 Vertical Short
                short_out = cfg.exports_dir / "shorts" / "e2e_short.mp4"
                render_vertical_short(src_mp4, short_out, start_sec=0.0, duration_sec=1.5)
                self.assertTrue(short_out.exists())

                # 7. Discovery & Automation
                models = discover_local_models(cfg.workspace_dir / "models", offline_mode=True)
                self.assertTrue(models["offline_mode"])
                wf_res = run_automation_steps([{"type": "analyze_video"}, {"type": "render_short"}], {"project_id": proj["id"]})
                self.assertEqual(len(wf_res), 2)
            finally:
                conn.close()


if __name__ == "__main__":
    unittest.main()
