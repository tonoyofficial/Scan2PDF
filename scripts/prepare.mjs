import fs from 'fs';
const cp = (a, b) => { fs.mkdirSync(b.replace(/\/[^/]+$/, ''), { recursive: true }); fs.copyFileSync(a, b); };
cp('node_modules/@techstark/opencv-js/dist/opencv.js', 'www/lib/opencv.js');
cp('node_modules/jspdf/dist/jspdf.umd.min.js', 'www/lib/jspdf.umd.min.js');
for (const s of ['bengali', 'latin'])
  for (const w of [600, 800]) {
    const f = `baloo-da-2-${s}-${w}-normal.woff2`;
    cp(`node_modules/@fontsource/baloo-da-2/files/${f}`, `www/fonts/${f}`);
  }
const mf = 'android/app/src/main/AndroidManifest.xml';
if (fs.existsSync(mf)) {
  let x = fs.readFileSync(mf, 'utf8');
  if (!x.includes('android.permission.CAMERA'))
    x = x.replace('<application', '<uses-permission android:name="android.permission.CAMERA" />\n    <uses-feature android:name="android.hardware.camera" android:required="false" />\n    <application');
  if (!x.includes('screenOrientation'))
    x = x.replace('<activity', '<activity android:screenOrientation="portrait"');
  fs.writeFileSync(mf, x);
  console.log('manifest patched');
}
