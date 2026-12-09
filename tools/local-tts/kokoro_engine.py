# Relative descriptions from the shared Mandarin sample at 1× speed.
MEASURED = {
    3: ("音高偏高女声 · 起伏较小", "中文实测 · 女声"),
    4: ("中音区女声 · 起伏较小", "中文实测 · 女声"),
    5: ("中音区女声 · 起伏较大", "中文实测 · 女声"),
    6: ("中音区女声 · 起伏较大", "中文实测 · 女声"),
    58: ("中音区男声 · 起伏较小", "中文实测 · 男声"),
    59: ("中音区男声 · 起伏适中", "中文实测 · 男声"),
    60: ("低音区男声 · 起伏较小", "中文实测 · 男声"),
    61: ("音高偏高男声 · 起伏较大", "中文实测 · 男声"),
}


class Kokoro:
    def __init__(self, directory, threads):
        import sherpa_onnx

        def model_file(name):
            return str(directory / name)

        model = sherpa_onnx.OfflineTtsKokoroModelConfig(
            model=model_file("model.int8.onnx"), voices=model_file("voices.bin"),
            tokens=model_file("tokens.txt"), data_dir=model_file("espeak-ng-data"),
            lexicon=",".join(model_file(name) for name in ("lexicon-us-en.txt", "lexicon-zh.txt")),
        )
        config = sherpa_onnx.OfflineTtsConfig(
            model=sherpa_onnx.OfflineTtsModelConfig(kokoro=model, num_threads=threads, provider="cpu"),
            rule_fsts=",".join(model_file(name) for name in ("phone-zh.fst", "date-zh.fst", "number-zh.fst")),
            max_num_sentences=1,
        )
        if not config.validate():
            raise ValueError("Invalid Kokoro model configuration")
        self.tts = sherpa_onnx.OfflineTts(config)
        self.voices = self.catalog(self.tts.num_speakers)
        self.voice_ids = {voice["id"] for voice in self.voices}
        self.default_voice = "3"

    @staticmethod
    def catalog(count):
        labels = [("Maple", "英语 · 美式女声"), ("Sol", "英语 · 美式女声"), ("Vale", "英语 · 英式女声")]
        labels += [(f"女声 {index:02d}", "中文 · 更多女声") for index in range(1, 56)]
        labels += [(f"男声 {index:02d}", "中文 · 更多男声") for index in range(1, 46)]
        ordered = [*MEASURED, *(index for index in range(min(count, len(labels))) if index not in MEASURED)]
        voices = []
        for index in ordered:
            if index < count:
                label, group = MEASURED.get(index, labels[index])
                voices.append({"id": str(index), "label": label, "group": group})
        return voices

    def generate(self, text, voice, speed, _emotion):
        return self.tts.generate(text=text, sid=int(voice), speed=speed)
