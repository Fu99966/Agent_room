package com.fubob.agentroom;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Toast;

public class MainActivity extends Activity {
  private LinearLayout connectPane;
  private WebView room;
  private EditText address;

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
    room.setWebViewClient(new WebViewClient());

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
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      url = "http://" + url;
    }
    prefs.edit().putString("roomAddress", url).apply();
    connectPane.setVisibility(View.GONE);
    room.setVisibility(View.VISIBLE);
    room.loadUrl(url);
  }

  @Override
  public void onBackPressed() {
    if (room.getVisibility() == View.VISIBLE) {
      if (room.canGoBack()) {
        room.goBack();
        return;
      }
      room.setVisibility(View.GONE);
      connectPane.setVisibility(View.VISIBLE);
      return;
    }
    super.onBackPressed();
  }
}
