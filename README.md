# PedSafely

**Experimental AI-Powered Voice-Assisted Traffic Safety & Pedestrian Monitoring System**

> **Safety Disclaimer**: PedSafely is an experimental AI-based traffic awareness system. Its detections and predictions may be inaccurate. Always observe traffic conditions and follow official pedestrian signals and road rules.

---

## Architecture

PedSafely includes:
1. **React + TypeScript + Tailwind CSS + Recharts Dashboard** (`src/`) — dark-navy traffic intelligence console with sidebar navigation, video monitoring, voice assistant, alert history, analytics, model inspector, and settings.
2. **Express + SQLite Live Runtime Server** (`server.ts`, port `3000`) — serves all `/api/*` endpoints, stores videos/alerts/settings/voice history in `logs/pedsafely.sqlite` and structured JSON logs in `logs/events.jsonl`, runs real FFmpeg video inspection & motion-delta analysis, proxies Sarvam AI Bulbul TTS securely server-side, and automatically delegates YOLO + ByteTrack + Random Forest inference to the Python FastAPI backend whenever it is running.
3. **Standalone Python FastAPI + OpenCV + Ultralytics YOLO + ByteTrack + Joblib Backend** (`backend/`, port `8000`) — provides full COCO object detection (`Person`, `Bicycle`, `Car`, `Motorcycle`, `Bus`, `Truck`), persistent ByteTrack tracking IDs, image-space proximity alerts, exact 8-feature extraction, and `PedSafely_Final_Model.pkl` loading via Joblib.

---

## Environment Variables

Copy `.env.example` to `.env` and configure:

```env
SARVAM_API_KEY=your_sarvam_api_key_here
SARVAM_TTS_MODEL=bulbul:v4-flash
PYTHON_BACKEND_URL=http://127.0.0.1:8000
MODEL_PATH=model/PedSafely_Final_Model.pkl
PORT=3000
```

Never place `SARVAM_API_KEY` in frontend code or commit `.env`.

---

## Placing the Custom ML Model

Put your trained Joblib Random Forest model file at:

```
model/PedSafely_Final_Model.pkl
```

Expected ordered feature vector:
1. `vehicle_count`
2. `avg_speed`
3. `max_speed`
4. `min_speed`
5. `avg_direction`
6. `direction_negative`
7. `direction_positive`
8. `direction_unknown`

Classes:
- `0` = Outside safe interval
- `1` = Inside safe interval

If the file is missing, PedSafely reports a configuration error and never displays fabricated predictions.

---

## Running Locally

### 1. Start the Web App + Express SQLite Server (Port 3000)

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

### 2. Start the Python FastAPI AI Backend (Optional, Port 8000)

Enables live Ultralytics YOLO detection, ByteTrack persistent IDs, OpenCV annotated video export, and Joblib Random Forest inference:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
```

Once running, the Node server on port `3000` automatically detects and delegates video processing and model predictions to `http://127.0.0.1:8000`.

---

## Limitations & Responsible AI

- YOLO uses standard pretrained COCO weights unless separately fine-tuned on labelled traffic data (not claimed to be trained on INDRA).
- Image-space proximity distances are approximate pixel/frame-ratio visual measurements, **not** physical distances in metres.
- Speed and heading features are **never** fabricated from uncalibrated monocular video.
- `PedSafely_Final_Model.pkl` outputs an experimental safe-interval classification based on provisional dataset-derived labels, not a validated collision prediction or crossing guarantee.
- If `SARVAM_API_KEY` is unavailable or fails, the UI reports the real error and offers a clearly labelled Browser Speech Synthesis fallback.
