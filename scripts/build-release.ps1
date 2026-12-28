# Genera los instaladores de ShhPass subiendo antes la version.
# Uso: doble clic en generar-instalador.bat (en la raiz del proyecto)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$files = @(
  @{ Path = "package.json";              Rx = '(?m)^(\s*"version"\s*:\s*")(\d+\.\d+\.\d+)(")' },
  @{ Path = "src-tauri\Cargo.toml";      Rx = '(?m)^(version\s*=\s*")(\d+\.\d+\.\d+)(")' },
  @{ Path = "src-tauri\tauri.conf.json"; Rx = '(?m)^(\s*"version"\s*:\s*")(\d+\.\d+\.\d+)(")' }
)
$utf8 = New-Object Text.UTF8Encoding($false)

function Read-Text($rel) { [IO.File]::ReadAllText((Join-Path $root $rel)) }
function Write-Text($rel, $text) { [IO.File]::WriteAllText((Join-Path $root $rel), $text, $utf8) }

function Get-Version($f) {
  $m = [regex]::Match((Read-Text $f.Path), $f.Rx)
  if (-not $m.Success) { throw "No encontre la version en $($f.Path)" }
  $m.Groups[2].Value
}

# Las tres versiones deben coincidir
$versions = $files | ForEach-Object { Get-Version $_ }
if (($versions | Select-Object -Unique).Count -ne 1) {
  Write-Host "Las versiones no coinciden entre archivos:" -ForegroundColor Red
  for ($i = 0; $i -lt $files.Count; $i++) { Write-Host ("  {0}: {1}" -f $files[$i].Path, $versions[$i]) }
  throw "Corrige las versiones a mano antes de continuar."
}
$current = $versions[0]
$p = $current.Split(".") | ForEach-Object { [int]$_ }

$opts = [ordered]@{
  "1" = @{ Name = "Major (cambio grande, incompatible)"; Ver = "{0}.0.0" -f ($p[0] + 1) }
  "2" = @{ Name = "Minor (funcion nueva)";               Ver = "{0}.{1}.0" -f $p[0], ($p[1] + 1) }
  "3" = @{ Name = "Patch (correccion pequena)";          Ver = "{0}.{1}.{2}" -f $p[0], $p[1], ($p[2] + 1) }
}

Write-Host ""
Write-Host "ShhPass - generar instalador" -ForegroundColor Cyan
Write-Host "Version actual: $current"
Write-Host ""
foreach ($k in $opts.Keys) { Write-Host ("  [{0}] {1,-38} -> {2}" -f $k, $opts[$k].Name, $opts[$k].Ver) }
Write-Host "  [4] Misma version ($current), solo regenerar"
Write-Host "  [0] Cancelar"
Write-Host ""
$choice = Read-Host "Que version quieres generar"
if ($choice -eq "0" -or [string]::IsNullOrWhiteSpace($choice)) { Write-Host "Cancelado."; return }
if ($choice -eq "4") { $new = $current }
elseif ($opts.Contains($choice)) { $new = $opts[$choice].Ver }
else { Write-Host "Opcion no valida." -ForegroundColor Red; return }

$ok = Read-Host "Se generara la version $new (tarda unos 10 minutos). Continuar? (s/n)"
if ($ok -notmatch '^[sSyY]') { Write-Host "Cancelado."; return }

# Copia de los archivos para revertir si algo falla
$backup = @{}
foreach ($f in $files) { $backup[$f.Path] = Read-Text $f.Path }

function Restore-Versions { foreach ($f in $files) { Write-Text $f.Path $backup[$f.Path] } }

try {
  if ($new -ne $current) {
    foreach ($f in $files) {
      $text = [regex]::Replace($backup[$f.Path], $f.Rx, ('${1}' + $new + '${3}'), 1)
      Write-Text $f.Path $text
    }
    Write-Host "Version actualizada: $current -> $new" -ForegroundColor Green
  }

  # Esta variable obliga a recompilar todo si apunta a otra carpeta
  Remove-Item Env:CARGO_TARGET_DIR -ErrorAction SilentlyContinue

  Write-Host "`n[1/3] Revisando tipos y traducciones..." -ForegroundColor Cyan
  & npx tsc --noEmit
  if ($LASTEXITCODE -ne 0) { throw "tsc encontro errores." }
  & npm run i18n:check
  if ($LASTEXITCODE -ne 0) { throw "Faltan o sobran traducciones." }

  Write-Host "`n[2/3] Compilando e instalando (puede tardar ~10 minutos)..." -ForegroundColor Cyan
  & npx tauri build
  if ($LASTEXITCODE -ne 0) { throw "tauri build fallo." }

  Write-Host "`n[3/3] Listo." -ForegroundColor Green
  $bundle = Join-Path $root "src-tauri\target\release\bundle"
  Get-ChildItem $bundle -Recurse -File | Where-Object { $_.Name -like "*$new*" } |
    ForEach-Object { Write-Host ("  {0}  ({1:N1} MB)" -f $_.FullName, ($_.Length / 1MB)) }
  Start-Process explorer.exe (Join-Path $bundle "nsis")
}
catch {
  Write-Host "`nERROR: $($_.Exception.Message)" -ForegroundColor Red
  if ($new -ne $current) {
    Restore-Versions
    Write-Host "Se devolvio la version a $current." -ForegroundColor Yellow
  }
}
