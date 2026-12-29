package com.fubob.agentroom;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Message;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Toast;
import java.util.Locale;

public class MainActivity extends Activity {
  private static final int FILE_CHOOSER = 1;
  private LinearLayout connectPane;
  private WebView room;
  private EditText address;
  private ValueCallback<Uri[]> filePathCallback;
  private Uri roomOrigin;
  private boolean clearHistoryOnLoad;
  private boolean roomReady;
  private int roomSession;
  private int startedSession;

  @SuppressLint("SetJavaScriptEnabled")
  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    setContentView(R.layout.activity_main);
    connectPane = findViewById(R.id.connectPane);
    room = findViewById(R.id.room);
    address = findViewById(R.id.address);
    Button open = findViewById(R.id.open);

    WebSettings settings = room.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setDomStorageEnabled(true);
    settings.setSupportMultipleWindows(true);
    settings.setJavaScriptCanOpenWindowsAutomatically(true);
    CookieManager.getInstance().setAcceptCookie(true);

    room.setWebViewClient(new WebViewClient() {
      @Override
      public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        return !sameRoom(request.getUrl());
      }

      @Override
      public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
        if (clearHistoryOnLoad && url != null && sameRoom(Uri.parse(url))) {
          startedSession = roomSession;
        }
      }

      @Override
      public void onPageFinished(WebView view, String url) {
        if ("about:blank".equals(url)) {
          if (roomOrigin == null) view.clearHistory();
          return;
        }
        // A finish from an earlier load can arrive after leave and reopen.
        // Only the current open may mark the room ready and clear history.
        if (!clearHistoryOnLoad || startedSession != roomSession) return;
        if (url == null || !sameRoom(Uri.parse(url))) return;
        String current = view.getUrl();
        if (current != null && !"about:blank".equals(current) && !sameRoom(Uri.parse(current))) return;
        view.clearHistory();
        clearHistoryOnLoad = false;
        roomReady = true;
      }
    });

    room.setWebChromeClient(new WebChromeClient() {
      @Override
      public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
        new AlertDialog.Builder(MainActivity.this)
          .setMessage(message)
          .setPositiveButton(android.R.string.ok, (dialog, which) -> result.confirm())
          .setOnCancelListener(dialog -> result.cancel())
          .show();
        return true;
      }

      @Override
      public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
        new AlertDialog.Builder(MainActivity.this)
          .setMessage(message)
          .setPositiveButton(android.R.string.ok, (dialog, which) -> result.confirm())
          .setNegativeButton(android.R.string.cancel, (dialog, which) -> result.cancel())
          .setOnCancelListener(dialog -> result.cancel())
          .show();
        return true;
      }

      @Override
      public boolean onJsPrompt(WebView view, String url, String message, String defaultValue, JsPromptResult result) {
        final EditText input = new EditText(MainActivity.this);
        input.setText(defaultValue == null ? "" : defaultValue);
        new AlertDialog.Builder(MainActivity.this)
          .setMessage(message)
          .setView(input)
          .setPositiveButton(android.R.string.ok, (dialog, which) -> result.confirm(input.getText().toString()))
          .setNegativeButton(android.R.string.cancel, (dialog, which) -> result.cancel())
          .setOnCancelListener(dialog -> result.cancel())
          .show();
        return true;
      }

      @Override
      public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> callback, FileChooserParams params) {
        if (filePathCallback != null) filePathCallback.onReceiveValue(null);
        filePathCallback = callback;
        try {
          startActivityForResult(params.createIntent(), FILE_CHOOSER);
        } catch (ActivityNotFoundException err) {
          filePathCallback = null;
          Toast.makeText(MainActivity.this, "无法打开文件选择", Toast.LENGTH_SHORT).show();
          return false;
        }
        return true;
      }

      @Override
      public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
        WebView popup = new WebView(view.getContext());
        popup.setWebViewClient(new WebViewClient() {
          @Override
          public boolean shouldOverrideUrlLoading(WebView popupView, WebResourceRequest request) {
            if (sameRoom(request.getUrl())) view.loadUrl(request.getUrl().toString());
            return true;
          }
        });
        WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
        transport.setWebView(popup);
        resultMsg.sendToTarget();
        return true;
      }
    });

    room.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
      if (!sameRoom(Uri.parse(url))) {
        Toast.makeText(this, "只能下载当前房间的文件", Toast.LENGTH_SHORT).show();
        return;
      }
      try {
        DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
        request.setMimeType(mimeType);
        String cookies = CookieManager.getInstance().getCookie(url);
        if (cookies != null) request.addRequestHeader("cookie", cookies);
        request.addRequestHeader("User-Agent", userAgent);
        request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        String filename = safeDownloadName(URLUtil.guessFileName(url, contentDisposition, mimeType));
        request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename);
        DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        manager.enqueue(request);
        Toast.makeText(this, "正在下载 " + filename, Toast.LENGTH_SHORT).show();
      } catch (Exception err) {
        Toast.makeText(this, "下载失败", Toast.LENGTH_SHORT).show();
      }
    });

    if (Build.VERSION.SDK_INT <= 28
        && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
      requestPermissions(new String[] { Manifest.permission.WRITE_EXTERNAL_STORAGE }, 2);
    }

    SharedPreferences prefs = getSharedPreferences("agent-room", MODE_PRIVATE);
    address.setText(prefs.getString("roomAddress", ""));

    open.setOnClickListener(v -> openRoom(prefs));
  }

  private void openRoom(SharedPreferences prefs) {
    String url = address.getText().toString().trim();
    if (url.isEmpty()) {
      Toast.makeText(this, "请填写房间地址", Toast.LENGTH_SHORT).show();
      return;
    }
    String lower = url.toLowerCase(Locale.US);
    if (!lower.startsWith("http://") && !lower.startsWith("https://")) {
      url = "http://" + url;
    }
    Uri parsed = Uri.parse(url);
    if (!isHttpRoom(parsed)) {
      Toast.makeText(this, "请填写 http 或 https 房间地址", Toast.LENGTH_SHORT).show();
      return;
    }
    room.stopLoading();
    roomOrigin = parsed;
    prefs.edit().putString("roomAddress", url).apply();
    connectPane.setVisibility(View.GONE);
    room.setVisibility(View.VISIBLE);
    roomSession++;
    startedSession = 0;
    roomReady = false;
    clearHistoryOnLoad = true;
    room.loadUrl(url);
  }

  private boolean isHttpRoom(Uri uri) {
    if (uri == null || uri.getHost() == null) return false;
    String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.US);
    return scheme.equals("http") || scheme.equals("https");
  }

  private boolean sameRoom(Uri uri) {
    if (!isHttpRoom(uri) || roomOrigin == null) return false;
    if (!uri.getHost().equalsIgnoreCase(roomOrigin.getHost())) return false;
    String scheme = uri.getScheme().toLowerCase(Locale.US);
    String originScheme = roomOrigin.getScheme() == null ? "" : roomOrigin.getScheme().toLowerCase(Locale.US);
    int port = uri.getPort() != -1 ? uri.getPort() : defaultPort(scheme);
    int originPort = roomOrigin.getPort() != -1 ? roomOrigin.getPort() : defaultPort(originScheme);
    if (port == originPort) return true;
    // A default HTTP room may upgrade to HTTPS on 443, and history can return to HTTP.
    return (originPort == 80 || originPort == 443) && (port == 80 || port == 443);
  }

  private int defaultPort(String scheme) {
    return "https".equals(scheme) ? 443 : 80;
  }

  private String safeDownloadName(String name) {
    if (name == null) return "download";
    String cleaned = name.replace('\\', '/');
    int slash = cleaned.lastIndexOf('/');
    if (slash >= 0) cleaned = cleaned.substring(slash + 1);
    cleaned = cleaned.replace("..", "").trim();
    if (cleaned.isEmpty() || ".".equals(cleaned)) return "download";
    return cleaned;
  }

  @Override
  protected void onActivityResult(int requestCode, int resultCode, Intent data) {
    if (requestCode == FILE_CHOOSER) {
      Uri[] results = null;
      if (resultCode == RESULT_OK) {
        results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
      }
      if (filePathCallback != null) {
        filePathCallback.onReceiveValue(results);
        filePathCallback = null;
      }
      return;
    }
    super.onActivityResult(requestCode, resultCode, data);
  }

  private void leaveRoom() {
    room.stopLoading();
    roomOrigin = null;
    roomSession++;
    startedSession = 0;
    roomReady = false;
    clearHistoryOnLoad = false;
    room.setVisibility(View.GONE);
    connectPane.setVisibility(View.VISIBLE);
    room.loadUrl("about:blank");
    room.clearHistory();
  }

  @Override
  public void onBackPressed() {
    if (room.getVisibility() == View.VISIBLE) {
      // History is cleared only after the new room page finishes. Until then,
      // Back must return to the address form instead of about:blank.
      if (roomReady && room.canGoBack()) {
        room.goBack();
        return;
      }
      leaveRoom();
      return;
    }
    super.onBackPressed();
  }
}
