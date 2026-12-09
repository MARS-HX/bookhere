from functools import lru_cache
import re
from types import SimpleNamespace

import numpy as np
import torch
from kokoro import KModel, KPipeline

from text_chunks import render_chunks

MODELS = {
    "zh": ("hexgrad/Kokoro-82M-v1.1-zh", "kokoro-v1_1-zh.pth"),
    "v1": ("hexgrad/Kokoro-82M", "kokoro-v1_0.pth"),
}
VOICES = {
    "0": ("af_maple", "Maple · 美式女声", "英文有声书 · 女声", "zh", "a"),
    "2": ("bf_vale", "Vale · 英式女声", "英文有声书 · 女声", "zh", "b"),
    "103": ("am_michael", "Michael · 美式男声", "英文有声书 · 男声", "v1", "a"),
    "104": ("bm_george", "George · 英式男声", "英文有声书 · 男声", "v1", "b"),
    "105": ("zf_xiaobei", "小北 · 有声书", "中文精选 · 女声", "v1", "z"),
    "106": ("zf_xiaoni", "小妮 · 轻快配音", "中文精选 · 女声", "v1", "z"),
    "107": ("zf_xiaoxiao", "晓晓 · 新闻旁白", "中文精选 · 女声", "v1", "z"),
    "108": ("zf_xiaoyi", "晓伊 · 教程讲解", "中文精选 · 女声", "v1", "z"),
    "109": ("zm_yunjian", "云健 · 角色配音", "中文精选 · 男声", "v1", "z"),
    "110": ("zm_yunxi", "云希 · 有声小说", "中文精选 · 男声", "v1", "z"),
    "111": ("zm_yunxia", "云夏 · 正式旁白", "中文精选 · 男声", "v1", "z"),
    "112": ("zm_yunyang", "云扬 · 纪录片旁白", "中文精选 · 男声", "v1", "z"),
}
HAN = re.compile(r"[\u3400-\u9fff]")


class OfficialKokoro:
    def __init__(self, directory, threads):
        self.directories = {"zh": directory, "v1": directory.with_name("hexgrad-Kokoro-82M-en")}
        torch.set_num_threads(threads)
        self.voices = [{"id": voice, "label": label, "group": group}
                       for voice, (_, label, group, _, _) in VOICES.items()]
        self.voice_ids = set(VOICES)
        self.default_voice = "105"
        self.model("v1")

    @lru_cache(maxsize=2)
    def model(self, version):
        repo, filename = MODELS[version]
        directory = self.directories[version]
        return KModel(repo_id=repo, config=str(directory / "config.json"),
                      model=str(directory / filename)).to("cpu").eval()

    @lru_cache(maxsize=6)
    def pipeline(self, version, language):
        repo, _ = MODELS[version]
        return KPipeline(lang_code=language, repo_id=repo, model=self.model(version), device="cpu")

    def generate(self, text, voice, speed, _emotion):
        name, _, _, version, language = VOICES[voice]
        chinese = language == "z"
        if not chinese and HAN.search(text):
            raise ValueError("中文或中英文混读请选择中文音色。")
        voice_file = self.directories[version] / "voices" / f"{name}.pt"
        pipeline = self.pipeline(version, language)
        parts = []
        with torch.inference_mode():
            for chunk in render_chunks(text) if chinese else (text,):
                for result in pipeline(chunk, voice=str(voice_file), speed=speed):
                    if result.audio is not None:
                        parts.append(result.audio.detach().cpu().numpy())
        return SimpleNamespace(samples=np.concatenate(parts) if parts else [], sample_rate=24000)
