// 校验全项目版本号是否与 main.go 中的 const Version 保持一致。
// usage: node scripts/check-version.mjs [v0.1.0]
import { readFileSync } from 'node:fs'

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')

const mainGo = read('main.go')
const versionMatch = mainGo.match(/^const Version = "([^"]+)"/m)
if (!versionMatch) {
  console.error('main.go 中未找到 const Version = "..."')
  process.exit(1)
}
const expected = versionMatch[1]

const tagArg = process.argv[2]
if (tagArg && tagArg.replace(/^v/, '') !== expected) {
  console.error(`Tag ${tagArg} 与 main.go 中的版本 ${expected} 不一致`)
  process.exit(1)
}

const checks = [
  ['build/config.yml', /^info:[\s\S]*?^\s*version:\s*"([^"]+)"/m],
  ['build/config.yml', /^ios:[\s\S]*?^\s*version:\s*"([^"]+)"/m],
  ['frontend/package.json', /"version"\s*:\s*"([^"]+)"/],
  ['build/linux/nfpm/nfpm.yaml', /^version:\s*"([^"]+)"/m],
  ['build/darwin/Info.plist', /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/],
  ['build/darwin/Info.plist', /<key>CFBundleVersion<\/key>\s*<string>([^<]+)<\/string>/],
  ['build/darwin/Info.dev.plist', /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/],
  ['build/ios/Info.plist', /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/],
  ['build/ios/Info.plist', /<key>CFBundleVersion<\/key>\s*<string>([^<]+)<\/string>/],
  ['build/ios/Info.dev.plist', /<key>CFBundleVersion<\/key>\s*<string>([^<]+)<\/string>/],
  ['build/android/app/build.gradle', /^\s*versionName\s+"([^"]+)"/m],
  ['build/windows/info.json', /"file_version"\s*:\s*"([^"]+)"/],
  ['build/windows/info.json', /"ProductVersion"\s*:\s*"([^"]+)"/],
  ['build/windows/nsis/wails_tools.nsh', /!define INFO_PRODUCTVERSION "([^"]+)"/],
  ['build/windows/wails.exe.manifest', /<assemblyIdentity[^>]*\bversion="([^"]+)"/],
]

let failed = false
for (const [file, pattern] of checks) {
  const content = read(file)
  const m = content.match(pattern)
  if (!m) {
    console.error(`[FAIL] ${file}: 未匹配到版本号`)
    failed = true
  } else if (m[1] !== expected) {
    console.error(`[FAIL] ${file}: 版本为 ${m[1]}，期望 ${expected}`)
    failed = true
  }
}

const semverMatch = expected.match(/^(\d+)\.(\d+)\.(\d+)$/)
if (semverMatch) {
  const expectedCode = Number(semverMatch[1]) * 10000 + Number(semverMatch[2]) * 100 + Number(semverMatch[3])
  const gradle = read('build/android/app/build.gradle')
  const codeMatch = gradle.match(/^\s*versionCode\s+(\d+)/m)
  if (!codeMatch) {
    console.error('[FAIL] build/android/app/build.gradle: 未匹配到 versionCode')
    failed = true
  } else if (Number(codeMatch[1]) !== expectedCode) {
    console.error(
      `[FAIL] build/android/app/build.gradle: versionCode 为 ${codeMatch[1]}，期望 ${expectedCode}（用于支持 Android 覆盖安装）`
    )
    failed = true
  }
}

if (failed) {
  console.error('\n请同步所有版本号（修改 build/config.yml 后可运行 wails3 task common:update:build-assets）')
  process.exit(1)
}

console.log(`Version check passed: ${expected}`)
