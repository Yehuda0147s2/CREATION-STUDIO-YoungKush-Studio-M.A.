import logging
from pathlib import Path


def get_studio_logger(name: str = "creation_studio", log_file: Path | None = None) -> logging.Logger:
    logger = logging.getLogger(name)
    if logger.handlers:
        return logger
    logger.setLevel(logging.INFO)
    fmt = logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s")
    stream_handler = logging.StreamHandler()
    stream_handler.setFormatter(fmt)
    logger.addHandler(stream_handler)
    if log_file is not None:
        log_file.parent.mkdir(parents=True, exist_ok=True)
        fh = logging.FileHandler(str(log_file), encoding="utf-8")
        fh.setFormatter(fmt)
        logger.addHandler(fh)
    return logger


class StudioError(Exception):
    """Base domain error for Creation Studio."""


class PathTraversalError(StudioError):
    """Raised when an untrusted path attempts to escape its confined base directory."""


class MediaValidationError(StudioError):
    """Raised when a file extension or media probe check fails."""
