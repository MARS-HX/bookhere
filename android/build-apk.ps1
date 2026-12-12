param([string]$SdkRoot = $env:ANDROID_HOME, [switch]$Standalone)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = Split-Path -Parent $PSScriptRoot
$platform = Get-ChildItem -LiteralPath (Join-Path $SdkRoot 'platforms') -Recurse -Filter 'android.jar' |
    Where-Object FullName -Match 'android-35' | Select-Object -First 1
$buildTools = Get-ChildItem -LiteralPath (Join-Path $SdkRoot 'build-tools/35.0.0') -Recurse -Filter 'aapt2.exe' |
    Select-Object -First 1
if (!$platform -or !$buildTools) { throw 'Android SDK Platform 35 and Build Tools 35.0.0 are required.' }
$toolsDir = $buildTools.DirectoryName
$javac = Join-Path $env:JAVA_HOME 'bin/javac.exe'
$jar = Join-Path $env:JAVA_HOME 'bin/jar.exe'
$keytool = Join-Path $env:JAVA_HOME 'bin/keytool.exe'
$build = Join-Path $PSScriptRoot ('build/' + [guid]::NewGuid().ToString('N'))
$classes = Join-Path $build 'classes'
$dex = Join-Path $build 'dex'
$output = Join-Path $root 'dist/android'
$assets = Join-Path $build 'assets'
$reader = Join-Path $assets 'reader'
$mobile = Join-Path $reader 'mobile'
$shared = Join-Path $mobile 'shared'
$vendor = Join-Path $mobile 'vendor'
$pdf = Join-Path $reader 'pdfjs'
$deps = Join-Path $env:LOCALAPPDATA 'BookHere/android-deps'
New-Item -ItemType Directory -Force -Path $deps | Out-Null
$packages = [ordered]@{
    'sherpa-onnx-1.12.40.aar'='https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.12.40/sherpa-onnx-1.12.40.aar'
    'commons-compress-1.27.1.jar'='https://repo.maven.apache.org/maven2/org/apache/commons/commons-compress/1.27.1/commons-compress-1.27.1.jar'
    'commons-io-2.16.1.jar'='https://repo.maven.apache.org/maven2/commons-io/commons-io/2.16.1/commons-io-2.16.1.jar'
    'commons-lang3-3.16.0.jar'='https://repo.maven.apache.org/maven2/org/apache/commons/commons-lang3/3.16.0/commons-lang3-3.16.0.jar'
    'kotlin-stdlib-1.9.24.jar'='https://repo.maven.apache.org/maven2/org/jetbrains/kotlin/kotlin-stdlib/1.9.24/kotlin-stdlib-1.9.24.jar'
}
foreach ($name in $packages.Keys) {
    $target = Join-Path $deps $name
    if (!(Test-Path -LiteralPath $target)) {
        curl.exe -fLsS --retry 2 $packages[$name] -o "$target.part"
        Move-Item -LiteralPath "$target.part" -Destination $target -Force
    }
}
New-Item -ItemType Directory -Force -Path $build | Out-Null
$sherpa = Join-Path $build 'sherpa.jar'
$runtime = [System.IO.Compression.ZipFile]::OpenRead((Join-Path $deps 'sherpa-onnx-1.12.40.aar'))
try {
    [System.IO.Compression.ZipFileExtensions]::ExtractToFile($runtime.GetEntry('classes.jar'),$sherpa)
    foreach ($entry in $runtime.Entries) {
        if ($entry.FullName -notmatch '^jni/(arm64-v8a|armeabi-v7a|x86_64|x86)/(libonnxruntime|libsherpa-onnx-jni)\.so$') { continue }
        $native = Join-Path $build ($entry.FullName -replace '^jni/','lib/')
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $native) | Out-Null
        [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$native)
    }
} finally { $runtime.Dispose() }
$jars = @($sherpa) + @($packages.Keys | Where-Object { $_.EndsWith('.jar') } | ForEach-Object { Join-Path $deps $_ })
New-Item -ItemType Directory -Force -Path $classes,$dex,$output,$reader,$mobile,$shared,$vendor,$pdf | Out-Null
Copy-Item -Path (Join-Path $root 'public/*') -Destination $reader -Recurse
Copy-Item -Path (Join-Path $PSScriptRoot 'web/*') -Destination $mobile
foreach ($name in 'segments.js','samples.js','tts-chinese.js','tts-providers.js','tts-network.js','tts-limiter.js','tts-fields.js','tts-voices.js') {
    Copy-Item -LiteralPath (Join-Path $root ('lib/' + $name)) -Destination $shared
}
Copy-Item -LiteralPath (Join-Path $root 'node_modules/jszip/dist/jszip.min.js') -Destination $vendor
foreach ($name in 'build','cmaps','standard_fonts','wasm') {
    Copy-Item -LiteralPath (Join-Path $root ('node_modules/pdfjs-dist/' + $name)) -Destination $pdf -Recurse
}
Copy-Item -LiteralPath (Join-Path $root 'node_modules/pdfjs-dist/LICENSE') -Destination (Join-Path $pdf 'LICENSE')

