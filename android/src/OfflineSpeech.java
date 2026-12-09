package local.bookhere.mobile;

import android.content.Context;
import android.util.AtomicFile;
import android.util.Base64;
import com.k2fsa.sherpa.onnx.GenerationConfig;
import com.k2fsa.sherpa.onnx.GeneratedAudio;
import com.k2fsa.sherpa.onnx.OfflineTts;
import com.k2fsa.sherpa.onnx.OfflineTtsConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsKokoroModelConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsZipVoiceModelConfig;
import org.apache.commons.compress.archivers.tar.TarArchiveEntry;
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream;
import org.apache.commons.compress.compressors.bzip2.BZip2CompressorInputStream;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.UUID;
import java.util.function.IntConsumer;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

final class OfflineSpeech {
    private static final String RELEASE = "https://github.com/k2-fsa/sherpa-onnx/releases/download/";
    private static final String KOKORO = "kokoro-int8-multi-lang-v1_1";
    private static final String ZIPVOICE = "sherpa-onnx-zipvoice-distill-int8-zh-en-emilia";
    private static final int REFERENCE_RATE = 24000;
    private static final String KOKORO_SHA = "259C9C8BC906D6078E4E0570421885DABB68B539C2F970FCBB890A58EEAF3E9C";
    private static final String ZIPVOICE_SHA = "77219C8B40F4EE8D73A7F902305FF6C1128EF9B54461C41B4CA6ED890B6C2803";
    private static final String VOCOS_SHA = "BCB3B970E384161C4D634F0BB9E999FF1C471B34C9BC0B1049A5014065ED3CC0";
    private static final String[][] KOKORO_VOICES = {
        {"3","音高偏高女声 · zf_001","中文女声"}, {"4","中音区女声 · zf_002","中文女声"},
        {"5","起伏较大女声 · zf_003","中文女声"}, {"6","起伏较大女声 · zf_004","中文女声"},
        {"58","中音区男声 · zm_009","中文男声"}, {"59","中音区男声 · zm_010","中文男声"},
        {"60","低音区男声 · zm_011","中文男声"}, {"61","起伏较大男声 · zm_012","中文男声"},
        {"0","Maple · 美式女声","英文女声"}, {"2","Vale · 英式女声","英文女声"}
    };
    private final File root;
    private final File profiles;
    private OfflineTts engine;
    private String loaded;

    OfflineSpeech(Context context) {
        root = new File(context.getFilesDir(), "offline-speech");
        profiles = new File(root, "voices");
    }

    private File modelDir(String model) {
        return new File(root, model.equals("kokoro") ? KOKORO : ZIPVOICE);
    }

    JSONObject status() throws Exception {
        return new JSONObject().put("kokoro", ready("kokoro")).put("zipvoice", ready("zipvoice"));
    }

    private boolean ready(String model) { return new File(modelDir(model), ".ready").isFile(); }

    void install(String model, IntConsumer progress) throws Exception {
        if (ready(model)) return;
        File stage = createStage();
        boolean kokoro = model.equals("kokoro");
        String packageName = kokoro ? KOKORO : ZIPVOICE;
        try {
            File archive = new File(stage, "model.tar.bz2");
            download("tts-models/" + packageName + ".tar.bz2", archive, kokoro
                ? KOKORO_SHA : ZIPVOICE_SHA,
                value -> progress.accept(value * (kokoro ? 90 : 65) / 100), 220L * 1024 * 1024);
            progress.accept(kokoro ? 91 : 66);
            unpack(archive, stage, packageName);
            File extracted = new File(stage, packageName);
            if (!kokoro) {
                download("vocoder-models/vocos_24khz.onnx", new File(extracted, "vocos.onnx"),
                    VOCOS_SHA,
                    value -> progress.accept(67 + value * 25 / 100), 80L * 1024 * 1024);
            }
            commit(model, extracted);
            progress.accept(100);
        } finally { removeStage(stage); }
    }

