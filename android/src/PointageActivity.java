package ma.pointage.pro.q;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Locale;
import org.json.JSONObject;

public final class PointageActivity extends Activity {
    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final String ASSET_PREFIX = "/assets/";
    private static final int SAVE_DOCUMENT = 31;
    private static final int OPEN_BACKUP = 32;
    private static final int OPEN_CATALOG = 33;
    private static final int WRITE_DOWNLOADS = 34;
    private static final int BASE64_LIMIT = 32 * 1024 * 1024;
    private static final int BACKUP_LIMIT = 8 * 1024 * 1024;
    private WebView web;
    private byte[] exportBytes;
    private String pendingImageName;
    private byte[] pendingImageBytes;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xff101317);
        setContentView(web);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new AppClient());
        web.addJavascriptInterface(new DocumentExport(), "PointageAndroid");
        if (state == null || web.restoreState(state) == null) {
            web.loadUrl("https://" + ASSET_HOST + ASSET_PREFIX + "index.html");
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        web.saveState(state);
        super.onSaveInstanceState(state);
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("typeof dismissAppOverlay === 'function' && dismissAppOverlay()", result -> {
            if ("true".equals(result)) return;
            if (web.canGoBack()) web.goBack();
            else finish();
        });
    }

    private boolean appAsset(Uri uri) {
        return "https".equals(uri.getScheme()) && ASSET_HOST.equals(uri.getHost())
            && uri.getPath() != null && uri.getPath().startsWith(ASSET_PREFIX);
    }

    private final class AppClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!appAsset(uri)) return null;
            String name = uri.getPath().substring(ASSET_PREFIX.length());
            String mime = mimeType(name);
            try {
                if (!name.matches("[a-zA-Z0-9._/-]+") || name.contains("..")) throw new IOException();
                return new WebResourceResponse(mime, mime.startsWith("text/") || name.endsWith(".js") ? "UTF-8" : null,
                    getAssets().open(name));
            } catch (IOException exception) {
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null,
                    new ByteArrayInputStream(new byte[0]));
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (appAsset(uri) || (!request.isForMainFrame() && "about:blank".equals(uri.toString()))) return false;
            if (request.isForMainFrame() && "https".equals(uri.getScheme())) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
                catch (ActivityNotFoundException ignored) { notifyUser("Aucun navigateur disponible."); }
            }
            return true;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            // Android 6 uses this callback for navigation.
            return !appAsset(Uri.parse(url)) && !"about:blank".equals(url);
        }
    }

    private static String mimeType(String name) {
        String lower = name.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".js")) return "application/javascript";
        if (lower.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    private final class DocumentExport {
        @JavascriptInterface
        public void setAmoled(boolean enabled) {
            runOnUiThread(() -> {
                int color = enabled ? 0xff000000 : 0xff101317;
                getWindow().setStatusBarColor(color);
                getWindow().setNavigationBarColor(color);
                web.setBackgroundColor(color);
            });
        }

        @JavascriptInterface
        public void saveFile(String filename, String mime, String encoded) {
            if (encoded == null || encoded.length() > BASE64_LIMIT
                    || filename == null || !filename.matches("[a-zA-Z0-9_.-]{1,100}")
                    || !("application/pdf".equals(mime) || "image/png".equals(mime) || "application/json".equals(mime))) {
                runOnUiThread(() -> notifyUser("Export invalide ou trop volumineux."));
                return;
            }
            final byte[] bytes;
            try { bytes = Base64.decode(encoded, Base64.DEFAULT); }
            catch (IllegalArgumentException error) { return; }
            runOnUiThread(() -> {
                if ("image/png".equals(mime)) startImageDownload(filename, bytes);
                else startExport(filename, mime, bytes);
            });
        }

        private boolean validMessage(String message) {
            if (message != null && !message.trim().isEmpty() && message.length() <= 60000) return true;
            runOnUiThread(() -> notifyUser("Message vide ou trop long."));
            return false;
        }

        @JavascriptInterface
        public void copyText(String message) {
            if (!validMessage(message)) return;
            runOnUiThread(() -> {
                ClipboardManager clipboard = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                clipboard.setPrimaryClip(ClipData.newPlainText("Bon de voyage", message));
                if (Build.VERSION.SDK_INT < 33) notifyUser("Message copié.");
            });
        }

        @JavascriptInterface
        public void shareText(String message) {
            if (!validMessage(message)) return;
            runOnUiThread(() -> {
                Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, message);
                try { startActivity(Intent.createChooser(send, "Partager le bon")); }
                catch (ActivityNotFoundException error) { notifyUser("Utilisez Copier pour partager le texte."); }
            });
        }

        @JavascriptInterface
        public void openBackup() {
            openFile(OPEN_BACKUP);
        }

        @JavascriptInterface
        public void openCatalog() {
            openFile(OPEN_CATALOG);
        }

        private void openFile(int request) {
            runOnUiThread(() -> {
                Intent chooser = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*")
                    .addCategory(Intent.CATEGORY_OPENABLE);
                try { startActivityForResult(chooser, request); }
                catch (ActivityNotFoundException error) { notifyUser("Le sélecteur de fichiers est indisponible."); }
            });
        }
    }

    private void startImageDownload(String filename, byte[] bytes) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            if (pendingImageBytes != null) return;
            pendingImageName = filename;
            pendingImageBytes = bytes;
            requestPermissions(new String[] { Manifest.permission.WRITE_EXTERNAL_STORAGE }, WRITE_DOWNLOADS);
            return;
        }
        new Thread(() -> {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) writeImageToDownloads(filename, bytes);
                else writeLegacyImageToDownloads(filename, bytes);
                runOnUiThread(() -> notifyUser("Image enregistrée dans Téléchargements."));
            } catch (IOException | RuntimeException error) {
                runOnUiThread(() -> notifyUser("Impossible d’enregistrer l’image dans Téléchargements."));
            }
        }).start();
    }

    private void writeImageToDownloads(String filename, byte[] bytes) throws IOException {
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
        values.put(MediaStore.MediaColumns.MIME_TYPE, "image/png");
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri item = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (item == null) throw new IOException("Downloads insert failed");
        boolean published = false;
        try {
            try (OutputStream output = getContentResolver().openOutputStream(item, "w")) {
                if (output == null) throw new IOException("Downloads output unavailable");
                output.write(bytes);
            }
            values.clear();
            values.put(MediaStore.MediaColumns.IS_PENDING, 0);
            if (getContentResolver().update(item, values, null, null) != 1) {
                throw new IOException("Downloads publication failed");
            }
            published = true;
        } finally {
            if (!published) getContentResolver().delete(item, null, null);
        }
    }

    private void writeLegacyImageToDownloads(String filename, byte[] bytes) throws IOException {
        File downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        if (!downloads.isDirectory() && !downloads.mkdirs() && !downloads.isDirectory()) {
            throw new IOException("Downloads directory unavailable");
        }
        File image = new File(downloads, filename);
        if (!image.createNewFile()) {
            image = File.createTempFile(filename.replaceFirst("\\.png$", "") + "-", ".png", downloads);
        }
        try (OutputStream output = new FileOutputStream(image)) {
            output.write(bytes);
        } catch (IOException | RuntimeException error) {
            image.delete();
            throw error;
        }
        MediaScannerConnection.scanFile(this, new String[] { image.getAbsolutePath() }, new String[] { "image/png" }, null);
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(request, permissions, grantResults);
        if (request != WRITE_DOWNLOADS) return;
        String name = pendingImageName;
        byte[] bytes = pendingImageBytes;
        pendingImageName = null;
        pendingImageBytes = null;
        if (bytes == null) return;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) startImageDownload(name, bytes);
        else notifyUser("Autorisez le stockage pour enregistrer l’image dans Téléchargements.");
    }

    private void startExport(String filename, String mime, byte[] bytes) {
        if (exportBytes != null) {
            notifyUser("Un export est déjà en cours.");
            return;
        }
        exportBytes = bytes;
        Intent chooser = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        chooser.setType(mime).addCategory(Intent.CATEGORY_OPENABLE)
            .putExtra(Intent.EXTRA_TITLE, filename);
        try { startActivityForResult(chooser, SAVE_DOCUMENT); }
        catch (ActivityNotFoundException error) {
            exportBytes = null;
            notifyUser("L’emplacement de sauvegarde est indisponible.");
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == OPEN_BACKUP || request == OPEN_CATALOG) {
            if (result == RESULT_OK && data != null && data.getData() != null) {
                readFile(data.getData(), request == OPEN_CATALOG);
            }
            return;
        }
        if (request != SAVE_DOCUMENT) return;
        byte[] bytes = exportBytes;
        exportBytes = null;
        if (result != RESULT_OK || data == null || data.getData() == null || bytes == null) return;
        Uri destination = data.getData();
        new Thread(() -> {
            try (OutputStream output = getContentResolver().openOutputStream(destination, "w")) {
                if (output == null) throw new IOException();
                output.write(bytes);
                runOnUiThread(() -> notifyUser("Fichier enregistré."));
            } catch (IOException | SecurityException error) {
                runOnUiThread(() -> notifyUser("Impossible d’enregistrer le fichier."));
            }
        }).start();
    }

    private void readFile(Uri source, boolean catalog) {
        new Thread(() -> {
            try (InputStream input = getContentResolver().openInputStream(source);
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                if (input == null) throw new IOException();
                byte[] buffer = new byte[8192];
                for (int read; (read = input.read(buffer)) != -1;) {
                    if (output.size() + read > BACKUP_LIMIT) {
                        runOnUiThread(() -> notifyUser("La sauvegarde dépasse 8 Mo."));
                        return;
                    }
                    output.write(buffer, 0, read);
                }
                String encoded = Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP);
                runOnUiThread(() -> web.evaluateJavascript(
                    "importPointageFile(" + JSONObject.quote(encoded) + "," + catalog + ")", null));
            } catch (IOException | SecurityException error) {
                runOnUiThread(() -> notifyUser("Impossible de lire le fichier."));
            }
        }).start();
    }

    private void notifyUser(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }
}
