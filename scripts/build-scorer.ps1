$ErrorActionPreference = 'Stop'
$env:PYTHONPATH = (Resolve-Path dist/detector-build).Path + ';' + (Resolve-Path dist/detector-libs).Path
python -m PyInstaller --clean --noconfirm --log-level WARN --onedir --name scoring --specpath dist --workpath dist/scorer-work --distpath vendor --collect-binaries onnxruntime scripts/local_scores.py
if ($LASTEXITCODE) { throw 'Scoring helper build failed.' }
foreach ($repo in 'chatgpt-detector-roberta-ONNX','roberta-base-openai-detector-ONNX') {
  Copy-Item -LiteralPath "dist/$repo" -Destination vendor/scoring -Recurse -Force
}