    private File createStage() throws Exception {
        if (!root.isDirectory() && !root.mkdirs()) throw new IllegalStateException("无法创建模型目录。");
        File[] stale = root.listFiles((dir, name) -> name.startsWith("fetch-"));
        if (stale != null) for (File file : stale) removeStage(file);
        if (root.getUsableSpace() < 440L * 1024 * 1024) throw new IllegalStateException("请预留至少 440 MB 可用空间。");
        return Files.createTempDirectory(root.toPath(), "fetch-").toFile();
    }

    void importPack(String model, InputStream source) throws Exception {
        if (ready(model)) return;
        File stage = createStage();
        try {
            File archive = new File(stage, "model.tar.bz2");
            boolean kokoro = model.equals("kokoro");
            File vocos = new File(stage, "vocos.onnx");
            if (kokoro) copyVerified(source, archive, KOKORO_SHA, 220L << 20);
            else {
                try (ZipInputStream zip = new ZipInputStream(source)) {
                    ZipEntry entry = zip.getNextEntry();
                    if (entry == null || !"model.tar.bz2".equals(entry.getName())) throw new IllegalArgumentException("请选择此书的 ZipVoice 模型包。");
                    copyVerified(zip, archive, ZIPVOICE_SHA, 220L << 20);
                    entry = zip.getNextEntry();
                    if (entry == null || !"vocos.onnx".equals(entry.getName())) throw new IllegalArgumentException("模型包缺少声码器。");
                    copyVerified(zip, vocos, VOCOS_SHA, 80L << 20);
                }
            }
            String packageName = kokoro ? KOKORO : ZIPVOICE;
            unpack(archive, stage, packageName);
            File extracted = new File(stage, packageName);
            if (!kokoro && !vocos.renameTo(new File(extracted, "vocos.onnx"))) throw new IllegalStateException("无法保存声码器。");
            commit(model, extracted);
        } finally { removeStage(stage); }
    }

    private void commit(String model, File extracted) throws Exception {
        if (!new File(extracted, model.equals("kokoro") ? "model.int8.onnx" : "decoder.int8.onnx").isFile()) {
            throw new IllegalStateException("下载包缺少模型。");
        }
        Files.createFile(new File(extracted, ".ready").toPath());
        if (!extracted.renameTo(modelDir(model))) throw new IllegalStateException("无法保存模型。");
    }

    private static void copyVerified(InputStream input, File file, String expected, long limit) throws Exception {
        MessageDigest hash = MessageDigest.getInstance("SHA-256");
        long size = 0;
        byte[] buffer = new byte[65536];
        try (FileOutputStream output = new FileOutputStream(file)) {
            for (int read; (read = input.read(buffer)) != -1;) {
                if ((size += read) > limit) throw new IllegalArgumentException("模型包大小异常。");
                output.write(buffer, 0, read);
                hash.update(buffer, 0, read);
            }
        }
        verifyHash(hash, expected);
    }

