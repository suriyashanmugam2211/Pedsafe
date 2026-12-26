from __future__ import annotations

from typing import Any, Dict, List, Optional, Sequence
import math

FEATURE_ORDER: List[str] = [
    "vehicle_count",
    "avg_speed",
    "max_speed",
    "min_speed",
    "avg_direction",
    "direction_negative",
    "direction_positive",
    "direction_unknown",
]


def extract_traffic_features(
    vehicle_count: Optional[int],
    speeds: Optional[Sequence[float]] = None,
    directions: Optional[Sequence[float]] = None,
) -> Dict[str, Any]:
    """
    Construct the exact 8-feature vector expected by PedSafely_Final_Model.pkl.

    Important integrity rule:
    - Never invent speed values or direction values when unavailable.
    - When required speed or direction data is missing, preserve None values
      and clearly flag the extraction status as incomplete.
    """
    valid_speeds = [float(s) for s in (speeds or []) if s is not None and math.isfinite(float(s))]
    valid_dirs = [float(d) for d in (directions or []) if d is not None and math.isfinite(float(d))]

    dir_negative: Optional[int] = None
    dir_positive: Optional[int] = None
    dir_unknown: Optional[int] = None
    avg_direction: Optional[float] = None

    if valid_dirs:
        dir_negative = sum(1 for d in valid_dirs if d < 0)
        dir_positive = sum(1 for d in valid_dirs if d > 0)
        dir_unknown = sum(1 for d in valid_dirs if d == 0)
        avg_direction = round(sum(valid_dirs) / len(valid_dirs), 4)

    avg_speed = round(sum(valid_speeds) / len(valid_speeds), 4) if valid_speeds else None
    max_speed = round(max(valid_speeds), 4) if valid_speeds else None
    min_speed = round(min(valid_speeds), 4) if valid_speeds else None

    values = {
        "vehicle_count": int(vehicle_count) if vehicle_count is not None else None,
        "avg_speed": avg_speed,
        "max_speed": max_speed,
        "min_speed": min_speed,
        "avg_direction": avg_direction,
        "direction_negative": dir_negative,
        "direction_positive": dir_positive,
        "direction_unknown": dir_unknown,
    }

    missing = [name for name in FEATURE_ORDER if values[name] is None]
    return {
        "features": values,
        "ordered_names": list(FEATURE_ORDER),
        "ordered_vector": [values[name] for name in FEATURE_ORDER],
        "status": "complete" if not missing else "incomplete",
        "missing_features": missing,
        "limitation": (
            None
            if not missing
            else (
                f"Missing features: {', '.join(missing)}. Uncalibrated monocular video "
                "cannot reliably supply physical vehicle speeds or heading angles; "
                "no values were fabricated."
            )
        ),
    }
