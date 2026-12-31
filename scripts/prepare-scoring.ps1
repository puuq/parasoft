$ErrorActionPreference = 'Stop'
foreach ($file in (Get-Content -Raw scripts/scoring-files.json | ConvertFrom-Json)) {
  New-Item -ItemType Directory -Path (Split-Path -Parent $file.path) -Force | Out-Null
  if (!(Test-Path -LiteralPath $file.path)) {
    Invoke-WebRequest -Uri $file.url -OutFile $file.path
  }
  if ((Get-FileHash -LiteralPath $file.path -Algorithm SHA256).Hash -ne $file.sha256) {
    throw "Checksum mismatch for $($file.path)"
  }
}