    private static void download(String asset, File file, String expected, IntConsumer progress, long max) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(RELEASE + asset).openConnection();
        connection.setConnectTimeout(20000);
        connection.setReadTimeout(30000);
        try {
            if (connection.getResponseCode() != 200) throw new IllegalStateException("模型下载失败，请检查网络。");
            long total = connection.getContentLengthLong();
            MessageDigest hash = MessageDigest.getInstance("SHA-256");
            long written = 0;
            int previous = -1;
            byte[] buffer = new byte[65536];
            try (InputStream input = connection.getInputStream(); FileOutputStream output = new FileOutputStream(file)) {
                for (int length; (length = input.read(buffer)) != -1;) {
                    if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
                    written += length;
                    if (written > max) throw new IllegalStateException("模型文件大小异常。");
                    output.write(buffer, 0, length);
                    hash.update(buffer, 0, length);
                    int current = total > 0 ? (int) (written * 100 / total) : 0;
                    if (current != previous) { progress.accept(current); previous = current; }
                }
            }
            verifyHash(hash, expected);
        } finally { connection.disconnect(); }
    }

    private static void verifyHash(MessageDigest hash, String expected) {
        StringBuilder actual = new StringBuilder();
        for (byte value : hash.digest()) actual.append(String.format(Locale.ROOT, "%02X", value & 255));
        if (!expected.equals(actual.toString())) throw new IllegalStateException("模型校验失败，请核对文件。");
    }

    private static void unpack(File archive, File stage, String name) throws Exception {
        String prefix = new File(stage, name).getCanonicalPath() + File.separator;
        int count = 0;
        long size = 0;
        try (TarArchiveInputStream tar = new TarArchiveInputStream(new BZip2CompressorInputStream(
                new BufferedInputStream(new FileInputStream(archive))))) {
            byte[] buffer = new byte[65536];
            for (TarArchiveEntry entry; (entry = tar.getNextTarEntry()) != null;) {
                if (++count > 8000 || (size += entry.getSize()) > 400L * 1024 * 1024) throw new IllegalStateException("模型包过大。");
                if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
                File output = new File(stage, entry.getName());
                if (!output.getCanonicalPath().startsWith(prefix)) continue;
                if (entry.isDirectory()) output.mkdirs();
                else if (entry.isFile() && !entry.isSymbolicLink() && !entry.isLink()) {
                    output.getParentFile().mkdirs();
                    try (FileOutputStream stream = new FileOutputStream(output)) {
                        for (int length; (length = tar.read(buffer)) != -1;) stream.write(buffer, 0, length);
                    }
                }
            }
        }
    }

    private static void removeStage(File file) {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) removeStage(child);
        file.delete();
    }

    JSONArray voices(String model) throws Exception {
        JSONArray voices = new JSONArray();
        if (model.equals("kokoro")) {
            for (String[] item : KOKORO_VOICES) voices.put(voice(item[0], item[1], item[2]));
        } else if (profiles.isDirectory()) {
            File[] files = profiles.listFiles((directory, name) -> name.matches("[0-9a-f]{32}[.]json"));
            if (files != null) for (File file : files) {
                JSONObject profile = readProfile(file);
                voices.put(voice(file.getName().substring(0, 32), profile.getString("name"), "手机上的声音"));
            }
        }
        return voices;
    }

    private static JSONObject voice(String id, String name, String group) throws Exception {
        return new JSONObject().put("id", id).put("label", name).put("group", group);
    }

    private File profilePath(String voice) {
        if (!voice.matches("[0-9a-f]{32}")) throw new IllegalArgumentException("请选择已保存的音色。");
        return new File(profiles, voice + ".json");
    }

    private static JSONObject readProfile(File file) throws Exception {
        return new JSONObject(new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8));
    }

    JSONObject editProfile(JSONObject input) throws Exception {
        if (input.has("remove")) {
            if (!profilePath(input.getString("remove")).delete()) throw new IllegalArgumentException("找不到所选音色。");
            return new JSONObject().put("deleted", true);
        }
        String name = input.getString("name").trim();
        String transcript = input.getString("transcript").trim();
        byte[] pcm = Base64.decode(input.getString("pcm"), Base64.DEFAULT);
        if (name.isEmpty() || name.length() > 40 || transcript.isEmpty() || transcript.length() > 200) {
            throw new IllegalArgumentException("请填写音色名称和参考录音的原文。");
        }
        if (pcm.length % 2 != 0 || pcm.length < REFERENCE_RATE * 4 || pcm.length > REFERENCE_RATE * 30) {
            throw new IllegalArgumentException("参考录音须为 2–15 秒。");
        }
        boolean audible = false;
        ByteBuffer samples = ByteBuffer.wrap(pcm).order(ByteOrder.LITTLE_ENDIAN);
        while (samples.remaining() >= 2) if (Math.abs((int) samples.getShort()) > 200) { audible = true; break; }
        if (!audible) throw new IllegalArgumentException("参考录音的声音过小。");
        if (!profiles.isDirectory() && !profiles.mkdirs()) throw new IllegalStateException("无法保存音色。");
        String id = UUID.randomUUID().toString().replace("-", "");
        JSONObject profile = new JSONObject().put("name", name).put("transcript", transcript)
            .put("pcm", Base64.encodeToString(pcm, Base64.NO_WRAP));
        AtomicFile file = new AtomicFile(profilePath(id));
        FileOutputStream stream = file.startWrite();
        try { stream.write(profile.toString().getBytes(StandardCharsets.UTF_8)); file.finishWrite(stream); }
        catch (Exception error) { file.failWrite(stream); throw error; }
        return voice(id, name, "手机上的声音");
    }

    private OfflineTts engine(String model) throws Exception {
        if (model.equals(loaded)) return engine;
        close();
        File folder = modelDir(model);
        OfflineTtsModelConfig config = new OfflineTtsModelConfig();
        config.setNumThreads(Math.min(4, Runtime.getRuntime().availableProcessors()));
        OfflineTtsConfig settings = new OfflineTtsConfig();
        settings.setModel(config);
        settings.setMaxNumSentences(1);
        if (model.equals("kokoro")) {
            OfflineTtsKokoroModelConfig kokoro = config.getKokoro();
            kokoro.setModel(path(folder, "model.int8.onnx"));
            kokoro.setVoices(path(folder, "voices.bin"));
            kokoro.setTokens(path(folder, "tokens.txt"));
            kokoro.setDataDir(path(folder, "espeak-ng-data"));
            kokoro.setLexicon(path(folder, "lexicon-us-en.txt") + "," + path(folder, "lexicon-zh.txt"));
            settings.setRuleFsts(path(folder, "phone-zh.fst") + "," + path(folder, "date-zh.fst") + "," + path(folder, "number-zh.fst"));
        } else {
            OfflineTtsZipVoiceModelConfig zip = config.getZipvoice();
            zip.setEncoder(path(folder, "encoder.int8.onnx"));
            zip.setDecoder(path(folder, "decoder.int8.onnx"));
            zip.setVocoder(path(folder, "vocos.onnx"));
            zip.setTokens(path(folder, "tokens.txt"));
            zip.setLexicon(path(folder, "lexicon.txt"));
            zip.setDataDir(path(folder, "espeak-ng-data"));
        }
        engine = new OfflineTts(null, settings);
        loaded = model;
        return engine;
    }

    private static String path(File parent, String name) { return new File(parent, name).getAbsolutePath(); }

    byte[] synthesize(String model, JSONObject input) throws Exception {
        if (!ready(model)) throw new IllegalStateException("请先下载所选的离线模型。");
        String text = input.getString("text").trim();
        String voice = input.optString("voice");
        float speed = (float) input.optDouble("rate", 1);
        if (text.isEmpty() || text.length() > 700 || !Float.isFinite(speed) || speed < 0.5f || speed > 2f) {
            throw new IllegalArgumentException("朗读文字或语速无效。");
        }
        GeneratedAudio audio;
        if (model.equals("kokoro")) {
            boolean valid = false;
            for (String[] item : KOKORO_VOICES) if (item[0].equals(voice)) valid = true;
            if (!valid) throw new IllegalArgumentException("请选择有效的 Kokoro 音色。");
            audio = engine(model).generate(text, Integer.parseInt(voice), speed);
        } else {
            JSONObject profile = readProfile(profilePath(voice));
            ByteBuffer pcm = ByteBuffer.wrap(Base64.decode(profile.getString("pcm"), Base64.DEFAULT)).order(ByteOrder.LITTLE_ENDIAN);
            float[] reference = new float[pcm.remaining() / 2];
            for (int i = 0; i < reference.length; i++) reference[i] = pcm.getShort() / 32768f;
            GenerationConfig generation = new GenerationConfig();
            generation.setReferenceAudio(reference);
            generation.setReferenceText(profile.getString("transcript"));
            generation.setReferenceSampleRate(REFERENCE_RATE);
            generation.setNumSteps(4);
            generation.setSpeed(speed);
            audio = engine(model).generateWithConfig(text, generation);
        }
        return AacAudio.encode(audio.getSamples(), audio.getSampleRate());
    }

    void close() {
        if (engine != null) { engine.release(); engine = null; loaded = null; }
    }
}
