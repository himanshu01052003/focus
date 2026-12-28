package io.focusroom.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.json.JSONObject;

final class GoogleSignIn {
    private static GoogleSignIn current;
    private final Context appContext;
    private final ServerSocket listener;
    private final String key = UUID.randomUUID().toString();
    private final String root = "/" + key + "/";
    private final String host;
    private final String origin;
    private final long deadline = android.os.SystemClock.elapsedRealtime() + 180000;
    private JSONObject result;

    private GoogleSignIn(Context context) throws IOException {
        appContext = context.getApplicationContext();
        listener = new ServerSocket(0, 8, InetAddress.getByAddress(new byte[]{127, 0, 0, 1}));
        listener.setSoTimeout(1000);
        host = "localhost:" + listener.getLocalPort();
        origin = "http://" + host;
    }

    static synchronized String open(Context context, JSONObject config) throws Exception {
        if (current != null) throw new IllegalStateException("A Google sign-in request is already open.");
        String apiKey = config.getString("apiKey");
        String projectId = config.getString("projectId");
        if (!apiKey.matches("AIza[a-zA-Z0-9_-]{24,}") || !projectId.matches("[a-z][a-z0-9-]{5,29}")) {
            throw new IllegalArgumentException("Focus needs a Firebase configuration for Google sign-in.");
        }
        GoogleSignIn flow = new GoogleSignIn(context);
        current = flow;
        Thread server = new Thread(flow::serve, "Focus Google sign-in");
        server.setDaemon(true);
        server.start();
        try {
            Uri url = Uri.parse(flow.origin + flow.root + "#apiKey=" + apiKey + "&projectId=" + projectId);
            context.startActivity(new Intent(Intent.ACTION_VIEW, url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return flow.key;
        } catch (RuntimeException error) {
            close(flow);
            throw new IllegalStateException("Focus could not open your browser for Google sign-in.");
        }
    }

    static synchronized Object take(String key) throws Exception {
        if (current == null || !current.key.equals(key)) return new JSONObject().put("expired", true);
        JSONObject value = current.result;
        if (value == null) return JSONObject.NULL;
        close(current);
        return value;
    }

    static synchronized boolean cancel(String key) {
        if (current != null && current.key.equals(key)) close(current);
        return true;
    }

    private static synchronized void close(GoogleSignIn flow) {
        if (current == flow) current = null;
        try { flow.listener.close(); }
        catch (IOException ignored) { }
    }

    private void serve() {
        try {
            while (!listener.isClosed() && android.os.SystemClock.elapsedRealtime() < deadline) {
                try (Socket socket = listener.accept()) {
                    socket.setSoTimeout(3000);
                    try { respond(socket); }
                    catch (Exception rejected) { /* Each request is independent. */ }
                } catch (SocketTimeoutException idle) { /* Check the request deadline. */ }
            }
        } catch (IOException closed) { /* Cancellation closes the listener. */ }
        finally { close(this); }
    }

    private void respond(Socket socket) throws Exception {
        DataInputStream input = new DataInputStream(new BufferedInputStream(socket.getInputStream()));
        String[] request = line(input).split(" ");
        if (request.length != 3 || !request[2].equals("HTTP/1.1")) return;
        Map<String, String> headers = new HashMap<>();
        for (int i = 0; i < 40; i++) {
            String header = line(input);
            if (header.isEmpty()) break;
            int colon = header.indexOf(':');
            if (colon < 1 || i == 39) return;
            if (headers.put(header.substring(0, colon).toLowerCase(Locale.ROOT), header.substring(colon + 1).trim()) != null) return;
        }
        if (!host.equals(headers.get("host"))) { send(socket, "403 Forbidden", "text/plain", new byte[0]); return; }
        if (request[0].equals("GET")) {
            boolean page = request[1].equals(root);
            if (page || request[1].equals(root + "google-signin.mjs")) {
                String file = page ? "google-signin.html" : "google-signin.mjs";
                try (InputStream asset = appContext.getAssets().open("ui/" + file)) {
                    ByteArrayOutputStream body = new ByteArrayOutputStream();
                    byte[] buffer = new byte[4096];
                    for (int count; (count = asset.read(buffer)) != -1;) body.write(buffer, 0, count);
                    send(socket, "200 OK", page ? "text/html" : "text/javascript", body.toByteArray());
                }
                return;
            }
        }
        if (!request[0].equals("POST") || !request[1].equals(root + "result")) {
            send(socket, "404 Not Found", "text/plain", new byte[0]); return;
        }
        if (!origin.equals(headers.get("origin")) || !"application/json".equals(headers.get("content-type")) ||
                headers.containsKey("transfer-encoding")) {
            send(socket, "403 Forbidden", "text/plain", new byte[0]); return;
        }
        int length = Integer.parseInt(headers.getOrDefault("content-length", "0"));
        if (length <= 0 || length > 8192) { send(socket, "400 Bad Request", "text/plain", new byte[0]); return; }
        byte[] body = new byte[length];
        input.readFully(body);
        JSONObject submitted = new JSONObject(new String(body, StandardCharsets.UTF_8));
        synchronized (GoogleSignIn.class) {
            if (current != this || result != null) { send(socket, "403 Forbidden", "text/plain", new byte[0]); return; }
            String token = submitted.optString("idToken", "");
            String accessToken = submitted.optString("accessToken", "");
            if (submitted.optBoolean("cancelled", false)) result = new JSONObject().put("cancelled", true);
            else if (token.matches("[a-zA-Z0-9_-]+\\.[a-zA-Z0-9_-]+\\.[a-zA-Z0-9_-]+")) result = new JSONObject().put("idToken", token);
            else if (accessToken.matches("[a-zA-Z0-9_.-]{16,4096}")) result = new JSONObject().put("accessToken", accessToken);
            else { send(socket, "400 Bad Request", "text/plain", new byte[0]); return; }
        }
        send(socket, "200 OK", "text/plain", "OK".getBytes(StandardCharsets.UTF_8));
    }

    private static String line(InputStream input) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        for (int i = 0; i < 4096; i++) {
            int value = input.read();
            if (value == -1) throw new IOException("Incomplete request");
            if (value == '\r' && input.read() == '\n') return bytes.toString("US-ASCII");
            if (value < 32 || value > 126) throw new IOException("Invalid header");
            bytes.write(value);
        }
        throw new IOException("Long header");
    }

    private static void send(Socket socket, String status, String type, byte[] body) throws IOException {
        OutputStream output = socket.getOutputStream();
        output.write(("HTTP/1.1 " + status + "\r\nContent-Type: " + type + "; charset=utf-8\r\n" +
            "Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\n" +
            "Cross-Origin-Opener-Policy: same-origin-allow-popups\r\nConnection: close\r\nContent-Length: " + body.length + "\r\n\r\n")
            .getBytes(StandardCharsets.US_ASCII));
        output.write(body);
        output.flush();
    }
}
