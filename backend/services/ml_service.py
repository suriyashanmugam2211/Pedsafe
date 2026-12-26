from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Dict, List, Optional

from backend.services.feature_extraction import FEATURE_ORDER

ROOT_DIR = Path(__file__).resolve().parents[2]
DEFAULT_MODEL_PATH = ROOT_DIR / "model" / "PedSafely_Final_Model.pkl"

CLASS_LABELS = {
    0: "Outside safe interval",
    1: "Inside safe interval",
}

MODEL_DISCLAIMER = (
    "Experimental safe-interval classification using dataset-derived traffic features "
    "and provisional labels. It is not a validated collision prediction model and must "
    "never be interpreted as a guarantee that crossing is safe."
)


class PedSafelyMLService:
    def __init__(self, model_path: Optional[Path] = None) -> None:
        env_path = os.getenv("MODEL_PATH")
        self.model_path = Path(env_path) if env_path else (model_path or DEFAULT_MODEL_PATH)
        if not self.model_path.is_absolute():
            self.model_path = (ROOT_DIR / self.model_path).resolve()
        self.model: Any = None
        self.loaded: bool = False
        self.error: Optional[str] = None
        self.model_version: Optional[str] = None
        self.load()

    def load(self) -> None:
        self.model = None
        self.loaded = False
        self.error = None

        if not self.model_path.exists():
            self.error = (
                f"Model file not found at {self.model_path}. "
                "Place PedSafely_Final_Model.pkl in the model/ directory."
            )
            return

        try:
            import joblib  # type: ignore

            self.model = joblib.load(self.model_path)
            self.loaded = True
            self.model_version = f"{type(self.model).__name__} (sklearn)"
        except Exception as exc:
            self.error = f"Failed to load model via joblib: {exc}"

    def status(self) -> Dict[str, Any]:
        return {
            "available": self.loaded,
            "loaded": self.loaded,
            "status": "loaded" if self.loaded else ("load_error" if self.model_path.exists() else "missing_model"),
            "model_file": str(self.model_path.relative_to(ROOT_DIR)) if self.model_path.is_relative_to(ROOT_DIR) else str(self.model_path),
            "model_file_present": self.model_path.exists(),
            "model_version": self.model_version,
            "expected_features": list(FEATURE_ORDER),
            "classes": {str(k): v for k, v in CLASS_LABELS.items()},
            "error": self.error,
            "disclaimer": MODEL_DISCLAIMER,
        }

    def predict(self, feature_map: Dict[str, Optional[float]]) -> Dict[str, Any]:
        if not self.loaded or self.model is None:
            return {
                "available": False,
                "status": "unavailable",
                "error": self.error or "Model is not loaded.",
                "disclaimer": MODEL_DISCLAIMER,
            }

        missing = [name for name in FEATURE_ORDER if feature_map.get(name) is None]
        if missing:
            return {
                "available": False,
                "status": "missing_features",
                "error": (
                    f"Cannot run prediction because required features are missing: {', '.join(missing)}. "
                    "No speed or direction values were fabricated."
                ),
                "missing_features": missing,
                "disclaimer": MODEL_DISCLAIMER,
            }

        vector: List[float] = [float(feature_map[name]) for name in FEATURE_ORDER]  # type: ignore[arg-type]
        try:
            pred_raw = self.model.predict([vector])[0]
            class_id = int(pred_raw)
            probability: Optional[float] = None
            probabilities: Dict[str, float] = {}

            if hasattr(self.model, "predict_proba"):
                probs = self.model.predict_proba([vector])[0]
                probability = round(float(probs[class_id]), 4)
                for idx, val in enumerate(probs):
                    probabilities[CLASS_LABELS.get(idx, str(idx))] = round(float(val), 4)

            return {
                "available": True,
                "status": "predicted",
                "class_id": class_id,
                "label": CLASS_LABELS.get(class_id, f"Class {class_id}"),
                "probability": probability,
                "probabilities": probabilities,
                "features_used": {name: float(feature_map[name]) for name in FEATURE_ORDER},  # type: ignore[arg-type]
                "model_version": self.model_version,
                "disclaimer": MODEL_DISCLAIMER,
            }
        except Exception as exc:
            return {
                "available": False,
                "status": "prediction_error",
                "error": f"Model inference failed: {exc}",
                "disclaimer": MODEL_DISCLAIMER,
            }
