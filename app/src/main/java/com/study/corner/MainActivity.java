package com.study.corner;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.PendingIntent;
import android.content.pm.PackageInstaller;
import android.provider.Settings;
import android.Manifest;
import android.app.NotificationManager;
import android.content.pm.PackageManager;
import android.os.Build;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;
import android.view.View;
import android.util.Base64;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

public class MainActivity extends Activity {
    private static final String HOST = "app.local";
    private WebView web;
    private ValueCallback<Uri[]> picker;
    private String backupName = "YallaStudy-backup.txt";
    private boolean studying;
    static boolean visible;
    static MainActivity current;
    private FrameLayout root;
    private WebView yt;
    private int bgColor = Color.parseColor("#f3f6f4");

    // the page tells us its background colour so the status and navigation bars match light/dark and the palette
    @JavascriptInterface public void setBars(String hex, boolean dark) {
        if (hex == null || !hex.matches("#[0-9a-fA-F]{6}")) return;
        final int c = Color.parseColor(hex);
        final boolean d = dark;
        runOnUiThread(() -> {
            bgColor = c;
            web.setBackgroundColor(c);
            root.setBackgroundColor(c);
            if (yt != null) yt.setBackgroundColor(c);
            getWindow().setStatusBarColor(c);
            getWindow().setNavigationBarColor(c);
            int f = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            View dv = getWindow().getDecorView();
            dv.setSystemUiVisibility(d ? (dv.getSystemUiVisibility() & ~f) : (dv.getSystemUiVisibility() | f));
        });
    }

    // WebView's own prefers-color-scheme ignores the phone's dark mode when the app theme is light, so we read it here
    @JavascriptInterface public boolean systemDark() {
        return (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES;
    }

    @Override public void onConfigurationChanged(android.content.res.Configuration c) {
        super.onConfigurationChanged(c);
        js("window.__sysChanged&&window.__sysChanged()");
    }

    private View customView;
    private WebChromeClient.CustomViewCallback customCb;

    private volatile String pendingShare = "";

    // text shared to the app from YouTube (or anywhere); the page picks it up with takeShared()
    private final java.util.ArrayList<String[]> sharedFiles = new java.util.ArrayList<>();
    private int sharedN = 0;

    private void grabShare(Intent in) {
        if (in == null) return;
        String act = in.getAction();
        if (!Intent.ACTION_SEND.equals(act) && !Intent.ACTION_SEND_MULTIPLE.equals(act)) return;
        java.util.ArrayList<Uri> uris = new java.util.ArrayList<>();
        if (Intent.ACTION_SEND_MULTIPLE.equals(act)) {
            java.util.ArrayList<Uri> l = in.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (l != null) uris.addAll(l);
        } else {
            Uri u = in.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) uris.add(u);
        }
        if (!uris.isEmpty()) {
            copyShared(uris);
        } else {
            String t = in.getStringExtra(Intent.EXTRA_TEXT);
            if (t != null && t.length() < 4000) pendingShare = t;
        }
        in.setAction(Intent.ACTION_MAIN);
    }

