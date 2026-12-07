import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from config import StudioConfig
from core.database import connect_db
from core.hardware_detector import detect_hardware
from modules.models_automation import discover_local_models
from modules.project_media import ProjectManager


def build_handler(cfg: StudioConfig):
    class StudioHandler(BaseHTTPRequestHandler):
        def _send_json(self, code: int, payload: object) -> None:
            body = json.dumps(payload).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:
            if self.path == "/api/health":
                self._send_json(200, {"ok": True, "service": "creation-studio-python"})
            elif self.path == "/api/system/diagnostics":
                self._send_json(200, detect_hardware().to_dict())
            elif self.path == "/api/models/discover":
                self._send_json(200, discover_local_models(cfg.workspace_dir / "models", cfg.offline_mode))
            elif self.path == "/api/projects":
                conn = connect_db(cfg.db_path)
                try:
                    self._send_json(200, ProjectManager(conn).list_all())
                finally:
                    conn.close()
            else:
                self._send_json(404, {"error": "Not found"})

    return StudioHandler


def main() -> None:
    cfg = StudioConfig.from_env()
    connect_db(cfg.db_path).close()
    server = ThreadingHTTPServer((cfg.host, cfg.port), build_handler(cfg))
    print(f"CREATION STUDIO Python backend listening on http://{cfg.host}:{cfg.port}")
    server.serve_forever()


if __name__ == "__main__":
    main()
