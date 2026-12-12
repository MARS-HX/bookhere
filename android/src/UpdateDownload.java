package local.bookhere.mobile;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.function.BooleanSupplier;
import java.util.function.IntConsumer;
import org.json.JSONObject;

final class UpdateDownload {
    static final String FILE = "bookhere-update.apk";
    private static final long LIMIT = 180L * 1024 * 1024;
    private static final Set<String> HOSTS = new HashSet<>(Arrays.asList(
            "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com",
            "github-releases.githubusercontent.com"));

    final String version;
    final URL url;
    final long size;
    final String digest;

    private UpdateDownload(String version, URL url, long size, String digest) {
        this.version = version;
        this.url = url;
        this.size = size;
        this.digest = digest;
    }

    static UpdateDownload fromAsset(JSONObject asset, String tag, String name) throws IOException {
        long size = asset.optLong("size", -1);
        String checksum = asset.optString("digest").toLowerCase(Locale.ROOT);
        URL url = new URL(asset.optString("browser_download_url"));
        String expected = "/MARS-HX/bookhere/releases/download/" + tag + "/" + name;
        if (!"github.com".equalsIgnoreCase(url.getHost()) || !expected.equals(url.getPath())
                || url.getQuery() != null || size <= 0 || size > LIMIT
                || !checksum.matches("sha256:[0-9a-f]{64}")) return null;
        validateUrl(url);
        return new UpdateDownload(tag.startsWith("v") ? tag.substring(1) : tag, url, size, checksum.substring(7));
    }

    private static void validateUrl(URL url) throws IOException {
        if (!"https".equals(url.getProtocol()) || !HOSTS.contains(url.getHost().toLowerCase(Locale.ROOT))
                || url.getUserInfo() != null || url.getRef() != null || (url.getPort() != -1 && url.getPort() != 443)) {
            throw new IOException("更新下载地址不可信。");
        }
    }

    private HttpURLConnection openDownload() throws IOException {
        URL next = url;
        for (int redirects = 0; redirects < 6; redirects++) {
            validateUrl(next);
            HttpURLConnection connection = (HttpURLConnection) next.openConnection();
            try {
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(12000);
                connection.setReadTimeout(20000);
                connection.setRequestProperty("Accept-Encoding", "identity");
                int status = connection.getResponseCode();
                if (status == 200) return connection;
                if (status != 301 && status != 302 && status != 303 && status != 307 && status != 308)
                    throw new IOException("GitHub 下载失败（HTTP " + status + "）。");
                String location = connection.getHeaderField("Location");
                if (location == null || location.isEmpty()) throw new IOException("GitHub 下载地址无效。");
                next = new URL(next, location);
            } catch (IOException error) {
                connection.disconnect();
                throw error;
            }
            connection.disconnect();
        }
        throw new IOException("GitHub 下载重定向过多。");
    }

    File download(Context context, BooleanSupplier cancelled, IntConsumer progress) throws Exception {
        File cache = context.getCacheDir();
        File temporary = File.createTempFile("bookhere-update-", ".apk", cache);
        HttpURLConnection connection = null;
        try {
            connection = openDownload();
            MessageDigest hash = MessageDigest.getInstance("SHA-256");
            long written = 0;
            int previous = -1;
            try (InputStream input = connection.getInputStream(); FileOutputStream output = new FileOutputStream(temporary)) {
                byte[] buffer = new byte[65536];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    if (cancelled.getAsBoolean()) throw new IOException("下载已取消。");
                    written += count;
                    if (written > size) throw new IOException("APK 文件大小与发行信息不符。");
                    hash.update(buffer, 0, count);
                    output.write(buffer, 0, count);
                    int percent = (int)(written * 100 / size);
                    if (percent != previous) progress.accept(previous = percent);
                }
            }
            byte[] sha = hash.digest();
            StringBuilder hex = new StringBuilder(64);
            for (byte value : sha) hex.append(String.format(Locale.ROOT, "%02x", value & 255));
            if (written != size || !digest.equals(hex.toString())) throw new IOException("APK 完整性校验失败。");
            verifyPackage(context, temporary);
            if (cancelled.getAsBoolean()) throw new IOException("下载已取消。");
            File ready = new File(cache, FILE);
            if (!temporary.renameTo(ready)) throw new IOException("无法保存已验证的更新。");
            return ready;
        } finally {
            if (connection != null) connection.disconnect();
            if (temporary.exists()) temporary.delete();
        }
    }

    private void verifyPackage(Context context, File archive) throws Exception {
        PackageManager pm = context.getPackageManager();
        String name = context.getPackageName();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo installed = pm.getPackageInfo(name, flags);
        PackageInfo update = pm.getPackageArchiveInfo(archive.getAbsolutePath(), flags);
        if (update == null || !name.equals(update.packageName) || !version.equals(update.versionName)
                || code(update) <= code(installed)) throw new IOException("APK 不是此应用的较新版本。");
        android.content.pm.Signature[] expected = signers(installed), actual = signers(update);
        if (expected == null || actual == null || expected.length == 0
                || !new HashSet<>(Arrays.asList(expected)).equals(new HashSet<>(Arrays.asList(actual)))) {
            throw new IOException("更新签名与当前应用不一致。");
        }
    }

    private static long code(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }

    private static android.content.pm.Signature[] signers(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28
            ? info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners()
            : info.signatures;
    }
}
