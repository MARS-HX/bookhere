param(
    [string]$BindAddress = '127.0.0.1',
    [int]$Port = 8767,
    [int]$Threads = 4
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$base = Join-Path $env:LOCALAPPDATA 'BookHere/hojo'
$source = Join-Path $base 'source'
$models = Join-Path $base 'models'
$python = Join-Path $base '.venv/Scripts/python.exe'
$revision = '3b89b2391dfd3b03438e4fe6bc7d72c0f8b4f989'
$modelRevision = 'd9c02af95496b6363b44944326d71491ab8905b0'
$toolDir = Join-Path $PSScriptRoot 'tools/local-tts'
New-Item -ItemType Directory -Force -Path $base,$models | Out-Null

if (!(Test-Path -LiteralPath (Join-Path $source '.git'))) {
    git init $source
    git -C $source fetch --depth 1 https://github.com/HojoAI/Hojo-TTS-Light.git $revision
    if ($LASTEXITCODE -ne 0) { throw 'Could not retrieve Hojo source.' }
    git -C $source checkout --detach FETCH_HEAD
}
if ((git -C $source rev-parse HEAD) -ne $revision) { throw 'Hojo source revision does not match.' }

foreach ($name in 'Hojo-TTS-Light-decoder.onnx','Hojo-TTS-Light-encoder.onnx','Hojo-TTS-Light-llm.onnx',
    'Hojo-TTS-Light-speaker.onnx','Hojo-TTS-Light-voice.npz','config.json','tokenizer.json','tokenizer_config.json') {
    $target = Join-Path $models $name
    if (Test-Path -LiteralPath $target) { continue }
    curl.exe -fLsS --retry 2 "https://huggingface.co/HojoAI/Hojo-TTS-Light/resolve/$modelRevision/$name" -o "$target.part"
    if ($LASTEXITCODE -ne 0) { throw "Model download failed for $name." }
    Move-Item -LiteralPath "$target.part" -Destination $target -Force
}

if (!(Test-Path -LiteralPath $python)) {
    python -m venv (Join-Path $base '.venv')
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the Hojo Python environment.' }
}
$stamp = Join-Path $base '.bookhere-hojo-v1-ready'
if (!(Test-Path -LiteralPath $stamp)) {
    & $python -m pip install -r (Join-Path $toolDir 'hojo-requirements.txt')
    if ($LASTEXITCODE -ne 0) { throw 'Could not install Hojo dependencies.' }
    New-Item -ItemType File -Path $stamp -Force | Out-Null
}
& $python -B (Join-Path $toolDir 'server.py') --model-dir $base --host $BindAddress --port $Port --threads $Threads
