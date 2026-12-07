import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from core.hardware_detector import detect_hardware

if __name__ == "__main__":
    report = detect_hardware()
    print(json.dumps(report.to_dict(), indent=2))
