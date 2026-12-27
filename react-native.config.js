/**
 * npm installs react-native-reanimated, react-native-worklets and react-native-gesture-handler
 * because expo-router's drawer layout depends on them. The app uses neither a drawer nor these
 * libraries, so they are not linked into the Android app. Their C++ builds also fail on Windows
 * when the project path is long.
 * Remove an entry below if the app starts using that library.
 */
module.exports = {
  dependencies: {
    'react-native-reanimated': { platforms: { android: null } },
    'react-native-worklets': { platforms: { android: null } },
    'react-native-gesture-handler': { platforms: { android: null } },
  },
};