    // files shared from other apps are copied into the cache, then the page fetches them from https://app.local/shared/<n>
    private void copyShared(final java.util.ArrayList<Uri> uris) {
        new Thread(() -> {
            for (Uri u : uris) {
                // Shared Android documents should arrive via a content provider.
                if (u == null || !"content".equals(u.getScheme())) continue;
                try {
                    String name = null;
                    try (android.database.Cursor c = getContentResolver().query(u, new String[]{android.provider.OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                        if (c != null && c.moveToFirst()) name = c.getString(0);
                    } catch (Exception ignored) { }
                    if (name == null) name = String.valueOf(u.getLastPathSegment());
                    String mime = getContentResolver().getType(u);
                    int n;
                    synchronized (sharedFiles) { n = sharedN++; }
                    File dir = new File(getCacheDir(), "shared");
                    dir.mkdirs();
                    try (InputStream in = getContentResolver().openInputStream(u); OutputStream out = new FileOutputStream(new File(dir, String.valueOf(n)))) {
                        byte[] buf = new byte[65536];
                        int r;
                        while ((r = in.read(buf)) > 0) out.write(buf, 0, r);
                    }
                    synchronized (sharedFiles) { sharedFiles.add(new String[]{String.valueOf(n), name, mime == null ? "" : mime}); }
                } catch (Exception ignored) { }
            }
            js("window.__sharedPing&&window.__sharedPing()");
        }).start();
    }

    @JavascriptInterface public String takeSharedFiles() {
        org.json.JSONArray a = new org.json.JSONArray();
        synchronized (sharedFiles) {
            try {
                for (String[] f : sharedFiles) {
                    JSONObject o = new JSONObject();
                    o.put("n", f[0]);
                    o.put("name", f[1]);
                    o.put("mime", f[2]);
                    a.put(o);
                }
            } catch (Exception ignored) { }
            sharedFiles.clear();
        }
        return a.toString();
    }

    @JavascriptInterface public String takeShared() {
        String t = pendingShare;
        pendingShare = "";
        return t;
    }

    @Override protected void onNewIntent(Intent in) {
        super.onNewIntent(in);
        setIntent(in);
        grabShare(in);
        if (!pendingShare.isEmpty()) js("window.__sharedPing&&window.__sharedPing()");
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        current = this;
        dnd(false);
        android.content.SharedPreferences legacy = getSharedPreferences("reminder", MODE_PRIVATE);
        String token = legacy.getString("token", "");
        if (token.isEmpty() || hasSecret("github") || storeSecret("github", token))
            legacy.edit().remove("token").apply();
        web = new WebView(this);
        root = new FrameLayout(this);
        root.setFitsSystemWindows(true);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        int bg = bgColor;
        web.setBackgroundColor(bg);
        root.setBackgroundColor(bg);
        getWindow().setStatusBarColor(bg);
        getWindow().setNavigationBarColor(bg);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.addJavascriptInterface(this, "Android");
        web.setWebViewClient(new WebViewClient() {
            // serves the bundled files from a fixed https origin so storage persists
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                if (!isAppOrigin(r.getUrl())) return null;
                String path = r.getUrl().getPath();
                if (path == null || !path.startsWith("/") || path.length() < 2) {
                    return new WebResourceResponse("text/plain", "utf-8", null);
                }
                String name = path.substring(1);
                if (name.startsWith("pdf/")) return renderPage(r.getUrl());
                if (name.matches("shared/\\d+")) {
                    try {
                        return new WebResourceResponse("application/octet-stream", null, new java.io.FileInputStream(new File(getCacheDir(), name)));
                    } catch (IOException e) {
                        return new WebResourceResponse("text/plain", "utf-8", null);
                    }
                }
                String mime = name.endsWith(".js") ? "text/javascript" : "text/html";
                try {
                    return new WebResourceResponse(mime, "utf-8", getAssets().open(name));
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", "utf-8", null);
                }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return !isAppOrigin(r.getUrl());
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (picker != null) picker.onReceiveValue(null);
                picker = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                startActivityForResult(i, 1);
                return true;
            }
        });
        web.loadUrl("https://" + HOST + "/index.html");
        grabShare(getIntent());
    }

    private static boolean isAppOrigin(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getHost())
                && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    // backup: the page sends the file in pieces, then the person picks where to keep it
    private File backupFile() { return new File(getCacheDir(), "backup.txt"); }

    @JavascriptInterface public void saveBegin(String name) {
        backupName = name.replaceAll("[^A-Za-z0-9._-]", "");
        if (backupFile().exists() && !backupFile().delete()) throw new IllegalStateException("backup busy");
    }

    @JavascriptInterface public void saveChunk(String data) {
        try (FileOutputStream out = new FileOutputStream(backupFile(), true)) {
            out.write(Base64.decode(data, Base64.DEFAULT));
        } catch (IOException e) {
            throw new RuntimeException(e);
        }
    }

    @JavascriptInterface public void saveEnd() {
        runOnUiThread(() -> {
            Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("text/plain");
            i.putExtra(Intent.EXTRA_TITLE, backupName);
            startActivityForResult(i, 3);
        });
    }

    private void writeBackup(Uri to) {
        new Thread(() -> {
            boolean ok = false;
            try (InputStream in = new java.io.FileInputStream(backupFile()); OutputStream out = getContentResolver().openOutputStream(to)) {
                byte[] b = new byte[65536];
                int n;
                while ((n = in.read(b)) > 0) out.write(b, 0, n);
                ok = true;
            } catch (Exception ignored) { }
            backupFile().delete();
            js("window.__saved&&window.__saved(" + ok + ")");
        }).start();
    }

    // do-not-disturb while studying; the previous setting is remembered and put back
    @JavascriptInterface public boolean dndAllowed() {
        return ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).isNotificationPolicyAccessGranted();
    }

