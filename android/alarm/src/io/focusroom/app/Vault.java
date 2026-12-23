package io.focusroom.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.InvalidAlgorithmParameterException;
import java.security.InvalidKeyException;
import java.security.Key;
import java.security.KeyStore;
import java.security.NoSuchAlgorithmException;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.NoSuchPaddingException;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/* loaded from: classes.dex */
final class Vault {
    private static final String ALIAS = "focus-connection-key";
    private final SharedPreferences settings;

    Vault(Context context) {
        this.settings = context.getSharedPreferences("focus_secrets", 0);
    }

    private SecretKey key() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        Key key = keyStore.getKey(ALIAS, null);
        if (key instanceof SecretKey) {
            return (SecretKey) key;
        }
        KeyGenerator keyGenerator = KeyGenerator.getInstance("AES", "AndroidKeyStore");
        keyGenerator.init(new KeyGenParameterSpec.Builder(ALIAS, 3).setBlockModes("GCM").setEncryptionPaddings("NoPadding").build());
        return keyGenerator.generateKey();
    }

    boolean available() {
        try {
            return key() != null;
        } catch (Exception e) {
            return false;
        }
    }

    String read(String str) throws NoSuchPaddingException, NoSuchAlgorithmException, InvalidKeyException, InvalidAlgorithmParameterException {
        String string = this.settings.getString(str, "");
        if (string.isEmpty()) {
            return "";
        }
        try {
            String[] strArrSplit = string.split(":", 2);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(2, key(), new GCMParameterSpec(128, Base64.decode(strArrSplit[0], 0)));
            cipher.updateAAD(str.getBytes(StandardCharsets.UTF_8));
            return new String(cipher.doFinal(Base64.decode(strArrSplit[1], 0)), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return "";
        }
    }

    boolean write(String str, String str2) throws NoSuchPaddingException, NoSuchAlgorithmException, InvalidKeyException {
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(1, key());
            cipher.updateAAD(str.getBytes(StandardCharsets.UTF_8));
            return this.settings.edit().putString(str, Base64.encodeToString(cipher.getIV(), 2) + ":" + Base64.encodeToString(cipher.doFinal(str2.getBytes(StandardCharsets.UTF_8)), 2)).commit();
        } catch (Exception e) {
            return false;
        }
    }

    void clear(String str) {
        this.settings.edit().remove(str).commit();
    }
}
