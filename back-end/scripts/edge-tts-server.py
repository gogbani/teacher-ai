#!/usr/bin/env python3
"""Tiny local edge-tts HTTP server for the Lysna TTS fallback.

The deployed Worker cannot reach your machine, but local dev can:
  pip install edge-tts
  python3 scripts/edge-tts-server.py --port 5055
  # then in back-end/.dev.vars:  EDGE_TTS_URL=http://127.0.0.1:5055/tts

Voices used by the backend: ar-IQ-RanaNeural (female), ar-IQ-BasselNeural (male).
"""
import argparse
import asyncio
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import edge_tts


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):  # keep the console quiet
        pass

    def do_POST(self):
        if self.path != "/tts":
            self.send_error(404)
            return
        length = int(self.headers.get("content-length") or 0)
        try:
            payload = json.loads(self.rfile.read(length) or b"{}")
        except Exception:
            self.send_error(400)
            return
        text = (payload.get("text") or "").strip()
        voice = payload.get("voice") or "ar-IQ-RanaNeural"
        if not text:
            self.send_error(400)
            return
        audio = asyncio.run(render(text, voice))
        self.send_response(200)
        self.send_header("content-type", "audio/mpeg")
        self.send_header("content-length", str(len(audio)))
        self.end_headers()
        self.wfile.write(audio)


async def render(text: str, voice: str) -> bytes:
    communicate = edge_tts.Communicate(text, voice)
    out = bytearray()
    async for chunk in communicate.stream():
        if chunk["type"] == "audio":
            out.extend(chunk["data"])
    return bytes(out)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=5055)
    args = ap.parse_args()
    print(f"edge-tts fallback server on http://127.0.0.1:{args.port}/tts")
    ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
