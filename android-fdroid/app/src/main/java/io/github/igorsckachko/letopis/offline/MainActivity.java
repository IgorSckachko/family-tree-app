package io.github.igorsckachko.letopis.offline;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Приложение целиком: страница из APK в WebView и то, чего WebView сам не умеет —
 * выбор файла и камера, сохранение файлов, печать и кнопка «Назад».
 */
public class MainActivity extends Activity {
    // выдуманный https-адрес: файлы берутся из APK, сеть не используется
    private static final String HOST = "app.letopis.invalid";
    private static final int PICK = 1, SHOOT = 2, SAVE = 3;

    private WebView web;
    private ValueCallback<Uri[]> picking;
    private OutputStream chunks;
    private boolean writeFailed;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFFF7F6F1);
        root.addView(web);
        // не залезать под строку состояния, кнопки навигации и клавиатуру
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                view.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            }
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().getInsetsController().setSystemBarsAppearance(
                android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS,
                android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
        }

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setUseWideViewPort(true);
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        web.addJavascriptInterface(new Bridge(), "Native");
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Picker());
        if (state == null || web.restoreState(state) == null) web.loadUrl("https://" + HOST + "/index.html");
    }

    @Override protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    // «Назад» сначала закрывает открытое окно внутри приложения
    @Override public void onBackPressed() {
        web.evaluateJavascript("typeof closeTop === 'function' && closeTop()", closed -> {
            if (!"true".equals(closed)) finish();
        });
    }

    private class Pages extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!HOST.equals(url.getHost())) return null;
            String path = url.getPath() == null || url.getPath().equals("/") ? "index.html" : url.getPath().substring(1);
            try {
                String type = path.endsWith(".html") ? "text/html" : path.endsWith(".js") ? "text/javascript"
                    : path.endsWith(".css") ? "text/css" : path.endsWith(".json") ? "application/json"
                    : path.endsWith(".webp") ? "image/webp" : path.endsWith(".png") ? "image/png" : "application/octet-stream";
                return new WebResourceResponse(type, "utf-8", getAssets().open(path));
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, new ByteArrayInputStream(new byte[0]));
            }
        }

        // внешние ссылки открывает браузер
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (HOST.equals(request.getUrl().getHost())) return false;
            open(new Intent(Intent.ACTION_VIEW, request.getUrl()));
            return true;
        }
    }

    private boolean open(Intent intent) {
        try { startActivity(intent); return true; }
        catch (ActivityNotFoundException e) { toast("Нет подходящего приложения"); return false; }
    }

    private void toast(String text) { Toast.makeText(this, text, Toast.LENGTH_LONG).show(); }

    private class Picker extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (picking != null) picking.onReceiveValue(null);
            picking = callback;
            Intent intent;
            int request = PICK;
            if (params.isCaptureEnabled()) {
                PhotoProvider.photo(MainActivity.this).delete();
                Uri target = Uri.parse("content://" + getPackageName() + ".camera/photo.jpg");
                intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, target);
                intent.setClipData(ClipData.newRawUri("photo", target));
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                request = SHOOT;
            } else {
                String accept = String.join(",", params.getAcceptTypes());
                boolean images = accept.startsWith("image/") && !accept.contains("pdf");
                intent = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(images ? "image/*" : "*/*")
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                if (accept.contains("pdf")) intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "image/*", "application/pdf" });
            }
            try { startActivityForResult(intent, request); }
            catch (ActivityNotFoundException e) {
                picking = null;
                toast("Нет подходящего приложения");
                return false;
            }
            return true;
        }
    }

    /** Вызывается из страницы: сохранение файла частями и печать. */
    private class Bridge {
        private File temp() { return new File(getCacheDir(), "export"); }

        @JavascriptInterface public void fileStart() {
            try { chunks = new FileOutputStream(temp()); writeFailed = false; }
            catch (IOException e) { writeFailed = true; }
        }

        @JavascriptInterface public void fileChunk(String base64) {
            try { if (!writeFailed) chunks.write(Base64.decode(base64, Base64.DEFAULT)); }
            catch (IOException e) { writeFailed = true; }
        }

        @JavascriptInterface public void fileDone(String name, String type) {
            try { if (chunks != null) chunks.close(); }
            catch (IOException e) { writeFailed = true; }
            runOnUiThread(() -> {
                if (writeFailed) { saved(false); return; }
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(type == null || type.isEmpty() ? "application/octet-stream" : type.split(";")[0])
                    .putExtra(Intent.EXTRA_TITLE, name);
                try { startActivityForResult(intent, SAVE); }
                catch (ActivityNotFoundException e) { toast("Нет приложения для сохранения файлов"); saved(false); }
            });
        }

        @JavascriptInterface public void print() {
            runOnUiThread(() -> {
                PrintManager manager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                manager.print("Семейная летопись", web.createPrintDocumentAdapter("Семейная летопись"), new PrintAttributes.Builder().build());
            });
        }
    }

    // сообщает странице, сохранён ли файл
    private void saved(boolean ok) {
        web.evaluateJavascript("window.fileSaved && window.fileSaved(" + ok + ")", null);
    }

    private boolean copy(File from, Uri to) {
        try (InputStream in = new FileInputStream(from); OutputStream out = getContentResolver().openOutputStream(to, "wt")) {
            byte[] buffer = new byte[65536];
            for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
            return true;
        } catch (IOException | RuntimeException e) { return false; }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        if (request == SAVE) {
            File temp = new File(getCacheDir(), "export");
            boolean ok = result == RESULT_OK && data != null && data.getData() != null && copy(temp, data.getData());
            if (result == RESULT_OK && !ok) toast("Не получилось сохранить файл");
            temp.delete();
            saved(ok);
            return;
        }
        if (picking == null) return;
        Uri[] files = null;
        if (result == RESULT_OK && request == SHOOT && PhotoProvider.photo(this).length() > 0) {
            files = new Uri[] { Uri.parse("content://" + getPackageName() + ".camera/photo.jpg") };
        } else if (result == RESULT_OK && request == PICK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) {
                files = new Uri[clip.getItemCount()];
                for (int i = 0; i < files.length; i++) files[i] = clip.getItemAt(i).getUri();
            } else if (data.getData() != null) files = new Uri[] { data.getData() };
        }
        picking.onReceiveValue(files);
        picking = null;
    }
}
