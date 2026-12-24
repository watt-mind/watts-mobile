const fs = require('fs');
const path = require('path');

const RATIONALE_ACTION = 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE';
const ACTIVITY = 'HealthPrivacyActivity';
const ALIAS = 'ViewPermissionUsageActivity';
const PRIVACY_URL = 'https://coachwatts.com/privacy';

/** @param {string} packageName */
function activitySource(packageName) {
  return `package ${packageName}

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * The privacy explanation Health Connect links to from its permission screens.
 * It is a plain activity, because people must be able to read it without signing in.
 */
class ${ACTIVITY} : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val padding = (24 * resources.displayMetrics.density).toInt()

    val content = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(padding, padding, padding, padding)
    }
    content.addView(text("Coach Watts and your health data", 24f))
    content.addView(
      text(
        "Coach Watts only reads the Health Connect data you allow, such as sleep, heart rate, " +
          "heart rate variability, body measurements, steps and workouts. It never writes to Health Connect.",
        16f,
      ),
    )
    content.addView(
      text(
        "The app uses this data to fill in your daily check-in. If you turn on Health Sync, it also uploads the " +
          "data to your Coach Watts account. With your permission, your account data is sent to Google Gemini, " +
          "an AI service run by Google, to write your coaching.",
        16f,
      ),
    )
    content.addView(
      text(
        "You can remove access in Health Connect at any time, and turn off Health Sync or delete your account in " +
          "the Coach Watts settings.",
        16f,
      ),
    )
    content.addView(
      Button(this).apply {
        text = "Read the privacy policy"
        setOnClickListener { openPrivacyPolicy() }
      },
    )

    val scroll = ScrollView(this).apply {
      setBackgroundColor(Color.WHITE)
      fitsSystemWindows = true
      addView(content)
    }
    setContentView(scroll)
    @Suppress("DEPRECATION")
    window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
  }

  private fun text(value: String, size: Float) = TextView(this).apply {
    text = value
    textSize = size
    setTextColor(Color.BLACK)
    setPadding(0, 0, 0, (16 * resources.displayMetrics.density).toInt())
  }

  private fun openPrivacyPolicy() {
    try {
      startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("${PRIVACY_URL}")))
    } catch (_: ActivityNotFoundException) {
      // No browser on this device; the text above still explains the use of the data.
    }
  }
}
`;
}

/** @param {{ [key: string]: any }} filter */
function handlesRationale(filter) {
  return (filter.action ?? []).some((action) => action.$['android:name'] === RATIONALE_ACTION);
}

/**
 * Gives Health Connect's "privacy policy" links their own screen that needs no sign-in:
 * the rationale action up to Android 13, and VIEW_PERMISSION_USAGE from Android 14 on.
 *
 * List it BEFORE react-native-health-connect, whose plugin points the rationale action at
 * the main activity. Mods run in reverse order, so this one can take that filter out again.
 *
 * @param {import('expo/config').ExpoConfig} config
 * @returns {import('expo/config').ExpoConfig}
 */
function withHealthConnectPrivacyScreen(config) {
  const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

  config = withAndroidManifest(config, (cfg) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    const activities = application.activity ?? [];

    for (const activity of activities) {
      activity['intent-filter'] = (activity['intent-filter'] ?? []).filter(
        (filter) => !handlesRationale(filter),
      );
    }

    application.activity = activities.filter(
      (activity) => activity.$['android:name'] !== `.${ACTIVITY}`,
    );
    application.activity.push({
      $: {
        'android:name': `.${ACTIVITY}`,
        'android:exported': 'true',
        'android:theme': '@android:style/Theme.Material.Light.NoActionBar',
      },
      'intent-filter': [{ action: [{ $: { 'android:name': RATIONALE_ACTION } }] }],
    });

    application['activity-alias'] = (application['activity-alias'] ?? []).filter(
      (alias) => alias.$?.['android:name'] !== `.${ALIAS}`,
    );
    application['activity-alias'].push({
      $: {
        'android:name': `.${ALIAS}`,
        'android:exported': 'true',
        'android:targetActivity': `.${ACTIVITY}`,
        'android:permission': 'android.permission.START_VIEW_PERMISSION_USAGE',
      },
      'intent-filter': [
        {
          action: [{ $: { 'android:name': 'android.intent.action.VIEW_PERMISSION_USAGE' } }],
          category: [{ $: { 'android:name': 'android.intent.category.HEALTH_PERMISSIONS' } }],
        },
      ],
    });

    return cfg;
  });

  return withDangerousMod(config, [
    'android',
    (cfg) => {
      const packageName = cfg.android?.package;
      if (!packageName) throw new Error('android.package is missing from the app config');
      const dir = path.join(
        cfg.modRequest.platformProjectRoot,
        'app/src/main/java',
        ...packageName.split('.'),
      );
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${ACTIVITY}.kt`), activitySource(packageName));
      return cfg;
    },
  ]);
}

module.exports = withHealthConnectPrivacyScreen;