$res = Join-Path $build 'resources.zip'
$unsigned = Join-Path $build 'unsigned.apk'
$aligned = Join-Path $build 'aligned.apk'
$manifestPath = Join-Path $PSScriptRoot 'AndroidManifest.xml'
$apkName = 'BookHere-Android-Test.apk'
$keyName = 'android-test.jks'
if ($Standalone) {
    $manifest = [xml](Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8)
    $ns = 'http://schemas.android.com/apk/res/android'
    $manifest.manifest.SetAttribute('package', 'local.bookhere.mobile.standalone')
    $manifest.manifest.application.SetAttribute('label', $ns, '此书（独立测试版）') | Out-Null
    $manifest.manifest.application.activity.SetAttribute('name', $ns, 'local.bookhere.mobile.MainActivity') | Out-Null
    $manifest.manifest.application.service.SetAttribute('name', $ns, 'local.bookhere.mobile.NarrationService') | Out-Null
    $manifest.manifest.application.provider.SetAttribute('authorities', $ns, 'local.bookhere.mobile.standalone.updates') | Out-Null
    $manifestPath = Join-Path $build 'AndroidManifest.xml'
    $manifest.Save($manifestPath)
    $apkName = 'BookHere-Android-Standalone-Test.apk'
    $keyName = 'android-standalone-test.jks'
}
$apk = Join-Path $output $apkName
& $buildTools.FullName compile --dir (Join-Path $PSScriptRoot 'res') -o $res
& $buildTools.FullName link -o $unsigned --manifest $manifestPath -I $platform.FullName $res
$sources = @(Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'src') -Filter '*.java' | Select-Object -ExpandProperty FullName)
& $javac --release 8 -encoding UTF-8 -classpath (($platform.FullName + ';' + ($jars -join ';'))) -d $classes @sources
$bytecode = @(Get-ChildItem -LiteralPath $classes -Recurse -Filter '*.class' | Select-Object -ExpandProperty FullName)
& (Join-Path $toolsDir 'd8.bat') --lib $platform.FullName --min-api 26 --output $dex @bytecode @jars
# AAPT2 on Windows can put backslashes into nested asset entry names.
& $jar --update --file $unsigned -C $build assets -C $build lib -C $dex classes.dex
& (Join-Path $toolsDir 'zipalign.exe') -f 4 $unsigned $aligned

$keyDir = Join-Path $env:LOCALAPPDATA 'BookHere'
New-Item -ItemType Directory -Force -Path $keyDir | Out-Null
$keystore = Join-Path $keyDir $keyName
if (!(Test-Path -LiteralPath $keystore)) {
    & $keytool -genkeypair -keystore $keystore -storepass android -keypass android -alias bookhere-test -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=BookHere Android Test'
}
& (Join-Path $toolsDir 'apksigner.bat') sign --ks $keystore --ks-pass pass:android --key-pass pass:android --out $apk $aligned
& (Join-Path $toolsDir 'apksigner.bat') verify --verbose $apk
$archive = [System.IO.Compression.ZipFile]::OpenRead($apk)
try {
    foreach ($name in 'classes.dex','lib/arm64-v8a/libsherpa-onnx-jni.so','assets/reader/index.html','assets/reader/mobile/local-api.js','assets/reader/pdfjs/build/pdf.worker.mjs') {
        if ($null -eq $archive.GetEntry($name)) { throw "APK entry missing: $name" }
    }
    if ($archive.Entries.FullName -match '\\') { throw 'APK contains Windows-style entry paths.' }
} finally { $archive.Dispose() }
Get-Item -LiteralPath $apk
