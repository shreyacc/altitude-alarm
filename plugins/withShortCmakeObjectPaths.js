/**
 * The app's C++ build compiles React Native codegen for libraries such as
 * react-native-safe-area-context. Their object files get paths that embed the full project path,
 * over 360 characters here. The Android Gradle Plugin passes CMAKE_OBJECT_PATH_MAX=1024, so CMake
 * keeps those paths whole, and the SDK's ninja (1.10) can't create files with paths over 260
 * characters on Windows. A limit of 250 makes CMake shorten long object paths with a hash. Short
 * paths, such as on the Linux build servers, are left as they are.
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = '// [altitude-alarm] short CMake object paths';
const DEFAULT_CONFIG = /(\n(\s*)defaultConfig \{\n)/;

function withShortCmakeObjectPaths(config) {
  return withAppBuildGradle(config, (c) => {
    const src = c.modResults.contents;
    if (src.includes(MARKER)) return c;
    if (!DEFAULT_CONFIG.test(src)) {
      throw new Error('withShortCmakeObjectPaths: could not find defaultConfig in app/build.gradle');
    }
    c.modResults.contents = src.replace(DEFAULT_CONFIG, (match, _head, indent) => {
      const i = `${indent}    `;
      return (
        `${match}${i}${MARKER}\n` +
        `${i}externalNativeBuild {\n` +
        `${i}    cmake {\n` +
        `${i}        arguments "-DCMAKE_OBJECT_PATH_MAX=250"\n` +
        `${i}    }\n` +
        `${i}}\n`
      );
    });
    return c;
  });
}

module.exports = withShortCmakeObjectPaths;