    @JavascriptInterface public void dndAsk() {
        runOnUiThread(() -> startActivity(new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)));
    }

    @JavascriptInterface public synchronized void dnd(boolean on) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (!nm.isNotificationPolicyAccessGranted()) return;
        android.content.SharedPreferences p = getSharedPreferences("dnd", MODE_PRIVATE);
        if (on) {
            if (nm.getCurrentInterruptionFilter() != NotificationManager.INTERRUPTION_FILTER_ALL) return;
            nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY);
            p.edit().putBoolean("ours", true).apply();
        } else if (p.getBoolean("ours", false)) {
            nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALL);
            p.edit().remove("ours").apply();
        }
    }

    @JavascriptInterface public void widget(String json) {
        StudyWidget.save(this, json);
    }

    @Override protected void onActivityResult(int req, int result, Intent data) {
        if (req == DICTATION_REQUEST) {
            java.util.ArrayList<String> values = result == RESULT_OK && data != null ? data.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS) : null;
            String text = values != null && !values.isEmpty() ? values.get(0) : "";
            js("window.__aiVoice&&window.__aiVoice(" + (!text.isEmpty()) + "," + JSONObject.quote(text) + ")");
            return;
        }
        if (req == 3) {
            if (result == RESULT_OK && data != null && data.getData() != null) writeBackup(data.getData());
            else { backupFile().delete(); js("window.__saved&&window.__saved(false)"); }
            return;
        }
        if (req != 1 || picker == null) return;
        Uri[] uris = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                uris = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < uris.length; i++) uris[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                uris = new Uri[]{data.getData()};
            }
        }
        picker.onReceiveValue(uris);
        picker = null;
    }

    private File pdfFile(String id, String ext) {
        return new File(getCacheDir(), id.replaceAll("[^A-Za-z0-9-]", "") + ext);
    }

    @JavascriptInterface public boolean pdfHas(String id) {
        File f = pdfFile(id, ".pdf");
        if (!f.isFile()) return false;
        f.setLastModified(System.currentTimeMillis());
        return true;
    }

    @JavascriptInterface public void pdfBegin(String id) {
        pdfFile(id, ".tmp").delete();
    }

    @JavascriptInterface public void pdfChunk(String id, String data) {
        try (FileOutputStream out = new FileOutputStream(pdfFile(id, ".tmp"), true)) {
            out.write(Base64.decode(data, Base64.DEFAULT));
        } catch (IOException e) {
            throw new RuntimeException(e);
        }
    }

    @JavascriptInterface public void pdfEnd(String id) {
        File dst = pdfFile(id, ".pdf");
        if (!pdfFile(id, ".tmp").renameTo(dst)) throw new IllegalStateException("PDF cache write failed");
        File[] files = getCacheDir().listFiles(f -> f.isFile() && f.getName().endsWith(".pdf"));
        if (files != null) {
            java.util.Arrays.sort(files, java.util.Comparator.comparingLong(File::lastModified));
            long total = 0; for (File f : files) total += f.length();
            for (File f : files) {
                if (total <= 128L * 1024 * 1024) break;
                if (!f.equals(dst)) { long len=f.length(); if (f.delete()) total-=len; }
            }
        }
    }

    @JavascriptInterface public void pdfCancel(String id) { pdfFile(id, ".tmp").delete(); }
    @JavascriptInterface public void pdfRemove(String id) { pdfCancel(id); pdfFile(id, ".pdf").delete(); }

    // Android's own PDF engine draws the page; path is pdf/<id>/<page>?w=<pixels>
    private synchronized WebResourceResponse renderPage(Uri url) {
        try (ParcelFileDescriptor fd = ParcelFileDescriptor.open(pdfFile(url.getPathSegments().get(1), ".pdf"), ParcelFileDescriptor.MODE_READ_ONLY);
             PdfRenderer pdf = new PdfRenderer(fd);
             PdfRenderer.Page page = pdf.openPage(Integer.parseInt(url.getPathSegments().get(2)) - 1)) {
            int w = Math.max(32, Math.min(2400, Integer.parseInt(url.getQueryParameter("w"))));
            int h = Math.max(1, Math.round((float) w * page.getHeight() / page.getWidth()));
            double scale = Math.min(1, Math.min(4096.0 / h, Math.sqrt(5_000_000.0 / ((double) w * h))));
            w = Math.max(1, (int)(w*scale)); h = Math.max(1, (int)(h*scale));
            Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            bmp.eraseColor(Color.WHITE);
            page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.PNG, 100, out);
            bmp.recycle();
            return new WebResourceResponse("image/png", null, new ByteArrayInputStream(out.toByteArray()));
        } catch (Exception | OutOfMemoryError e) {
            return new WebResourceResponse("text/plain", "utf-8", null);
        }
    }

    @Override protected void onDestroy() {
        assistantTransport.close();
        speakPending = null;
        if (speaker != null) { speaker.stop(); speaker.shutdown(); speaker = null; }
        if (current == this) current = null;
        if (picker != null) {
            picker.onReceiveValue(null);
            picker = null;
        }
        super.onDestroy();
    }

    @Override protected void onResume() {
        super.onResume();
        visible = true;
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(Reminder.ID);
        Reminder.schedule(this);
    }

    @Override protected void onPause() {
        visible = false;
        Reminder.schedule(this);
        super.onPause();
    }

    @JavascriptInterface public void setStudyReminders(String json) {
        runOnUiThread(() -> Reminder.setStudyReminders(this, json));
    }

    @JavascriptInterface public void setReminder(int hours) {
        runOnUiThread(() -> {
            Reminder.setHours(this, Math.max(0, Math.min(24, hours)));
            if (hours > 0 && Build.VERSION.SDK_INT >= 33
                    && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2);
            }
        });
    }

    @JavascriptInterface public boolean storeSecret(String slot, String value) {
        return CredentialVault.put(this, slot, value);
    }

    @JavascriptInterface public boolean hasSecret(String slot) {
        try { return !CredentialVault.get(this, slot).isEmpty(); }
        catch (Exception error) { return false; }
    }

    private String githubToken() throws IOException {
        try { return CredentialVault.get(this, "github"); }
        catch (Exception error) { throw new IOException("Re-enter GitHub token"); }
    }

    @JavascriptInterface public void setUpdateCfg(String repo, String token, boolean notify) {
        Reminder.setUpdateCfg(this, repo, token, notify);
    }

    @JavascriptInterface public void setUser(String name, boolean female) {
        Reminder.setUser(this, name, female);
    }

    @JavascriptInterface public void share(String text) {
        Intent i = new Intent(Intent.ACTION_SEND);
        i.setType("text/plain");
        i.putExtra(Intent.EXTRA_TEXT, text);
        runOnUiThread(() -> startActivity(Intent.createChooser(i, null)));
    }

    @JavascriptInterface public void lock() {
        runOnUiThread(() -> {
            studying = true;
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            ActivityManager am = (ActivityManager) getSystemService(ACTIVITY_SERVICE);
            if (am.getLockTaskModeState() == ActivityManager.LOCK_TASK_MODE_NONE) startLockTask();
        });
    }

    @JavascriptInterface public void unlock() {
        runOnUiThread(() -> {
            studying = false;
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            ActivityManager am = (ActivityManager) getSystemService(ACTIVITY_SERVICE);
            if (am.getLockTaskModeState() != ActivityManager.LOCK_TASK_MODE_NONE) stopLockTask();
        });
    }

    private void superBack() { super.onBackPressed(); }

    @Override public void onBackPressed() {
        if (customView != null) {
            hideCustom();
        } else if (yt != null && yt.getVisibility() == View.VISIBLE && yt.canGoBack()) {
            yt.goBack();
        } else if (!studying) {
            web.evaluateJavascript("(window.__back?window.__back():false)", v -> {
                if (!"true".equals(v)) superBack();
            });
        }
    }

    private void hideCustom() {
        root.removeView(customView);
        customView = null;
        if (customCb != null) customCb.onCustomViewHidden();
        customCb = null;
    }

    // YouTube runs in its own WebView inside the app, below the timer bar, so the screen lock stays on
    private static boolean ytHost(String h) {
        if (h == null) return false;
        for (String d : new String[]{"youtube.com", "youtu.be", "google.com", "googlevideo.com", "ytimg.com", "gstatic.com", "googleusercontent.com"}) {
            if (h.equals(d) || h.endsWith("." + d)) return true;
        }
        return false;
    }

    @JavascriptInterface public void ytShow(int cssTop, String url) {
        runOnUiThread(() -> {
            int top = Math.round(cssTop * getResources().getDisplayMetrics().density);
            if (yt == null) {
                yt = new WebView(this);
                yt.setBackgroundColor(bgColor);
                WebSettings s = yt.getSettings();
                s.setJavaScriptEnabled(true);
                s.setDomStorageEnabled(true);
                s.setMediaPlaybackRequiresUserGesture(false);
                yt.setWebViewClient(new WebViewClient() {
                    @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                        String scheme = r.getUrl().getScheme();
                        return !("https".equals(scheme) && ytHost(r.getUrl().getHost()));
                    }
                });
                yt.setWebChromeClient(new WebChromeClient() {
                    @Override public void onShowCustomView(View view, CustomViewCallback cb) {
                        if (customView != null) hideCustom();
                        customView = view;
                        customCb = cb;
                        root.addView(view, new FrameLayout.LayoutParams(-1, -1));
                    }
                    @Override public void onHideCustomView() {
                        if (customView != null) hideCustom();
                    }
                });
                root.addView(yt, new FrameLayout.LayoutParams(-1, -1));
                yt.loadUrl(safeUrl(url));
            }
            FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) yt.getLayoutParams();
            if (lp.topMargin != top) {
                lp.topMargin = top;
                yt.setLayoutParams(lp);
            }
            if (yt.getVisibility() != View.VISIBLE) {
                yt.setVisibility(View.VISIBLE);
                yt.onResume();
            }
        });
    }

    private static String safeUrl(String u) {
        try {
            Uri p = Uri.parse(u);
            if ("https".equals(p.getScheme()) && ytHost(p.getHost())) return u;
        } catch (Exception e) {
            // fall through to the YouTube home page
        }
        return "https://m.youtube.com";
    }

    @JavascriptInterface public void ytLoad(String url) {
        runOnUiThread(() -> {
            if (yt != null) yt.loadUrl(safeUrl(url));
        });
    }

    // downloads a YouTube page for the web page to read the video list from; only these addresses are allowed
    private static final String[] GET_OK = {
        "https://www.youtube.com/playlist?list=",
        "https://www.youtube.com/oembed?",
        "https://www.youtube.com/feeds/videos.xml?playlist_id="
    };

    private static String httpGet(String u, boolean cut, boolean videoMetadata) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(20000);
        c.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36");
        c.setRequestProperty("Accept-Language", "en-US,en;q=0.9");
        c.setRequestProperty("Cookie", "CONSENT=YES+1");
        if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        try (InputStream in = c.getInputStream()) {
            byte[] b = new byte[16384];
            int n;
            while ((n = in.read(b)) > 0 && buf.size() < 8000000) buf.write(b, 0, n);
        }
        String s = buf.toString("UTF-8");
        if (videoMetadata) {
            int marker = s.indexOf("var ytInitialPlayerResponse");
            if (marker < 0) return "";
            int start = s.indexOf('{', marker);
            int end = s.indexOf("</script>", marker);
            if (start < 0 || end <= start) return "";
            try {
                JSONObject player = new JSONObject(s.substring(start, end));
                JSONObject details = player.optJSONObject("videoDetails");
                if (details == null || details.optBoolean("isLive")) return "";
                return new JSONObject()
                    .put("id", details.optString("videoId"))
                    .put("seconds", details.optLong("lengthSeconds"))
                    .toString();
            } catch (org.json.JSONException e) {
                return "";
            }
        }
        if (cut) {
            int i = s.indexOf("var ytInitialData");
            if (i < 0) i = s.indexOf("ytInitialData\"]");
            if (i < 0) return "";
            int e = s.indexOf("</script>", i);
            s = s.substring(i, e < 0 ? s.length() : e);
        }
        return s;
    }

    @JavascriptInterface public void ytGet(String url, String reqId, boolean cut) {
        boolean videoMetadata = url.matches("https://www\\.youtube\\.com/watch\\?v=[A-Za-z0-9_-]{11}");
        boolean allowed = videoMetadata;
        for (String p : GET_OK) if (url.startsWith(p)) allowed = true;
        final boolean go = allowed;
        new Thread(() -> {
            String out;
            boolean good;
            try {
                if (!go) throw new IOException("blocked");
                out = httpGet(url, cut, videoMetadata);
                good = true;
            } catch (Exception e) {
                out = String.valueOf(e.getMessage());
                good = false;
            }
            final String text = out;
            final boolean ok = good;
            runOnUiThread(() -> web.evaluateJavascript(
                "window.__ytDone(" + JSONObject.quote(reqId) + "," + ok + "," + JSONObject.quote(text) + ")", null));
        }).start();
    }

    private final AssistantTransport assistantTransport = new AssistantTransport(this, new AssistantTransport.Listener() {
        @Override public void chunk(String id, String json) {
            js("window.__aiChunk&&window.__aiChunk(" + JSONObject.quote(id) + "," + JSONObject.quote(json) + ")");
        }
        @Override public void done(String id, int status, String text) {
            js("window.__aiDone&&window.__aiDone(" + JSONObject.quote(id) + "," + status + "," + JSONObject.quote(text) + ")");
        }
    });

    @JavascriptInterface public void aiPost(String provider, String key, String model, String body, String reqId) {
        assistantTransport.request(provider, model, body, reqId, false);
    }
    @JavascriptInterface public void aiStream(String provider, String model, String body, String reqId) {
        assistantTransport.request(provider, model, body, reqId, true);
    }
    @JavascriptInterface public void aiCancel(String reqId) { assistantTransport.cancel(reqId); }
    @JavascriptInterface public void aiModels(String provider,String reqId) { assistantTransport.models(provider,reqId); }

    private android.speech.tts.TextToSpeech speaker;
    private boolean speakerReady;
    private String speakPending;
    private static final int DICTATION_REQUEST = 26;
    @JavascriptInterface public void aiCopy(String text) {
        if (text == null) return;
        runOnUiThread(() -> {
            android.content.ClipboardManager clipboard=(android.content.ClipboardManager)getSystemService(CLIPBOARD_SERVICE);
            if(clipboard!=null)clipboard.setPrimaryClip(android.content.ClipData.newPlainText("YallaStudy",text));
        });
    }
    @JavascriptInterface public void aiDictate(String language) {
        runOnUiThread(() -> {
            try {
                Intent intent = new Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL, android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, "en-US".equals(language) ? "en-US" : "ar-EG");
                intent.putExtra(android.speech.RecognizerIntent.EXTRA_MAX_RESULTS, 1);
                startActivityForResult(intent, DICTATION_REQUEST);
            } catch (Exception e) { js("window.__aiVoice&&window.__aiVoice(false,'')"); }
        });
    }
    @JavascriptInterface public void aiSpeak(String text) {
        runOnUiThread(() -> {
            if (text == null || text.trim().isEmpty()) return;
            speakPending = text.substring(0, Math.min(text.length(), 20000));
            if (speaker == null) {
                speaker = new android.speech.tts.TextToSpeech(this, status -> runOnUiThread(() -> {
                    speakerReady = status == android.speech.tts.TextToSpeech.SUCCESS;
                    if (speakerReady) speakAssistant(); else {
                        speakPending = null;
                        js("window.__aiTtsError&&window.__aiTtsError()");
                    }
                }));
            } else if (speakerReady) speakAssistant();
        });
    }
    private void speakAssistant() {
        if (!speakerReady || speaker == null || speakPending == null) return;
        String text = speakPending; speakPending = null;
        java.util.Locale lang = text.matches("(?s).*[\u0600-\u06ff].*") ? new java.util.Locale("ar","EG") : java.util.Locale.US;
        if (speaker.setLanguage(lang) < 0) { js("window.__aiTtsError&&window.__aiTtsError()"); return; }
        speaker.stop();
        for (int start = 0; start < text.length(); start += 3000) {
            String part = text.substring(start, Math.min(text.length(),start+3000));
            speaker.speak(part, android.speech.tts.TextToSpeech.QUEUE_ADD, null, "ys-" + start);
        }
    }
    @JavascriptInterface public void aiStopSpeaking() {
        runOnUiThread(() -> { speakPending = null; if (speaker != null) speaker.stop(); });
    }

    @JavascriptInterface public String version() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "0";
        }
    }

    // asks GitHub for the latest release of the repo; a token is only needed when the repo is private
    @JavascriptInterface public void ghLatest(String repo, String token, String reqId) {
        new Thread(() -> {
            String status;
            String text;
            try {
                if (!repo.matches("[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+")) throw new IOException("bad repo");
                HttpURLConnection c = (HttpURLConnection) new URL("https://api.github.com/repos/" + repo + "/releases/latest").openConnection();
                c.setConnectTimeout(10000);
                c.setReadTimeout(15000);
                c.setRequestProperty("Accept", "application/vnd.github+json");
                c.setRequestProperty("User-Agent", "yalla-mozakra");
                String k = githubToken().replaceAll("[^\\x21-\\x7E]", "");
                if (!k.isEmpty()) c.setRequestProperty("Authorization", "Bearer " + k);
                int code = c.getResponseCode();
                InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                if (in != null) {
                    try (InputStream i = in) {
                        byte[] b = new byte[16384];
                        int n;
                        while ((n = i.read(b)) > 0 && buf.size() < 2000000) buf.write(b, 0, n);
                    }
                }
                status = String.valueOf(code);
                text = buf.toString("UTF-8");
            } catch (Exception e) {
                status = "0";
                text = "";
            }
            final String s = status;
            final String t = text;
            runOnUiThread(() -> web.evaluateJavascript(
                "window.__ghDone(" + JSONObject.quote(reqId) + "," + s + "," + JSONObject.quote(t) + ")", null));
        }).start();
    }

    void js(String code) {
        runOnUiThread(() -> {
            if (web != null && !isFinishing() && !isDestroyed()) {
                web.evaluateJavascript(code, null);
            }
        });
    }

    // downloads the release APK from GitHub and gives it to Android's installer; the user still taps Install
    @JavascriptInterface public void installUpdate(String repo, String token, String assetUrl) {
        final String prefix = "https://api.github.com/repos/" + repo + "/releases/assets/";
        if (!repo.matches("[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+") || !assetUrl.startsWith(prefix)) {
            js("window.__updDone('error'," + JSONObject.quote("bad address") + ")");
            return;
        }
        if (!getPackageManager().canRequestPackageInstalls()) {
            runOnUiThread(() -> startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()))));
            js("window.__updDone('perm','')");
            return;
        }
        new Thread(() -> {
            try {
                downloadAndInstall(token, assetUrl);
                js("window.__updDone('ready','')");
            } catch (Exception e) {
                js("window.__updDone('error'," + JSONObject.quote(String.valueOf(e.getMessage())) + ")");
            }
        }).start();
    }

    private void downloadAndInstall(String token, String assetUrl) throws IOException {
        String k = githubToken().replaceAll("[^\\x21-\\x7E]", "");
        HttpURLConnection c = (HttpURLConnection) new URL(assetUrl).openConnection();
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setRequestProperty("Accept", "application/octet-stream");
        c.setRequestProperty("User-Agent", "yalla-mozakra");
        if (!k.isEmpty()) c.setRequestProperty("Authorization", "Bearer " + k);
        int code = c.getResponseCode();
        if (code >= 300 && code < 400) {
            // the real file lives on another host, which must not get the token
            String loc = c.getHeaderField("Location");
            c.disconnect();
            if (loc == null || !loc.startsWith("https://")) throw new IOException("bad redirect");
            c = (HttpURLConnection) new URL(loc).openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", "yalla-mozakra");
            code = c.getResponseCode();
        }
        if (code != 200) throw new IOException("HTTP " + code);
        long total = c.getContentLengthLong();
        PackageInstaller pi = getPackageManager().getPackageInstaller();
        int id = pi.createSession(new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL));
        try (PackageInstaller.Session s = pi.openSession(id)) {
            try (OutputStream out = s.openWrite("update.apk", 0, total > 0 ? total : -1);
                 InputStream in = c.getInputStream()) {
                byte[] b = new byte[65536];
                long done = 0;
                int last = -1;
                int n;
                while ((n = in.read(b)) > 0) {
                    out.write(b, 0, n);
                    done += n;
                    if (total > 0) {
                        int p = (int) (done * 100 / total);
                        if (p != last && p % 5 == 0) {
                            last = p;
                            js("window.__updProg&&window.__updProg(" + p + ")");
                        }
                    }
                }
                s.fsync(out);
            }
            Intent i = new Intent(this, InstallReceiver.class).setAction("com.study.corner.INSTALLED");
            PendingIntent pend = PendingIntent.getBroadcast(this, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
            s.commit(pend.getIntentSender());
        }
    }

    @JavascriptInterface public void openUrl(String url) {
        if (url == null || !url.startsWith("https://")) return;
        runOnUiThread(() -> startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))));
    }

    @JavascriptInterface public void ytHide() {
        runOnUiThread(() -> {
            if (yt == null || yt.getVisibility() != View.VISIBLE) return;
            if (customView != null) hideCustom();
            yt.evaluateJavascript("document.querySelectorAll('video,audio').forEach(function(v){v.pause()})", null);
            yt.setVisibility(View.GONE);
        });
    }

    @JavascriptInterface public void ytClose() {
        runOnUiThread(() -> {
            if (yt == null) return;
            if (customView != null) hideCustom();
            root.removeView(yt);
            yt.destroy();
            yt = null;
        });
    }
}
