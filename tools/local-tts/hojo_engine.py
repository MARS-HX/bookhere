import base64
from io import BytesIO
from pathlib import Path
import re
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from uuid import uuid4

import numpy as np
import soundfile as sf

from text_chunks import render_chunks


class Hojo:
    def __init__(self, directory, threads):
        sys.path.insert(0, str(directory / "source/Hojo-TTS-Light-80M"))
        from onnx_model import HojoTTSLightOnnx, _build_ref_codec_prompt, _wav_from_mag_phase

        self.ffmpeg = shutil.which("ffmpeg")
        if not self.ffmpeg:
            raise RuntimeError("Hojo requires FFmpeg on PATH")
        self.tts = HojoTTSLightOnnx(str(directory / "models"), provider="cpu", num_threads=threads)
        self.build_prompt = _build_ref_codec_prompt
        self.decode_wave = _wav_from_mag_phase
        self.profiles = directory / "voices"
        self.profiles.mkdir(exist_ok=True)

    @property
    def voices(self):
        voices = []
        for file in sorted(self.profiles.glob("*.npz")):
            if not re.fullmatch(r"[0-9a-f]{32}", file.stem):
                continue
            with np.load(file, allow_pickle=False) as profile:
                voices.append({"id": file.stem, "label": str(profile["name"]), "group": "我的声音"})
        return voices

    @property
    def voice_ids(self):
        return {file.stem for file in self.profiles.glob("*.npz")
                if re.fullmatch(r"[0-9a-f]{32}", file.stem)}

    @property
    def default_voice(self):
        return next(iter(sorted(self.voice_ids)), "")

    def convert(self, data, arguments):
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        reply = subprocess.run([self.ffmpeg, "-nostdin", "-loglevel", "error", *arguments],
                               input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                               timeout=25, creationflags=flags)
        if reply.returncode:
            raise ValueError("无法读取参考录音，请选择 WAV、MP3、M4A 或其他常见音频文件。")
        return reply.stdout

    def create_voice(self, name, transcript, encoded):
        name, transcript = name.strip(), transcript.strip()
        if not 1 <= len(name) <= 40 or not 1 <= len(transcript) <= 200:
            raise ValueError("请输入音色名称和录音中实际说出的文字。")
        original = base64.b64decode(encoded, validate=True)
        if not 0 < len(original) <= 2 * 1024 * 1024:
            raise ValueError("参考录音须小于 2 MB。")
        pcm = self.convert(original, ["-i", "pipe:0", "-map", "0:a:0", "-t", "16",
                                      "-ac", "1", "-ar", "24000", "-f", "s16le", "pipe:1"])
        if not 2 <= len(pcm) / 48000 <= 15:
            raise ValueError("请使用 2–15 秒的单人参考录音。")
        samples = np.frombuffer(pcm, dtype="<i2")
        if not np.any(np.abs(samples.astype(np.int32)) > 200):
            raise ValueError("参考录音没有检测到足够的声音。")
        with TemporaryDirectory() as temp:
            reference = str(Path(temp) / "reference.wav")
            sf.write(reference, samples, 24000)
            codes = self.tts._encode_ref_codes(reference)
            speaker = self.tts._encode_speaker(reference)
        voice = uuid4().hex
        temporary = self.profiles / f".{voice}.tmp"
        try:
            with temporary.open("wb") as file:
                np.savez_compressed(file, name=name, transcript=transcript, codes=codes, speaker=speaker)
            temporary.replace(self.profiles / f"{voice}.npz")
        finally:
            temporary.unlink(missing_ok=True)
        return {"id": voice, "label": name, "group": "我的声音"}

    def delete_voice(self, voice):
        if not re.fullmatch(r"[0-9a-f]{32}", voice) or voice not in self.voice_ids:
            raise ValueError("找不到所选音色。")
        (self.profiles / f"{voice}.npz").unlink()

    def generate(self, text, voice, speed, _emotion):
        with np.load(self.profiles / f"{voice}.npz", allow_pickle=False) as profile:
            transcript = str(profile["transcript"])
            codes = profile["codes"]
            speaker = profile["speaker"]
        parts = []
        for chunk in render_chunks(text):
            ids = self.build_prompt(self.tts.tokenizer, transcript, chunk, codes)
            generated, hidden = self.tts._generate_coarse_tokens(
                ids, max_new_tokens=2048, min_new_tokens=10, temperature=0.8,
                top_p=0.95, repetition_penalty=1.1)
            magnitude, phase = self.tts._decode_from_coarse(ids, generated, hidden, speaker)
            parts.append(self.decode_wave(magnitude, phase, self.tts.istft))
        samples = np.concatenate(parts)
        rate = self.tts.sample_rate
        if speed != 1:
            pcm = self.convert(samples.astype("<f4").tobytes(), [
                "-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", "pipe:0",
                "-af", f"atempo={speed}", "-f", "f32le", "pipe:1"])
            samples = np.frombuffer(pcm, dtype="<f4")
        return SimpleNamespace(samples=samples, sample_rate=rate)
