param(
    [string]$BindAddress = '127.0.0.1',
    [int]$Port = 8765,
    [int]$Threads = 4
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$data = Join-Path $env:LOCALAPPDATA 'BookHere/local-tts'
$model = Join-Path $data 'hexgrad-Kokoro-82M-v1.1-zh'
$englishModel = Join-Path $data 'hexgrad-Kokoro-82M-en'
$venv = Join-Path $data '.official-venv'
$python = Join-Path $venv 'Scripts/python.exe'
$tools = Join-Path $PSScriptRoot 'tools/local-tts'
New-Item -ItemType Directory -Force -Path $data | Out-Null
if (!(Test-Path -LiteralPath $python)) {
    python -m venv $venv
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the Kokoro Python environment.' }
}
$stamp = Join-Path $venv 'bookhere-hexgrad-v1_1-ready'
if (!(Test-Path -LiteralPath $stamp)) {
    & $python -m pip install --index-url https://download.pytorch.org/whl/cpu 'torch==2.8.0+cpu'
    if ($LASTEXITCODE -ne 0) { throw 'Could not install CPU PyTorch.' }
    & $python -m pip install 'kokoro==0.9.4' 'misaki[zh]==0.9.4' 'transformers==4.53.3' 'spacy>=3.8,<3.9' 'lameenc==1.8.2'
    if ($LASTEXITCODE -ne 0) { throw 'Could not install Kokoro dependencies.' }
    & $python -m pip install 'https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl'
    if ($LASTEXITCODE -ne 0) { throw 'Could not install the English pronunciation model.' }
    Set-Content -LiteralPath $stamp -Value '1'
}
$modelFiles = 'config.json','kokoro-v1_1-zh.pth','voices/af_maple.pt','voices/bf_vale.pt'
if ($modelFiles | Where-Object { !(Test-Path -LiteralPath (Join-Path $model $_)) }) {
    $env:HF_HUB_DISABLE_XET = '1'
    & $python -c "from huggingface_hub import snapshot_download; import sys; snapshot_download('hexgrad/Kokoro-82M-v1.1-zh', revision='01e7505bd6a7a2ac4975463114c3a7650a9f7218',allow_patterns=sys.argv[2:],local_dir=sys.argv[1],max_workers=8)" $model @modelFiles
    if ($LASTEXITCODE -ne 0) { throw 'Could not download the official Kokoro model.' }
}
$englishFiles = 'config.json','kokoro-v1_0.pth','voices/am_michael.pt','voices/bm_george.pt',
    'voices/zf_xiaobei.pt','voices/zf_xiaoni.pt','voices/zf_xiaoxiao.pt','voices/zf_xiaoyi.pt',
    'voices/zm_yunjian.pt','voices/zm_yunxi.pt','voices/zm_yunxia.pt','voices/zm_yunyang.pt'
if ($englishFiles | Where-Object { !(Test-Path -LiteralPath (Join-Path $englishModel $_)) }) {
    $env:HF_HUB_DISABLE_XET = '1'
    & $python -c "from huggingface_hub import snapshot_download; import sys; snapshot_download('hexgrad/Kokoro-82M', revision='f3ff3571791e39611d31c381e3a41a3af07b4987',allow_patterns=sys.argv[2:],local_dir=sys.argv[1])" $englishModel @englishFiles
    if ($LASTEXITCODE -ne 0) { throw 'Could not download the selected Kokoro voices.' }
}
& $python -B (Join-Path $tools 'server.py') --engine kokoro-official --model-dir $model --host $BindAddress --port $Port --threads $Threads
