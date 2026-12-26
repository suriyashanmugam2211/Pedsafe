from __future__ import annotations

import base64
import os
import time
import uuid
from pathlib import Path
from typing import Any, Dict, Optional

import httpx

ROOT_DIR = Path(__file__).resolve().parents[2]
AUDIO_DIR = ROOT_DIR / "processed" / "audio"
AUDIO_DIR.mkdir(parents=True, exist_ok=True)

SARVAM_TTS_ENDPOINT = "https://api.sarvam.ai/text-to-speech"

DEFAULT_SPEAKERS = {
    "ta-IN": "thenmozhi_ta_customer",
    "en-IN": "shubh_enhi_ads",
}

DEFAULT_WARNINGS = {
    "ta-IN": "எச்சரிக்கை! அருகில் வாகனம் வருகிறது. தயவுசெய்து கவனமாக இருங்கள்.",
    "en-IN": "Warning! A vehicle is approaching nearby. Please stay alert.",
}


class SarvamVoiceService:
    """
    Server-side Sarvam AI Bulbul Text-to-Speech integration.
    Reads SARVAM_API_KEY strictly from environment variables and never exposes it.
    """

    def __init__(self) -> None:
        self._last_generated_by_lang: Dict[str, float] = {}

    @property
    def api_key(self) -> Optional[str]:
        val = os.getenv("SARVAM_API_KEY", "").strip()
        return val or None

    def is_configured(self) -> bool:
        return self.api_key is not None

    async def generate_speech(
        self,
        text: Optional[str] = None,
        language: str = "en-IN",
        model: Optional[str] = None,
        speaker: Optional[str] = None,
        cooldown_seconds: int = 8,
        skip_cooldown: bool = False,
    ) -> Dict[str, Any]:
        lang = "ta-IN" if language == "ta-IN" else "en-IN"
        message = (text or DEFAULT_WARNINGS[lang]).strip()[:500]
        selected_model = model or os.getenv("SARVAM_TTS_MODEL", "bulbul:v4-flash")
        selected_speaker = speaker or DEFAULT_SPEAKERS[lang]

        if not skip_cooldown and cooldown_seconds > 0:
            last = self._last_generated_by_lang.get(lang, 0.0)
            remaining = cooldown_seconds - (time.time() - last)
            if remaining > 0:
                return {
                    "ok": False,
                    "status": "cooldown_skipped",
                    "provider": "sarvam_ai",
                    "model": selected_model,
                    "speaker": selected_speaker,
                    "error": f"Cooldown active ({int(remaining) + 1}s remaining).",
                    "fallback_recommended": False,
                }

        key = self.api_key
        if not key:
            return {
                "ok": False,
                "status": "unavailable",
                "provider": "sarvam_ai",
                "model": selected_model,
                "speaker": selected_speaker,
                "error": (
                    "SARVAM_API_KEY is not configured in the backend environment. "
                    "Use browser speech synthesis as a clearly labelled fallback."
                ),
                "fallback_recommended": True,
            }

        payload = {
            "text": message,
            "target_language_code": lang,
            "speaker": selected_speaker,
            "model": selected_model,
            "pace": 1.0,
            "speech_sample_rate": 24000,
            "enable_preprocessing": True,
        }
        headers = {
            "Content-Type": "application/json",
            "api-subscription-key": key,
        }

        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(SARVAM_TTS_ENDPOINT, json=payload, headers=headers)
            if resp.status_code != 200:
                return {
                    "ok": False,
                    "status": "error",
                    "provider": "sarvam_ai",
                    "model": selected_model,
                    "speaker": selected_speaker,
                    "error": f"Sarvam AI HTTP {resp.status_code}: {resp.text[:240]}",
                    "fallback_recommended": True,
                }

            data = resp.json()
            audios = data.get("audios") or []
            if not audios:
                return {
                    "ok": False,
                    "status": "error",
                    "provider": "sarvam_ai",
                    "model": selected_model,
                    "speaker": selected_speaker,
                    "error": "Sarvam AI response contained no audio payload.",
                    "fallback_recommended": True,
                }

            filename = f"pedsafely_{lang.replace('-', '_')}_{int(time.time())}_{uuid.uuid4().hex[:6]}.wav"
            out_path = AUDIO_DIR / filename
            out_path.write_bytes(base64.b64decode(audios[0]))
            self._last_generated_by_lang[lang] = time.time()

            return {
                "ok": True,
                "status": "generated",
                "provider": "sarvam_ai",
                "model": selected_model,
                "speaker": selected_speaker,
                "language": lang,
                "message": message,
                "audio_filename": filename,
                "audio_url": f"/api/voice/audio/{filename}",
            }
        except httpx.TimeoutException:
            return {
                "ok": False,
                "status": "error",
                "provider": "sarvam_ai",
                "model": selected_model,
                "speaker": selected_speaker,
                "error": "Sarvam AI request timed out after 15 seconds.",
                "fallback_recommended": True,
            }
        except Exception as exc:
            return {
                "ok": False,
                "status": "error",
                "provider": "sarvam_ai",
                "model": selected_model,
                "speaker": selected_speaker,
                "error": f"Sarvam AI request failed: {exc}",
                "fallback_recommended": True,
            }
