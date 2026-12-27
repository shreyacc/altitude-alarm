/**
 * Debug builds install as a separate app ("Altitude Dev", com.altitudealarm.app.dev), so a
 * development build never replaces the release build on a test phone. Debug builds ring muted,
 * so replacing the release build would silence the alarms set in it.
 */
const fs = require('fs');
const path = require('path');
const { withAppBuildGradle, withDangerousMod } = require('expo/config-plugins');

const MARKER = '// [altitude-alarm] dev variant';
const DEBUG_BUILD_TYPE = /(buildTypes \{\s*\n)(\s*)debug \{\n/;

function withDevVariant(config) {
  config = withAppBuildGradle(config, (c) => {
    const src = c.modResults.contents;
    if (src.includes(MARKER)) return c;
    if (!DEBUG_BUILD_TYPE.test(src)) {
      throw new Error('withDevVariant: could not find the debug build type in app/build.gradle');
    }
    c.modResults.contents = src.replace(
      DEBUG_BUILD_TYPE,
      (match, _head, indent) => `${match}${indent}    ${MARKER}\n${indent}    applicationIdSuffix ".dev"\n`,
    );
    return c;
  });

  return withDangerousMod(config, [
    'android',
    async (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, 'app', 'src', 'debug', 'res', 'values');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, 'strings.xml'),
        '<resources>\n  <string name="app_name">Altitude Dev</string>\n</resources>\n',
      );
      return c;
    },
  ]);
}

module.exports = withDevVariant;
