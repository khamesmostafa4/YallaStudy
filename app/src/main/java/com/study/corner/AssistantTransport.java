package com.study.corner;

import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;
import org.json.JSONObject;

/** A bounded, cancellable native bridge. Keys never enter JavaScript or backups. */
final class AssistantTransport implements AutoCloseable {
    interface Listener {
        void chunk(String id, String json);
        void done(String id, int status, String text);
    }
    private static final int MAX_REQUEST = 18_000_000;
    private static final int MAX_RESPONSE = 8_000_000;
    private final ExecutorService executor = new ThreadPoolExecutor(2, 2, 0, TimeUnit.MILLISECONDS,
        new ArrayBlockingQueue<>(4), new ThreadPoolExecutor.AbortPolicy());
    private final ConcurrentHashMap<String, Work> calls = new ConcurrentHashMap<>();
    private volatile boolean closed;
    private final MainActivity activity;
    private final Listener listener;
    private static final class Work {
        volatile boolean cancelled;
        volatile HttpURLConnection connection;
        volatile Future<?> future;
        void cancel() {
            cancelled = true;
            HttpURLConnection c = connection;
            if (c != null) c.disconnect();
            Future<?> f = future;
            if (f != null) f.cancel(true);
        }
    }
    AssistantTransport(MainActivity activity, Listener listener) {
        this.activity = activity; this.listener = listener;
    }
    void request(String provider, String model, String body, String id, boolean stream) {
        submit(provider,model,body,id,stream,false);
    }
    void models(String provider,String id) { submit(provider,"","",id,false,true); }
    private void submit(String provider,String model,String body,String id,boolean stream,boolean models) {
        if (closed || id == null || !id.matches("[A-Za-z0-9_-]{1,100}")) return;
        Work w = new Work();
        if (calls.putIfAbsent(id, w) != null) return;
        try {
            w.future = executor.submit(() -> run(w, provider, model, body, id, stream, models));
        } catch (RejectedExecutionException e) {
            calls.remove(id, w);
            listener.done(id, 429, "{\"error\":{\"message\":\"Local request queue is full.\"}}");
        }
    }
    void cancel(String id) {
        Work w = calls.remove(id);
        if (w != null) w.cancel();
    }
    private void run(Work w, String provider, String model, String body, String id, boolean stream, boolean models) {
        int status = 0;
        String response = "";
        try {
            if (w.cancelled) return;
            String endpoint;
            if ("gemini".equals(provider)) {
                if (!models && (model == null || !model.matches("[A-Za-z0-9._-]{1,100}"))) throw new IOException("Invalid model");
                endpoint = models ? "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000" : "https://generativelanguage.googleapis.com/v1beta/models/" + model
                    + (stream ? ":streamGenerateContent?alt=sse" : ":generateContent");
            } else if ("openai".equals(provider)) {
                endpoint = models ? "https://api.openai.com/v1/models" : model != null && model.matches("(?i)^gpt-6([.\\-].*)?$") ? "https://api.openai.com/v1/responses" : "https://api.openai.com/v1/chat/completions";
            } else throw new IOException("Invalid provider");
            String key = CredentialVault.get(activity, provider).replaceAll("[^\\x21-\\x7E]", "");
            if (key.isEmpty()) { status = 401; response = "{\"error\":{\"message\":\"Missing API key\"}}"; return; }
            if (body == null || body.length() > MAX_REQUEST) { status = 413; return; }
            byte[] data = body.getBytes(StandardCharsets.UTF_8);
            if (data.length > MAX_REQUEST) { status = 413; return; }
            HttpURLConnection c = (HttpURLConnection) new URL(endpoint).openConnection();
            w.connection = c;
            if (w.cancelled) return;
            c.setInstanceFollowRedirects(false);
            c.setRequestMethod(models ? "GET" : "POST");
            c.setDoOutput(!models);
            c.setConnectTimeout(15000);
            c.setReadTimeout(90000);
            if (!models) c.setFixedLengthStreamingMode(data.length);
            c.setRequestProperty("Content-Type", "application/json");
            if (stream) c.setRequestProperty("Accept", "text/event-stream");
            if ("gemini".equals(provider)) c.setRequestProperty("x-goog-api-key", key);
            else c.setRequestProperty("Authorization", "Bearer " + key);
            if (!models) { try (OutputStream out = c.getOutputStream()) { out.write(data); } }
            status = c.getResponseCode();
            try (InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream()) {
                if (in != null) {
                    if (stream && status == 200 && c.getContentType() != null && c.getContentType().contains("text/event-stream")) {
                        readSse(w, in, id);
                        response = "{}";
                    } else response = readBody(w, in);
                }
            }
        } catch (Exception e) {
            if (!w.cancelled) {
                status = 0;
                // Do not echo URL, credentials, or provider internals into the UI.
                response = "connection";
            }
        } finally {
            if (w.connection != null) w.connection.disconnect();
            if (calls.remove(id, w) && !w.cancelled && !closed) listener.done(id, status, response);
        }
    }
    private static String readBody(Work w, InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] b = new byte[8192];
        int n;
        while (!w.cancelled && (n = in.read(b)) != -1) {
            if (out.size() + n > MAX_RESPONSE) throw new IOException("Response limit");
            out.write(b,0,n);
        }
        return out.toString("UTF-8");
    }
    private void readSse(Work w, InputStream in, String id) throws IOException {
        BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
        String line;
        StringBuilder event = new StringBuilder();
        int size = 0;
        while (!w.cancelled && (line = reader.readLine()) != null) {
            size += line.length();
            if (size > MAX_RESPONSE) throw new IOException("Response limit");
            if (line.isEmpty()) {
                if (!emit(w,id,event)) return;
                event.setLength(0);
            } else if (line.startsWith("data:")) {
                if (event.length() > 0) event.append('\n');
                event.append(line.substring(5).trim());
            }
        }
        if (event.length() > 0) emit(w,id,event);
    }
    private boolean emit(Work w,String id,StringBuilder event) throws IOException {
        String data = event.toString();
        if (data.isEmpty() || w.cancelled) return !w.cancelled;
        if ("[DONE]".equals(data)) return false;
        try { new JSONObject(data); } catch (Exception e) { throw new IOException("Malformed stream"); }
        listener.chunk(id,data);
        return true;
    }
    @Override public void close() {
        closed = true;
        for (String id : calls.keySet()) cancel(id);
        executor.shutdownNow();
    }
}
