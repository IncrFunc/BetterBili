param(
    [ValidateSet('Debug', 'Release')]
    [string]$Configuration = 'Release',
    [switch]$SkipResourceGeneration
)

$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    $root = Split-Path -Parent $PSScriptRoot
    $gpp = (Get-Command g++ -ErrorAction Stop).Source
    $windres = (Get-Command windres -ErrorAction Stop).Source
    $node = (Get-Command node -ErrorAction Stop).Source
    $deps = Join-Path $PSScriptRoot 'build-deps'
    $obj = Join-Path $deps 'obj'
    $bin = Join-Path $PSScriptRoot 'bin'
    $release = Join-Path $root 'release'
    $artifacts = Join-Path $root 'artifacts'
    New-Item -ItemType Directory -Path $deps, $obj, $bin, $release, $artifacts -Force | Out-Null

    $obsolete = @(
        'bin/BetterBili.MarketHost.exe',
        'bin/QuickJS-LICENSE.txt',
        'bin/WebView2-LICENSE.txt',
        'bin/WebView2-NOTICE.txt',
        'bin/WebView2Loader.dll',
        'bin/Microsoft.Web.WebView2.Core.dll',
        'bin/Microsoft.Web.WebView2.WinForms.dll',
        'bin/quick-replay-1.0.0.bplugin',
        'build-deps/qjs.tar.gz',
        'build-deps/webview.zip',
        'build-deps/quickjs.o',
        'build-deps/libunicode.o',
        'build-deps/libregexp.o',
        'build-deps/dtoa.o',
        'build-deps/bridge.inc',
        'build-deps/demo.inc',
        'build-deps/market.inc',
        'build-deps/test-events.exe',
        'build-deps/market-error.txt',
        'build-deps/market-result.txt',
        'build-deps/web-files.txt',
        'plugin-manager.cpp',
        'manager.cpp',
        'test-events.cpp',
        'embed.cjs',
        'bridge.js',
        'demo-catalog.cjs',
        'build-market.ps1',
        'MarketHost.cs',
        'market.html',
        'market-verified.png'
    )
    foreach ($relative in $obsolete) {
        $path = Join-Path $PSScriptRoot $relative
        if (Test-Path -LiteralPath $path -PathType Leaf) {
            Remove-Item -LiteralPath $path -Force
        }
    }

    $depsRoot = (Resolve-Path -LiteralPath $deps).Path
    foreach ($directory in Get-ChildItem -LiteralPath $deps -Directory -Filter 'quickjs-*' -ErrorAction SilentlyContinue) {
        $resolved = $directory.FullName
        if (!$resolved.StartsWith($depsRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
            throw "Unexpected QuickJS path: $resolved"
        }
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }

    $updaterOut = Join-Path $bin 'BetterBili.Updater.exe'
    & $gpp '-std=c++20' '-O2' '-Wall' '-Wextra' '-static' '-municode' (Join-Path $PSScriptRoot 'updater.cpp') '-lshell32' '-lbcrypt' '-ladvapi32' '-o' $updaterOut
    if ($LASTEXITCODE) { throw 'BetterBili.Updater.exe build failed' }

    if (-not $SkipResourceGeneration) {
        & $node gen-resources.cjs
        if ($LASTEXITCODE) { throw 'Embedded resource generation failed' }
    }

    $version = Get-Content -LiteralPath (Join-Path $root 'version.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $manifest = Get-Content -LiteralPath (Join-Path $root 'docs\resource-manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($manifest.core_version -ne $version.version -or
        $manifest.sdk_version -ne $version.sdk_version -or
        [int]$manifest.abi -ne [int]$version.abi -or
        $manifest.client_version -ne $version.client_version -or
        [int]$manifest.protocol_version -ne [int]$version.protocol_version -or
        [int]$manifest.plugin_api_level -ne [int]$version.plugin_api_level) {
        throw 'Resource manifest version mismatch'
    }
    foreach ($resource in $manifest.resources) {
        if ($resource.name -match '(^|/)(examples|plugins|plugins_dev)(/|$)' -or $resource.name -match 'bridge\.js$|rates\.json$|\.bplugin$') {
            throw ('Forbidden resource in manifest: ' + $resource.name)
        }
    }
    if (-not (Test-Path -LiteralPath (Join-Path $deps 'resources.inc') -PathType Leaf) -or
        -not (Test-Path -LiteralPath (Join-Path $deps 'version.inc') -PathType Leaf) -or
        -not (Test-Path -LiteralPath (Join-Path $deps 'version.rc') -PathType Leaf)) {
        throw 'Generated resource files are missing; run native/gen-resources.cjs first.'
    }

    $sources = @(
        'core.cpp',
        'player.cpp',
        'package.cpp',
        'state.cpp',
        'resources.cpp',
        'napi_addon.cpp',
        'json.cpp',
        'util.cpp'
    )
    $flags = if ($Configuration -eq 'Debug') {
        @('-std=c++20', '-O0', '-g', '-Wall', '-Wextra', '-DBB_BUILD', '-DBB_DEBUG')
    } else {
        @('-std=c++20', '-O2', '-Wall', '-Wextra', '-DBB_BUILD')
    }
    $objects = @()
    foreach ($source in $sources) {
        $object = Join-Path $obj ([IO.Path]::ChangeExtension($source, '.o'))
        & $gpp @flags -I $PSScriptRoot -c (Join-Path $PSScriptRoot $source) -o $object
        if ($LASTEXITCODE) { throw "Compile $source failed" }
        $objects += $object
    }

    $versionObject = Join-Path $obj 'version.res.o'
    & $windres (Join-Path $deps 'version.rc') -O coff -o $versionObject
    if ($LASTEXITCODE) { throw 'Version resource compilation failed' }
    $objects += $versionObject

    $dllOut = Join-Path $bin 'BetterBili.Core.dll'
    & $gpp -shared -static @flags $objects '-Wl,--out-implib,build-deps/core.a' -lbcrypt -o $dllOut
    if ($LASTEXITCODE) { throw 'BetterBili.Core.dll build failed' }

    & $gpp @flags -static (Join-Path $PSScriptRoot 'host.cpp') (Join-Path $deps 'core.a') -o (Join-Path $bin 'BetterBili.TestHost.exe')
    if ($LASTEXITCODE) { throw 'BetterBili.TestHost.exe build failed' }

    Copy-Item -LiteralPath (Join-Path $deps 'core.a') -Destination (Join-Path $bin 'libBetterBili.Core.dll.a') -Force
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'core.h'), (Join-Path $PSScriptRoot 'README.md'), (Join-Path $PSScriptRoot 'demo.cmd') -Destination $bin -Force

    foreach ($item in Get-ChildItem -LiteralPath $release -Force) {
        Remove-Item -LiteralPath $item.FullName -Recurse -Force
    }
    Copy-Item -LiteralPath $dllOut -Destination (Join-Path $release 'BetterBili.Core.dll') -Force
    $releaseDll = (Resolve-Path -LiteralPath (Join-Path $release 'BetterBili.Core.dll')).Path
    Get-ChildItem -LiteralPath $release -Force | Where-Object { $_.FullName -ne $releaseDll } | ForEach-Object {
        Remove-Item -LiteralPath $_.FullName -Recurse -Force
    }
    $hash = (Get-FileHash -LiteralPath $releaseDll -Algorithm SHA256).Hash
    Set-Content -LiteralPath (Join-Path $artifacts 'BetterBili.Core.dll.sha256') -Value ($hash.ToLowerInvariant() + '  BetterBili.Core.dll') -Encoding ASCII

    Write-Host ("Built BetterBili.Core.dll ({0}, ABI 2, SHA256 {1})" -f $Configuration, $hash)
    Get-ChildItem -LiteralPath $bin | Select-Object Name, Length
} finally {
    Pop-Location
}
