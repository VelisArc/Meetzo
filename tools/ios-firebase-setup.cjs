#!/usr/bin/env node
/**
 * Installs the iOS Firebase configuration once it is downloaded from the
 * Firebase console (Project settings → Your apps → iOS → GoogleService-Info.plist).
 *
 *   node tools/ios-firebase-setup.cjs "C:\path\to\GoogleService-Info.plist"
 *
 * The script:
 *   1. copies the plist into ios/App/App/
 *   2. reads REVERSED_CLIENT_ID and registers it as a CFBundleURLScheme so the
 *      Google Sign-In callback can re-open the app
 *
 * Native Google/Firebase auth cannot work on iOS until the iOS app is
 * registered in Firebase and this script has been run.
 */
const fs = require("fs");
const path = require("path");

const source = process.argv[2];
const appDir = path.resolve(__dirname, "..", "meetzo-mobile", "ios", "App", "App");
const target = path.join(appDir, "GoogleService-Info.plist");
const infoPlist = path.join(appDir, "Info.plist");

if (!source || !fs.existsSync(source)) {
  console.error("Usage: node tools/ios-firebase-setup.cjs <GoogleService-Info.plist>");
  process.exit(1);
}

const plist = fs.readFileSync(source, "utf8");
const reversedMatch = plist.match(/<key>REVERSED_CLIENT_ID<\/key>\s*<string>([^<]+)<\/string>/);
const appIdMatch = plist.match(/<key>GOOGLE_APP_ID<\/key>\s*<string>([^<]+)<\/string>/);
if (!reversedMatch || !appIdMatch) {
  console.error("That file is not a GoogleService-Info.plist (REVERSED_CLIENT_ID / GOOGLE_APP_ID missing).");
  process.exit(1);
}

fs.copyFileSync(source, target);
console.log("copied ->", path.relative(process.cwd(), target));

let info = fs.readFileSync(infoPlist, "utf8");
if (info.includes(reversedMatch[1])) {
  console.log("URL scheme already present");
} else {
  const block = `\t<key>CFBundleURLTypes</key>
\t<array>
\t\t<dict>
\t\t\t<key>CFBundleTypeRole</key>
\t\t\t<string>Editor</string>
\t\t\t<key>CFBundleURLSchemes</key>
\t\t\t<array>
\t\t\t\t<string>${reversedMatch[1]}</string>
\t\t\t</array>
\t\t</dict>
\t</array>
`;
  info = info.replace("</dict>\n</plist>", block + "</dict>\n</plist>");
  fs.writeFileSync(infoPlist, info);
  console.log("registered URL scheme", reversedMatch[1]);
}

console.log(`
Next steps (macOS + Xcode required):
  1. Open meetzo-mobile/ios/App/App.xcworkspace
  2. Confirm GoogleService-Info.plist is a member of the App target
  3. cd meetzo-mobile/ios/App && pod install
  4. Build and run on a device/simulator
`);
