package io.focusroom.app;

import android.content.Context;
import java.net.URI;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

final class FirebaseBridge {
    private static final String SESSION = "firebase-v1";
    private static final String DATABASE = "/v1/projects/focus-9a1c3/databases/(default)/documents";

    static boolean handles(String method) { return method.startsWith("firebase."); }

    static Object dispatch(Context context, String method, JSONArray args) throws Exception {
        Vault vault = new Vault(context);
        switch (method) {
            case "firebase.read": return vault.read(SESSION);
            case "firebase.write": {
                String value = args.getString(0);
                if (value.length() > 16384) throw new IllegalArgumentException("Invalid Focus session length.");
                return vault.write(SESSION, value);
            }
            case "firebase.clear": vault.clear(SESSION); return true;
            case "firebase.fetch": return fetch(args.getJSONObject(0));
            case "firebase.google.open": return GoogleSignIn.open(context, args.getJSONObject(0));
            case "firebase.google.take": return GoogleSignIn.take(args.getString(0));
            case "firebase.google.cancel": return GoogleSignIn.cancel(args.getString(0));
            default: throw new IllegalArgumentException("Unknown Firebase operation.");
        }
    }

    private static JSONObject fetch(JSONObject request) throws Exception {
        URI url = URI.create(request.getString("url"));
        String host = url.getHost();
        String path = url.getRawPath();
        String method = request.getString("method");
        if (!"https".equals(url.getScheme()) || url.getPort() != -1 || url.getUserInfo() != null ||
                url.getFragment() != null || host == null || path == null) throw new IllegalArgumentException("Invalid Firebase endpoint.");
        boolean auth = host.equals("identitytoolkit.googleapis.com") && method.equals("POST") &&
            path.matches("/v1/accounts:(signInWithPassword|signInWithIdp|signUp|lookup|sendOobCode)");
        boolean refresh = host.equals("securetoken.googleapis.com") && method.equals("POST") && path.equals("/v1/token");
        String userPath = DATABASE + "/users/";
        boolean firestore = host.equals("firestore.googleapis.com") && url.getRawQuery() == null &&
            ((method.equals("POST") && (path.equals(DATABASE + ":commit") ||
                (path.startsWith(userPath) && path.substring(userPath.length()).matches("[a-zA-Z0-9_.-]{1,128}:runQuery")))) ||
            (method.equals("GET") && path.startsWith(userPath) &&
                path.substring(userPath.length()).matches("[a-zA-Z0-9_.-]{1,128}/changes/[a-zA-Z0-9_.-]{1,101}")));
        if (!(auth || refresh || firestore)) throw new IllegalArgumentException("Unknown Firebase endpoint.");
        if ((auth || refresh) && (url.getRawQuery() == null || !url.getRawQuery().matches("key=AIza[a-zA-Z0-9_-]{24,}"))) {
            throw new IllegalArgumentException("Missing Firebase project configuration.");
        }
        Map<String, String> headers = new HashMap<>();
        headers.put("Accept", "application/json");
        if (firestore) {
            String bearer = request.getJSONObject("headers").getString("Authorization");
            if (!bearer.matches("Bearer [a-zA-Z0-9_.-]{16,4096}")) throw new IllegalArgumentException("Invalid Firebase session.");
            headers.put("Authorization", bearer);
        }
        String body = method.equals("POST") ? request.getString("body") : null;
        if (body != null && body.length() > 1200000) throw new IllegalArgumentException("The Focus change is too large.");
        Http.Reply response = Http.request(url.toString(), method, headers, body,
            refresh ? "application/x-www-form-urlencoded" : "application/json");
        return new JSONObject().put("status", response.status).put("body", response.body);
    }
}
