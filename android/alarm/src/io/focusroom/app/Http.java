package io.focusroom.app;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.UnsupportedEncodingException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import org.json.JSONObject;

/* loaded from: classes.dex */
final class Http {
    Http() {
    }

    static final class Reply {
        final String body;
        final Map<String, List<String>> headers;
        final int status;

        Reply(int i, String str, Map<String, List<String>> map) {
            this.status = i;
            this.body = str;
            this.headers = map;
        }

        List<String> header(String str) {
            for (Map.Entry<String, List<String>> entry : this.headers.entrySet()) {
                if (str.equalsIgnoreCase(entry.getKey())) {
                    return entry.getValue();
                }
            }
            return Collections.emptyList();
        }

        JSONObject json() throws Exception {
            return new JSONObject(this.body);
        }

        boolean ok() {
            return this.status >= 200 && this.status < 300;
        }
    }

    static String encode(String str) {
        try {
            return URLEncoder.encode(str, "UTF-8");
        } catch (UnsupportedEncodingException e) {
            throw new AssertionError(e);
        }
    }

    static Reply request(String str, String str2, Map<String, String> map, String str3, String str4) throws Exception {
        URL url = new URL(str);
        if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null) {
            throw new IllegalArgumentException("Use an HTTPS endpoint.");
        }
        HttpURLConnection httpURLConnection = (HttpURLConnection) url.openConnection();
        httpURLConnection.setRequestMethod(str2);
        httpURLConnection.setConnectTimeout(12000);
        httpURLConnection.setReadTimeout(15000);
        httpURLConnection.setInstanceFollowRedirects(false);
        try {
            for (Map.Entry<String, String> entry : map.entrySet()) {
                httpURLConnection.setRequestProperty(entry.getKey(), entry.getValue());
            }
            if (str3 != null) {
                byte[] bytes = str3.getBytes(StandardCharsets.UTF_8);
                httpURLConnection.setDoOutput(true);
                httpURLConnection.setRequestProperty("Content-Type", str4);
                httpURLConnection.setFixedLengthStreamingMode(bytes.length);
                OutputStream outputStream = httpURLConnection.getOutputStream();
                try {
                    outputStream.write(bytes);
                    if (outputStream != null) {
                        outputStream.close();
                    }
                } finally {
                }
            }
            int responseCode = httpURLConnection.getResponseCode();
            return new Reply(responseCode, read(responseCode >= 400 ? httpURLConnection.getErrorStream() : httpURLConnection.getInputStream()), httpURLConnection.getHeaderFields());
        } finally {
            httpURLConnection.disconnect();
        }
    }

    private static String read(InputStream inputStream) throws Exception {
        if (inputStream == null) {
            return "";
        }
        try {
            ByteArrayOutputStream byteArrayOutputStream = new ByteArrayOutputStream();
            try {
                byte[] bArr = new byte[8192];
                while (true) {
                    int i = inputStream.read(bArr);
                    if (i != -1) {
                        if (byteArrayOutputStream.size() + i > 12000000) {
                            throw new IllegalStateException("The response was too large.");
                        }
                        byteArrayOutputStream.write(bArr, 0, i);
                    } else {
                        String str = new String(byteArrayOutputStream.toByteArray(), StandardCharsets.UTF_8);
                        byteArrayOutputStream.close();
                        if (inputStream != null) {
                            inputStream.close();
                        }
                        return str;
                    }
                }
            } finally {
            }
        } catch (Throwable th) {
            if (inputStream != null) {
                try {
                    inputStream.close();
                } catch (Throwable th2) {
                    th.addSuppressed(th2);
                }
            }
            throw th;
        }
    }
}
