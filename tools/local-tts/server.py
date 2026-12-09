import argparse
from array import array
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import ipaddress
import json
import math
import os
from pathlib import Path
from threading import Lock
from urllib.parse import urlsplit

import lameenc


def encode_mp3(audio):
    if not len(audio.samples):
        raise ValueError("No audio generated")
    pcm = array("h", (round(max(-1.0, min(1.0, sample)) * 32767) for sample in audio.samples))
    encoder = lameenc.Encoder()
    encoder.set_in_sample_rate(audio.sample_rate)
    encoder.set_channels(1)
    encoder.set_bit_rate(40)
    encoder.set_quality(2)
    return encoder.encode(pcm.tobytes()) + encoder.flush()


class SpeechHandler(BaseHTTPRequestHandler):
    def setup(self):
        self.request.settimeout(10)
        super().setup()

    def reply(self, status, mime, data):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def reply_json(self, status, data):
        self.reply(status, "application/json; charset=utf-8", json.dumps(data, ensure_ascii=False).encode())

    def authorized(self):
        host = urlsplit("//" + self.headers.get("Host", "")).hostname
        # Reject browser requests from other origins and requests with unrelated Host names.
        headers_ok = not self.headers.get("Origin") and host in {self.server.server_address[0], "localhost"}
        token = self.server.token
        supplied = self.headers.get("Authorization", "").encode()
        if headers_ok and (not token or hmac.compare_digest(supplied, b"Bearer " + token)):
            return True
        self.reply_json(401, {"error": "Unauthorized"})
        return False

    def do_GET(self):
        if not self.authorized():
            return
        if self.path == "/v1/audio/voices":
            self.reply_json(200, {"voices": self.server.tts.voices})
        else:
            self.reply_json(404, {"error": "Unknown endpoint"})

    def do_POST(self):
        if not self.authorized():
            return
        if self.path == "/v1/audio/voices" and hasattr(self.server.tts, "create_voice"):
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if self.headers.get_content_type() != "application/json" or not 0 < length <= 3 * 1024 * 1024:
                    raise ValueError("参考录音的数据大小无效。")
                data = json.loads(self.rfile.read(length))
                with self.server.synthesis_lock:
                    if "remove" in data:
                        self.server.tts.delete_voice(str(data["remove"]))
                        result = {"deleted": True}
                    else:
                        result = self.server.tts.create_voice(data["name"], data["transcript"], data["audio"])
                self.reply_json(200, result)
            except (KeyError, TypeError, AttributeError, ValueError) as error:
                self.reply_json(400, {"error": str(error)})
            except (RuntimeError, OSError, TimeoutError):
                self.reply_json(422, {"error": "无法提取参考录音的音色。"})
            return
        if self.path != "/v1/audio/speech":
            self.reply_json(404, {"error": "Unknown endpoint"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if self.headers.get_content_type() != "application/json" or not 0 < length <= 16384:
                raise ValueError()
            data = json.loads(self.rfile.read(length))
            text = data["input"].strip()
            voice = str(data.get("voice", self.server.tts.default_voice))
            speed = float(data.get("speed", 1))
            emotion = str(data.get("emotion", "neutral"))
            if not 0 < len(text) <= 500 or voice not in self.server.tts.voice_ids:
                raise ValueError()
            if not math.isfinite(speed) or not 0.5 <= speed <= 2:
                raise ValueError()
        except (ValueError, TypeError, KeyError, AttributeError):
            self.reply_json(400, {"error": "Invalid text, voice or speed"})
            return
        try:
            with self.server.synthesis_lock:
                audio = self.server.tts.generate(text, voice, speed, emotion)
                mp3 = encode_mp3(audio)
        except (ValueError, RuntimeError):
            self.reply_json(422, {"error": "The model could not generate audio"})
            return
        self.reply(200, "audio/mpeg", mp3)


def main():
    parser = argparse.ArgumentParser(description="BookHere local TTS")
    parser.add_argument("--engine", choices=("hojo", "kokoro", "kokoro-official"), default="hojo")
    parser.add_argument("--model-dir", required=True, type=Path)
    parser.add_argument("--host", default="127.0.0.1", type=ipaddress.IPv4Address)
    parser.add_argument("--port", default=8767, type=int)
    parser.add_argument("--threads", default=2, type=int)
    args = parser.parse_args()
    token = os.environ.get("BOOKHERE_LOCAL_TTS_TOKEN", "").encode()
    lan = any(args.host in ipaddress.IPv4Network(net) for net in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))
    if not (args.host.is_loopback or lan and token):
        parser.error("Bind to a loopback address, or set BOOKHERE_LOCAL_TTS_TOKEN and bind to a private LAN address.")
    if not 1 <= args.threads <= 16 or not 1 <= args.port <= 65535:
        parser.error("Invalid port or thread count.")
    with ThreadingHTTPServer((str(args.host), args.port), SpeechHandler) as server:
        server.token = token
        server.synthesis_lock = Lock()
        if args.engine == "kokoro-official":
            from kokoro_official import OfficialKokoro
            server.tts = OfficialKokoro(args.model_dir.resolve(), args.threads)
        elif args.engine == "kokoro":
            from kokoro_engine import Kokoro
            server.tts = Kokoro(args.model_dir.resolve(), args.threads)
        else:
            from hojo_engine import Hojo
            server.tts = Hojo(args.model_dir.resolve(), args.threads)
        print(f"{args.engine} TTS ready at http://{args.host}:{args.port}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
