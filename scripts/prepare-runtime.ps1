$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$version = 'b13638'
$expected = 'a95433848762a7c73f20f34df741c4b537e4b4b64b7807c09fd927f0ff731079'
$destination = Join-Path $root 'vendor/llama'
$marker = Join-Path $destination 'runtime-version.txt'
if ((Test-Path -LiteralPath $marker) -and
    ((Get-Content -LiteralPath $marker -Raw).Trim() -eq $version) -and
    (Test-Path -LiteralPath (Join-Path $destination 'llama-server.exe'))) {
    exit 0
}

$tempDirectory = Join-Path ([IO.Path]::GetTempPath()) ('parasoft-runtime-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $tempDirectory | Out-Null
try {
    $archive = Join-Path $tempDirectory 'llama.zip'
    $uri = "https://github.com/ggml-org/llama.cpp/releases/download/$version/llama-$version-bin-win-cpu-x64.zip"
    Invoke-WebRequest -Uri $uri -OutFile $archive
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $expected) {
        throw 'The llama.cpp archive failed checksum verification.'
    }
    $expanded = Join-Path $tempDirectory 'expanded'
    Expand-Archive -LiteralPath $archive -DestinationPath $expanded
    $server = Get-ChildItem -LiteralPath $expanded -Filter 'llama-server.exe' -Recurse | Select-Object -First 1
    if (!$server) { throw 'The llama.cpp archive did not contain llama-server.exe.' }
    New-Item -ItemType Directory -Path $destination -Force | Out-Null
    Copy-Item -LiteralPath $server.FullName -Destination $destination -Force
    Get-ChildItem -LiteralPath $server.DirectoryName -Filter '*.dll' | Copy-Item -Destination $destination -Force
    Invoke-WebRequest -Uri "https://raw.githubusercontent.com/ggml-org/llama.cpp/$version/LICENSE" -OutFile (Join-Path $destination 'LICENSE')
    Set-Content -LiteralPath $marker -Value $version
} finally {
    $resolved = (Resolve-Path -LiteralPath $tempDirectory).Path
    $tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\') + '\'
    if ($resolved.StartsWith($tempRoot, [StringComparison]::OrdinalIgnoreCase) -and
        (Split-Path -Leaf $resolved).StartsWith('parasoft-runtime-')) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
