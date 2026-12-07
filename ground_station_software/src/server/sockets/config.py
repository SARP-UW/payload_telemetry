"""
Load user configs and build the mapping from peripheral_id to display slot.
"""

import json
import logging
from pathlib import Path

logger = logging.getLogger("uvicorn.error")

CONFIG_DIR = Path(__file__).resolve().parent.parent / "userconfigs"

SLOT_FILES = {"reserved": "reserve.json", "user1": "user1.json", "user2": "user2.json"}

# Peripheral header indices from the firmware "Add Headers and Footers" slide.
DEFAULT_SLOT_BY_PERIPHERAL = {0: "reserved", 1: "user1", 2: "user2"}  


def load_slot_configs(config_dir: Path = CONFIG_DIR) -> dict[str, dict]:
    """
    Read the three config files (reserve, user1, user2 . json) 

    returns the first "configurations" entry from each file
    e.g. {"reserved": {...}, "user1": {...}, "user2": {...}}
    """
    configs: dict[str, dict] = {}
    for slot, name in SLOT_FILES.items():
        path = Path(config_dir) / name
        try:
            doc = json.loads(path.read_text(encoding="utf-8"))
            entry = doc["configurations"][0]
            configs[slot] = dict(entry) if isinstance(entry, dict) else {}
        except (OSError, ValueError, KeyError, IndexError, TypeError) as e:
            logger.warning("config: could not load %s (%s); slot %r has no config", name, e, slot)
            configs[slot] = {}
    return configs


def _as_peripheral_id(value: object) -> int | None:
    """ 
    validate that a value is a valid peripheral ID (non negative int)
    returns the int if valid, else None
    """
    try:
        pid = int(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    return pid if pid >= 0 else None


def resolve_slot_map(configs: dict[str, dict]) -> dict[int, str]:
    """
    Builds mapping from firmware peripheral_id to display slot (reserved, user1, user2) based on user configs.
    returns a dict {peripheral_id: slot} for each peripheral_id that is valid and not in conflict with another slot.
    """
    candidate = {slot: pid for pid, slot in DEFAULT_SLOT_BY_PERIPHERAL.items()}
    for slot, cfg in configs.items():
        pid = _as_peripheral_id(cfg.get("peripheral_id"))
        if slot in candidate and pid is not None:
            candidate[slot] = pid

    by_pid: dict[int, list[str]] = {}
    for slot, pid in candidate.items():
        by_pid.setdefault(pid, []).append(slot)
    conflicts = {pid: slots for pid, slots in by_pid.items() if len(slots) > 1}

    if conflicts:
        detail = ", ".join(f"peripheral {pid} claimed by {'/'.join(s)}" for pid, s in conflicts.items())
        logger.warning("config: conflicting peripheral_id in user configs (%s); using firmware defaults", detail)
        return dict(DEFAULT_SLOT_BY_PERIPHERAL)

    return {pid: slot for slot, pid in candidate.items()}
