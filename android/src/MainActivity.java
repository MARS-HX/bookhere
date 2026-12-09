package local.bookhere.mobile;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.util.Base64;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.media.MediaPlayer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.ArrayDeque;
import java.util.Comparator;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final String READER = "https://bookhere.local/";
    private static final int PICK_BOOK = 20;
    private static final int PICK_MODEL = 21;
    private ReaderWebView view;
    private LinearLayout failure;
    private ValueCallback<Uri[]> fileSelection;
    private TextToSpeech tts;
    private volatile boolean speechReady;
    private volatile boolean volumePaging;
    private final Handler playbackHandler = new Handler(Looper.getMainLooper());
    private MediaPlayer narration;
    private java.io.File narrationFile;
    private String narrationId;
    private int narrationLength;
    private boolean narrationPaused;
    private boolean narrationPrepared;
    private final ArrayDeque<Runnable> narrationQueue = new ArrayDeque<>();
    private boolean readerFullscreen;
    private final Runnable narrationProgress = new Runnable() {
        @Override public void run() {
            if (narration == null || !narrationPrepared || !narration.isPlaying()) return;
            int duration = narration.getDuration();
            if (duration > 0) {
                int character = (int) ((long) narrationLength * narration.getCurrentPosition() / duration);
                speechEvent(narrationId,"boundary",character);
            }
            playbackHandler.postDelayed(this,200);
        }
    };
    private View fullscreen;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private FrameLayout root;
    private final ExecutorService cloud = Executors.newFixedThreadPool(2);
    private final ExecutorService offlineJobs = Executors.newSingleThreadExecutor();
    private OfflineSpeech offline;
    private String modelImportId;
    private String modelImportKind;

    private final class ReaderWebView extends WebView {
        private boolean narrationActive;
        private int windowVisibility = View.VISIBLE;

        ReaderWebView() { super(MainActivity.this); }

        @Override protected void onWindowVisibilityChanged(int visibility) {
            windowVisibility = visibility;
            super.onWindowVisibilityChanged(narrationActive ? View.VISIBLE : visibility);
        }

        void keepNarrationRunning(boolean active) {
            if (narrationActive == active) return;
            narrationActive = active;
            // The playback service owns the wake lock. Keep WebView's synthesis queue
            // eligible to run while its Activity is covered by the lock screen.
            super.onWindowVisibilityChanged(active ? View.VISIBLE : windowVisibility);
        }
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().setStatusBarColor(Color.rgb(41,66,51));
        getWindow().setNavigationBarColor(Color.rgb(41,66,51));
        root = new FrameLayout(this);
        offline = new OfflineSpeech(this);
        view = new ReaderWebView();
        root.addView(view, new FrameLayout.LayoutParams(-1,-1));
        setContentView(root);
        configureErrorView();
        configureBrowser();
        tts = new TextToSpeech(this, status -> view.post(() -> initialiseSpeech(status)));
        view.loadUrl(READER);
    }

    private void configureErrorView() {
        failure = new LinearLayout(this);
        failure.setOrientation(LinearLayout.VERTICAL);
        failure.setGravity(Gravity.CENTER);
        failure.setPadding(36,36,36,36);
        failure.setBackgroundColor(Color.rgb(248,247,242));
        TextView notice = new TextView(this);
        notice.setText("此书未能加载。请重新打开应用。");
        notice.setGravity(Gravity.CENTER);
        notice.setTextSize(17);
        Button retry = new Button(this);
        retry.setText("重新加载");
        retry.setOnClickListener(v -> {
            failure.setVisibility(View.GONE);
            view.loadUrl(READER);
        });
        failure.addView(notice);
        failure.addView(retry);
        failure.setVisibility(View.GONE);
        root.addView(failure, new FrameLayout.LayoutParams(-1,-1));
    }

    private static boolean trusted(Uri uri) {
        return "https".equals(uri.getScheme()) && "bookhere.local".equals(uri.getHost()) &&
            uri.getPort() == -1 && uri.getUserInfo() == null;
    }

    private WebResourceResponse bundled(Uri uri) {
        String path = uri.getPath();
        if (path == null || path.contains("..") || path.contains("\\")) return unavailable();
        String name = path.equals("/") || path.isEmpty() ? "index.html" : path.substring(1);
        String type = "application/octet-stream";
        if (name.endsWith(".js") || name.endsWith(".mjs")) type = "text/javascript";
        if (name.endsWith(".html")) type = "text/html";
        if (name.endsWith(".css")) type = "text/css";
        if (name.endsWith(".wasm")) type = "application/wasm";
        try { return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null, getAssets().open("reader/" + name)); }
        catch (java.io.IOException error) {
            android.util.Log.w("BookHereAssets", "Missing bundled reader asset: " + name);
            return unavailable();
        }
    }

    private static WebResourceResponse unavailable() {
        return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",java.util.Collections.emptyMap(),null);
    }

    private void configureBrowser() {
        WebView.setWebContentsDebuggingEnabled(true);
        view.getSettings().setJavaScriptEnabled(true);
        view.getSettings().setDomStorageEnabled(true);
        view.getSettings().setAllowFileAccess(false);
        view.getSettings().setAllowContentAccess(false);
        view.addJavascriptInterface(new AndroidSpeech(), "BookHereAndroid");
        view.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView ignored, WebResourceRequest request) {
                if (trusted(request.getUrl())) return bundled(request.getUrl());
                if ("blob".equals(request.getUrl().getScheme())) return null;
                return unavailable();
            }
            @Override public boolean shouldOverrideUrlLoading(WebView ignored, WebResourceRequest request) {
                return !trusted(request.getUrl()) && request.isForMainFrame();
            }
            @Override public void onReceivedError(WebView ignored, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    android.util.Log.w("BookHereAssets", "Reader startup error: " + error.getErrorCode());
                    failure.setVisibility(View.VISIBLE);
                }
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView ignored, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileSelection != null) fileSelection.onReceiveValue(null);
                fileSelection = callback;
                Intent open = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                open.addCategory(Intent.CATEGORY_OPENABLE);
                java.util.List<String> acceptedTypes = java.util.Arrays.asList(params.getAcceptTypes());
                open.setType("*/*");
                if (acceptedTypes.contains("audio/*")) {
                    open.putExtra(Intent.EXTRA_MIME_TYPES, acceptedTypes.toArray(new String[0]));
                }
                open.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try { startActivityForResult(open, PICK_BOOK); }
                catch (ActivityNotFoundException error) {
                    fileSelection = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }

            @Override public void onShowCustomView(View content, CustomViewCallback callback) {
                if (fullscreen != null) { callback.onCustomViewHidden(); return; }
                fullscreen = content;
                fullscreenCallback = callback;
                root.addView(content, new FrameLayout.LayoutParams(-1,-1));
                view.setVisibility(View.GONE);
            }

            @Override public void onHideCustomView() { exitFullscreen(); }
        });
    }

    private void exitFullscreen() {
        if (fullscreen == null) return;
        root.removeView(fullscreen);
        fullscreen = null;
        view.setVisibility(View.VISIBLE);
        WebChromeClient.CustomViewCallback callback = fullscreenCallback;
        fullscreenCallback = null;
        if (callback != null) callback.onCustomViewHidden();
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == PICK_MODEL && modelImportId != null) {
            String id = modelImportId;
            String model = modelImportKind;
            modelImportId = modelImportKind = null;
            if (result != RESULT_OK || data == null || data.getData() == null) {
                offlineReply(id, 200, "{\"cancelled\":true}");
                return;
            }
            Uri uri = data.getData();
            offlineJobs.execute(() -> {
                try (InputStream input = getContentResolver().openInputStream(uri)) {
                    if (input == null) throw new IllegalArgumentException("无法读取模型包。");
                    offline.importPack(model, input);
                    offlineReply(id, 200, offline.status().toString());
                } catch (Exception error) {
                    android.util.Log.w("BookHereOffline", "model import", error);
                    offlineReply(id, 422, "{\"error\":" + JSONObject.quote(error.getMessage() == null ? "模型导入失败。" : error.getMessage()) + "}");
                }
            });
            return;
        }
        if (code != PICK_BOOK || fileSelection == null) return;
        ValueCallback<Uri[]> callback = fileSelection;
        fileSelection = null;
        if (result != RESULT_OK || data == null) { callback.onReceiveValue(null); return; }
        ArrayList<Uri> selected = new ArrayList<>();
        if (data.getClipData() != null) {
            for (int index = 0; index < data.getClipData().getItemCount(); index++) {
                selected.add(data.getClipData().getItemAt(index).getUri());
            }
        } else if (data.getData() != null) selected.add(data.getData());
        callback.onReceiveValue(selected.isEmpty() ? null : selected.toArray(new Uri[0]));
    }

    private void initialiseSpeech(int status) {
        if (tts == null || status != TextToSpeech.SUCCESS) return;
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) {}
            @Override public void onDone(String id) { runOnUiThread(() -> playSynthesized(id)); }
            @Override public void onError(String id) { runOnUiThread(() -> finishNarration(id,"error",0)); }
            @Override public void onError(String id, int code) { runOnUiThread(() -> finishNarration(id,"error",code)); }
        });
        speechReady = true;
        evaluate("window.dispatchEvent(new Event('bookhereandroidvoices'))");
    }

    private void clearNarration() {
        playbackHandler.removeCallbacks(narrationProgress);
        narrationId = null;
        narrationPrepared = false;
        if (narration != null) { narration.release(); narration = null; }
        if (narrationFile != null) { narrationFile.delete(); narrationFile = null; }
    }

    private void finishNarration(String id, String event, int code) {
        if (!id.equals(narrationId)) return;
        clearNarration();
        android.util.Log.d("BookHereNarration", "Segment " + event + "; queued=" + narrationQueue.size() + "; code=" + code);
        speechEvent(id,event,code);
        if ("end".equals(event)) advanceNarration();
        else narrationQueue.clear();
    }

    private void advanceNarration() {
        if (narrationId != null || narrationPaused || narrationQueue.isEmpty()) return;
        narrationQueue.removeFirst().run();
    }

    private void queueNarration(Runnable segment) {
        runOnUiThread(() -> {
            narrationQueue.addLast(segment);
            advanceNarration();
        });
    }

    private void startNarrationPlayer() {
        if (narration == null || !narrationPrepared || narrationPaused) return;
        narration.start();
        playbackHandler.removeCallbacks(narrationProgress);
        playbackHandler.post(narrationProgress);
    }

    private void playSynthesized(String id) {
        if (!id.equals(narrationId) || narrationFile == null) return;
        try {
            narration = new MediaPlayer();
            narration.setWakeMode(this, android.os.PowerManager.PARTIAL_WAKE_LOCK);
            narration.setAudioAttributes(new android.media.AudioAttributes.Builder()
                .setUsage(android.media.AudioAttributes.USAGE_MEDIA)
                .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SPEECH).build());
            narration.setDataSource(narrationFile.getAbsolutePath());
            narration.setOnPreparedListener(player -> {
                if (player != narration) return;
                narrationPrepared = true;
                startNarrationPlayer();
            });
            narration.setOnCompletionListener(player -> finishNarration(id,"end",0));
            narration.setOnErrorListener((player,what,extra) -> { finishNarration(id,"error",what); return true; });
            narration.prepareAsync();
        } catch (java.io.IOException | IllegalStateException error) { finishNarration(id,"error",0); }
    }

    private void evaluate(String script) {
        runOnUiThread(() -> {
            if (view != null && view.getUrl() != null && trusted(Uri.parse(view.getUrl()))) {
                view.evaluateJavascript(script, null);
            }
        });
    }

    private void speechEvent(String id, String kind, int value) {
        evaluate("window.dispatchEvent(new CustomEvent('bookhereandroidspeech',{detail:{id:" +
            JSONObject.quote(id) + ",kind:" + JSONObject.quote(kind) + ",value:" + value + "}}))");
    }

    private static boolean localSpeechEndpoint(URL url, String method) {
        if (!("http".equals(url.getProtocol()) || "https".equals(url.getProtocol()))
            || url.getQuery() != null || url.getRef() != null) return false;
        if (!("GET".equals(method) && "/v1/audio/voices".equals(url.getPath())
            || "POST".equals(method) && ("/v1/audio/speech".equals(url.getPath()) || "/v1/audio/voices".equals(url.getPath())))) return false;
        String host = url.getHost();
        if ("localhost".equalsIgnoreCase(host)) return true;
        if (!host.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}")) return false;
        String[] parts = host.split("\\.");
        for (String part : parts) {
            if (Integer.parseInt(part) > 255 || part.length() > 1 && part.startsWith("0")) return false;
        }
        int first = Integer.parseInt(parts[0]);
        int second = Integer.parseInt(parts[1]);
        return first == 127 || first == 10 || first == 192 && second == 168
            || first == 172 && second >= 16 && second <= 31;
    }

    private final class AndroidSpeech {
        @JavascriptInterface public String offlineModels() {
            try { return offline.status().toString(); }
            catch (Exception error) { return "{}"; }
        }

        @JavascriptInterface public void offlineRequest(String id, String model, String action, String body) {
            if ("import".equals(action) && ("kokoro".equals(model) || "zipvoice".equals(model))) {
                runOnUiThread(() -> {
                    if (modelImportId != null) { offlineReply(id, 409, "{\"error\":\"已有模型正在选择。\"}"); return; }
                    modelImportId = id;
                    modelImportKind = model;
                    Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE);
                    try { startActivityForResult(picker, PICK_MODEL); }
                    catch (ActivityNotFoundException error) {
                        modelImportId = modelImportKind = null;
                        offlineReply(id, 422, "{\"error\":\"找不到文件选择器。\"}");
                    }
                });
                return;
            }
            offlineJobs.execute(() -> {
                try {
                    if (!("kokoro".equals(model) || "zipvoice".equals(model))) throw new IllegalArgumentException("模型无效。");
                    JSONObject response = new JSONObject().put("status", 200);
                    if ("audio".equals(action)) {
                        response.put("type", "audio/aac");
                        response.put("data", Base64.encodeToString(offline.synthesize(model, new JSONObject(body)), Base64.NO_WRAP));
                    } else {
                        JSONObject result;
                        switch (action) {
                            case "install":
                                offline.install(model, value -> evaluate("window.dispatchEvent(new CustomEvent('bookhereofflineprogress',{detail:{model:" +
                                    JSONObject.quote(model) + ",percent:" + value + "}}))"));
                                result = offline.status();
                                break;
                            case "voices": result = new JSONObject().put("voices", offline.voices(model)).put("source","local"); break;
                            case "profile":
                                if (!"zipvoice".equals(model)) throw new IllegalArgumentException("模型不支持音色拷贝。");
                                result = offline.editProfile(new JSONObject(body)); break;
                            default: throw new IllegalArgumentException("模型操作无效。");
                        }
                        response.put("type", "application/json");
                        response.put("data", Base64.encodeToString(result.toString().getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP));
                    }
                    sendResponse(id, response);
                } catch (Exception | LinkageError error) {
                    android.util.Log.w("BookHereOffline", model + "/" + action, error);
                    try {
                        JSONObject result = new JSONObject().put("error", error.getMessage() == null ? "手机离线引擎运行失败。" : error.getMessage());
                        sendResponse(id, new JSONObject().put("status", 422).put("type", "application/json")
                            .put("data", Base64.encodeToString(result.toString().getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP)));
                    } catch (org.json.JSONException ignored) {}
                }
            });
        }

        @JavascriptInterface public void beginPlayback() {
            startForegroundService(new Intent(MainActivity.this, NarrationService.class));
            runOnUiThread(() -> { if (view != null) view.keepNarrationRunning(true); });
        }

        @JavascriptInterface public void setReaderFullscreen(boolean enabled) {
            runOnUiThread(() -> updateReaderFullscreen(enabled));
        }

        @JavascriptInterface public void playAudio(String id, String base64, int length) {
            queueNarration(() -> {
                narrationId = id;
                narrationLength = length;
                try {
                    narrationFile = java.io.File.createTempFile("narration-", ".audio", getCacheDir());
                    try (java.io.FileOutputStream output = new java.io.FileOutputStream(narrationFile)) {
                        output.write(Base64.decode(base64, Base64.DEFAULT));
                    }
                    playSynthesized(id);
                } catch (java.io.IOException | IllegalArgumentException error) { finishNarration(id,"error",0); }
            });
        }

        @JavascriptInterface public void request(String id, String address, String method, String headersJson, String body) {
            cloud.execute(() -> {
                HttpURLConnection connection = null;
                try {
                    URL url = new URL(address);
                    boolean local = localSpeechEndpoint(url, method);
                    if ((!local && !"https".equals(url.getProtocol())) || url.getUserInfo() != null || !method.matches("GET|POST")) {
                        throw new IllegalArgumentException();
                    }
                    connection = (HttpURLConnection) (local ? url.openConnection(java.net.Proxy.NO_PROXY) : url.openConnection());
                    connection.setConnectTimeout(12000);
                    connection.setReadTimeout(local && "POST".equals(method) ? 180000 : 60000);
                    connection.setInstanceFollowRedirects(false);
                    connection.setRequestMethod(method);
                    JSONObject headers = new JSONObject(headersJson);
                    java.util.Iterator<String> keys = headers.keys();
                    while (keys.hasNext()) {
                        String key = keys.next();
                        connection.setRequestProperty(key, headers.getString(key));
                    }
                    if ("POST".equals(method)) {
                        connection.setDoOutput(true);
                        try (java.io.OutputStream stream = connection.getOutputStream()) {
                            stream.write(body.getBytes(StandardCharsets.UTF_8));
                        }
                    }
                    int status = connection.getResponseCode();
                    String mime = connection.getContentType();
                    String retry = connection.getHeaderField("Retry-After");
                    ByteArrayOutputStream output = new ByteArrayOutputStream();
                    boolean success = status >= 200 && status < 300;
                    InputStream stream = success ? connection.getInputStream() : local ? connection.getErrorStream() : null;
                    if (stream != null) {
                        try (InputStream input = stream) {
                            byte[] chunk = new byte[16384];
                            int count;
                            while ((count = input.read(chunk)) != -1) {
                                if (output.size() + count > 16 * 1024 * 1024) throw new java.io.IOException();
                                output.write(chunk,0,count);
                            }
                        }
                    }
                    sendResponse(id,new JSONObject().put("status",status).put("type",mime).put("retry",retry)
                        .put("data",Base64.encodeToString(output.toByteArray(),Base64.NO_WRAP)));
                } catch (Exception error) {
                    JSONObject response = new JSONObject();
                    try { response.put("error",error instanceof java.net.SocketTimeoutException ? "TimeoutError" : "NetworkError"); }
                    catch (org.json.JSONException ignored) {}
                    sendResponse(id,response);
                } finally { if (connection != null) connection.disconnect(); }
            });
        }

        @JavascriptInterface public String voices() {
            JSONArray result = new JSONArray();
            TextToSpeech engine = tts;
            Set<Voice> available = speechReady && engine != null ? engine.getVoices() : null;
            if (available != null) {
                ArrayList<Voice> sorted = new ArrayList<>(available);
                sorted.sort(Comparator.comparing(Voice::getName));
                for (Voice voice : sorted) {
                    try {
                        result.put(new JSONObject().put("voiceURI", voice.getName())
                            .put("name", voice.getName()).put("lang", voice.getLocale().toLanguageTag()));
                    } catch (org.json.JSONException ignored) {}
                }
            }
            return result.toString();
        }

        @JavascriptInterface public void speak(String id, String text, String voiceId, String locale, float rate, float pitch) {
            queueNarration(() -> {
                narrationId = id;
                narrationLength = text.length();
                if (!speechReady || tts == null) { finishNarration(id,"error",TextToSpeech.ERROR_NOT_INSTALLED_YET); return; }
                tts.setLanguage(Locale.forLanguageTag(locale));
                if (!voiceId.isEmpty() && tts.getVoices() != null) {
                    for (Voice voice : tts.getVoices()) {
                        if (voiceId.equals(voice.getName())) { tts.setVoice(voice); break; }
                    }
                }
                tts.setSpeechRate(rate);
                tts.setPitch(pitch);
                try {
                    narrationFile = java.io.File.createTempFile("narration-",".wav",getCacheDir());
                    if (tts.synthesizeToFile(text,new Bundle(),narrationFile,id) == TextToSpeech.ERROR) finishNarration(id,"error",0);
                } catch (java.io.IOException error) { finishNarration(id,"error",0); }
            });
        }

        @JavascriptInterface public void pause() {
            runOnUiThread(() -> {
                narrationPaused = true;
                playbackHandler.removeCallbacks(narrationProgress);
                if (narration != null && narrationPrepared && narration.isPlaying()) narration.pause();
                if (view != null) view.keepNarrationRunning(false);
                stopService(new Intent(MainActivity.this, NarrationService.class));
            });
        }

        @JavascriptInterface public void resume() {
            runOnUiThread(() -> {
                narrationPaused = false;
                startNarrationPlayer();
                advanceNarration();
            });
        }

        @JavascriptInterface public void setVolumePaging(boolean enabled) { volumePaging = enabled; }

        @JavascriptInterface public void openReference(String kind, String text) {
            String query = text.trim();
            if (query.isEmpty() || query.length() > 120) return;
            Uri uri = "encyclopedia".equals(kind)
                ? Uri.parse("https://zh.wikipedia.org/w/index.php").buildUpon().appendQueryParameter("search",query).build()
                : Uri.parse("https://www.bing.com/search").buildUpon().appendQueryParameter("q",query).build();
            runOnUiThread(() -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW,uri)); }
                catch (ActivityNotFoundException error) {
                    android.widget.Toast.makeText(MainActivity.this,"手机上没有可用的浏览器。",android.widget.Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface public void stop() {
            runOnUiThread(() -> {
                narrationQueue.clear();
                clearNarration();
                narrationPaused = false;
                if (tts != null) tts.stop();
                if (view != null) view.keepNarrationRunning(false);
                stopService(new Intent(MainActivity.this, NarrationService.class));
            });
        }
    }

    private void updateReaderFullscreen(boolean enabled) {
        readerFullscreen = enabled;
        getWindow().getDecorView().setSystemUiVisibility(enabled
            ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            : 0);
        evaluate("window.dispatchEvent(new CustomEvent('bookherefullscreen',{detail:" + enabled + "}))");
    }

    @Override public boolean dispatchKeyEvent(KeyEvent event) {
        int key = event.getKeyCode();
        if (!volumePaging || (key != KeyEvent.KEYCODE_VOLUME_UP && key != KeyEvent.KEYCODE_VOLUME_DOWN)) {
            return super.dispatchKeyEvent(event);
        }
        if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
            evaluate("window.dispatchEvent(new CustomEvent('bookherevolume',{detail:" +
                (key == KeyEvent.KEYCODE_VOLUME_UP ? -1 : 1) + "}))");
        }
        return true;
    }

    private void sendResponse(String id, JSONObject result) {
        evaluate("window.dispatchEvent(new CustomEvent('bookhereandroidnetwork',{detail:{id:" +
            JSONObject.quote(id) + ",result:" + result + "}}))");
    }

    private void offlineReply(String id, int status, String json) {
        try { sendResponse(id, new JSONObject().put("status", status).put("type", "application/json")
            .put("data", Base64.encodeToString(json.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP))); }
        catch (org.json.JSONException ignored) {}
    }

    @Override public void onBackPressed() {
        if (readerFullscreen) updateReaderFullscreen(false);
        else if (fullscreen != null) exitFullscreen();
        else view.evaluateJavascript("(() => {const tour=document.querySelector('.tutorial-card:not([hidden]) [data-tutorial=skip]'); if(tour){tour.click();return true;} const modal=document.querySelector('dialog[open]'); if(modal){if(!modal.dataset.busy)modal.close();return true;} if(document.querySelector('.reader[data-immersive=true]')){window.dispatchEvent(new Event('bookhereback'));return true;} const back=document.querySelector('.reader-top [data-action=shelf]'); if(!back)return false; back.click(); return true})()",
            result -> { if (!"true".equals(result)) finish(); });
    }

    @Override protected void onDestroy() {
        offlineJobs.execute(() -> offline.close());
        offlineJobs.shutdown();
        narrationQueue.clear();
        clearNarration();
        stopService(new Intent(this, NarrationService.class));
        cloud.shutdownNow();
        if (tts != null) { speechReady = false; tts.stop(); tts.shutdown(); tts = null; }
        if (fileSelection != null) { fileSelection.onReceiveValue(null); fileSelection = null; }
        if (view != null) { view.destroy(); view = null; }
        super.onDestroy();
    }
}
