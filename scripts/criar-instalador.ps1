# Gera saida\Instalar GeoMeasure Pro.exe usando só ferramentas que já vêm no Windows.
param([switch]$SemCompilarSite)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not $SemCompilarSite) { npm run build; if ($LASTEXITCODE) { throw 'A preparação dos arquivos falhou.' } }

$tmp = Join-Path ([IO.Path]::GetTempPath()) ('geomeasure-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force "$tmp\pacote", 'saida' | Out-Null
try {
    # Ícone .ico a partir do PNG
    Add-Type -AssemblyName System.Drawing
    $origem = [Drawing.Image]::FromFile((Resolve-Path 'public\icon-512.png'))
    $imagens = foreach ($n in 256, 48, 32, 16) {
        $b = New-Object Drawing.Bitmap $n, $n
        $g = [Drawing.Graphics]::FromImage($b); $g.InterpolationMode = 'HighQualityBicubic'
        $g.DrawImage($origem, 0, 0, $n, $n); $g.Dispose()
        $m = New-Object IO.MemoryStream; $b.Save($m, [Drawing.Imaging.ImageFormat]::Png); $b.Dispose()
        [pscustomobject]@{ N = $n; Bytes = $m.ToArray() }
    }
    $origem.Dispose()
    $w = New-Object IO.BinaryWriter ([IO.File]::Create("$tmp\icone.ico"))
    $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$imagens.Count)
    $pos = 6 + 16 * $imagens.Count
    foreach ($i in $imagens) {
        $w.Write([byte]($i.N % 256)); $w.Write([byte]($i.N % 256)); $w.Write([byte]0); $w.Write([byte]0)
        $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$i.Bytes.Length); $w.Write([uint32]$pos)
        $pos += $i.Bytes.Length
    }
    foreach ($i in $imagens) { $w.Write([byte[]]$i.Bytes) }
    $w.Close()

    $comum = '/nologo', '/optimize', '/codepage:65001', '/target:winexe', "/win32icon:$tmp\icone.ico",
        '/win32manifest:instalador\programa.manifest', '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll'
    & $csc @comum '/r:System.Web.Extensions.dll' "/out:$tmp\pacote\GeoMeasure Pro.exe" 'instalador\Programa.cs'
    if ($LASTEXITCODE) { throw 'Falha ao criar o programa.' }

    Copy-Item dist "$tmp\pacote\app" -Recurse
    Copy-Item 'instalador\configuracao.ini', 'instalador\LEIA-ME.txt' "$tmp\pacote"
    Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::Open("$tmp\pacote.zip", 'Create')
    Get-ChildItem "$tmp\pacote" -Recurse -File | ForEach-Object {
        $nome = $_.FullName.Substring("$tmp\pacote\".Length).Replace('\', '/')
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $nome)
    }
    $zip.Dispose()

    & $csc @comum '/r:System.IO.Compression.dll' '/r:System.IO.Compression.FileSystem.dll' '/r:Microsoft.CSharp.dll' "/resource:$tmp\pacote.zip,pacote.zip" `
        '/out:saida\Instalar GeoMeasure Pro.exe' 'instalador\Instalador.cs'
    if ($LASTEXITCODE) { throw 'Falha ao criar o instalador.' }
    Write-Host 'Instalador pronto: saida\Instalar GeoMeasure Pro.exe'
} finally {
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}