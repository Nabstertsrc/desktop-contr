import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const webDir = join(here, '..');
const androidDir = join(webDir, 'android');
const releaseDir = join(webDir, 'release');
const isWin = process.platform === 'win32';
const gradlew = isWin ? 'gradlew.bat' : './gradlew';

function run(cmd, cwd = webDir) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { cwd, stdio: 'inherit' });
}

run('npm run build');
if (!existsSync(androidDir)) {
  run('npx cap add android');
}
run('npx cap sync android');

const isRelease = existsSync(join(androidDir, 'keystore.properties'));
const task = isRelease ? 'assembleRelease' : 'assembleDebug';
run(`${gradlew} ${task}`, androidDir);

const apkSrc = isRelease
  ? join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk')
  : join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');

if (!existsSync(apkSrc)) {
  throw new Error(`Expected APK not found at ${apkSrc}`);
}

mkdirSync(releaseDir, { recursive: true });
const apkDst = join(releaseDir, 'Desktop-Control.apk');
copyFileSync(apkSrc, apkDst);
console.log(`\n[apk] built: ${apkDst}`);
