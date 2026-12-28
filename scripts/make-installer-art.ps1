# Genera las imágenes del asistente de instalación (NSIS y WiX) con los colores de ShhPass.
# Dibuja HTML con Edge sin ventana a 4x y reduce con suavizado a BMP de 24 bits (lo que exigen los instaladores).
# Uso: powershell -File scripts\make-installer-art.ps1     Salida: src-tauri\installer\*.bmp
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root "src-tauri\installer"
$tmp = Join-Path $env:TEMP "shhpass-installer-art"
New-Item -ItemType Directory -Force $out, $tmp | Out-Null

$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") |
  Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw "No se encontró Microsoft Edge para dibujar las imágenes" }

# La burbuja del ícono (sin el fondo cuadrado), para ponerla sobre el degradado turquesa
$svg = Get-Content (Join-Path $root "public\icon.svg") -Raw -Encoding UTF8
$inner = [regex]::Match($svg, "(?s)<svg[^>]*>(.*)</svg>").Groups[1].Value
$inner = [regex]::Replace($inner, "(?s)<defs>.*?</defs>", "")
$inner = [regex]::Replace($inner, '<rect width="512"[^>]*/>', "")
$bubble = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='76 76 360 366'>$inner</svg>"

$g = "linear-gradient(160deg,#2DD4BF 0%,#0D9488 100%)"
$font = "font-family:Segoe UI,Arial,sans-serif;color:#fff;font-weight:800;letter-spacing:.2px"

function Render([string]$name, [int]$w, [int]$h, [string]$body) {
  $html = Join-Path $tmp "$name.html"
  $png = Join-Path $tmp "$name.png"
  $page = "<html><body style='margin:0;overflow:hidden;zoom:4;width:${w}px;height:${h}px'>$body</body></html>"
  [IO.File]::WriteAllText($html, $page, (New-Object Text.UTF8Encoding($false)))
  Remove-Item $png -ErrorAction SilentlyContinue
  $edgeArgs = "--headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 --window-size=$($w * 4),$($h * 4) --screenshot=`"$png`" `"file:///$($html.Replace('\','/'))`""
  $p = Start-Process -FilePath $edge -ArgumentList $edgeArgs -PassThru -WindowStyle Hidden
  for ($i = 0; $i -lt 60 -and -not (Test-Path $png); $i++) { Start-Sleep -Milliseconds 250 }
  Start-Sleep -Milliseconds 500
  if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
  for ($i = 0; $i -lt 40 -and -not (Test-Path $png); $i++) { Start-Sleep -Milliseconds 250 }
  if (-not (Test-Path $png)) { throw "Edge no generó $name" }

  $src = [System.Drawing.Image]::FromFile($png)
  $bmp = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $gr = [System.Drawing.Graphics]::FromImage($bmp)
  $gr.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $gr.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $gr.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $gr.DrawImage($src, 0, 0, $w, $h)
  $gr.Dispose(); $src.Dispose()
  $bmp.Save((Join-Path $out "$name.bmp"), [System.Drawing.Imaging.ImageFormat]::Bmp)
  # Copia PNG solo para revisarla a simple vista
  $bmp.Save((Join-Path $tmp "$name.preview.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  "{0,-14} {1}x{2}" -f $name, $w, $h
}

# NSIS · imagen lateral de las pantallas de bienvenida y final (164x314)
Render "nsis-sidebar" 164 314 @"
<div style='width:164px;height:314px;background:$g;display:flex;flex-direction:column;align-items:center;$font'>
  <div style='width:116px;height:118px;margin-top:62px'>$bubble</div>
  <div style='margin-top:14px;font-size:27px'>Shh<span style='font-weight:400;opacity:.92'>Pass</span></div>
  <div style='width:34px;height:3px;border-radius:2px;background:#0F172A;opacity:.55;margin-top:12px'></div>
</div>
"@

# NSIS · encabezado de las demás pantallas (150x57)
Render "nsis-header" 150 57 @"
<div style='width:150px;height:57px;background:linear-gradient(110deg,#2DD4BF 0%,#0D9488 100%);display:flex;align-items:center;justify-content:center;gap:7px;$font'>
  <div style='width:36px;height:37px'>$bubble</div>
  <div style='font-size:19px'>Shh<span style='font-weight:400'>Pass</span></div>
</div>
"@

# MSI (WiX) · banner superior (493x58): texto a la izquierda sobre blanco, bloque de marca a la derecha
Render "wix-banner" 493 58 @"
<div style='width:493px;height:58px;background:#fff;position:relative;overflow:hidden'>
  <div style='position:absolute;right:0;top:0;width:150px;height:58px;background:$g;display:flex;align-items:center;justify-content:center;gap:7px;$font'>
    <div style='width:36px;height:37px'>$bubble</div>
    <div style='font-size:19px'>Shh<span style='font-weight:400'>Pass</span></div>
  </div>
  <div style='position:absolute;left:0;bottom:0;width:343px;height:3px;background:linear-gradient(90deg,#2DD4BF,#0D9488)'></div>
</div>
"@

# MSI (WiX) · imagen de bienvenida y final (493x312): franja de marca a la izquierda, texto sobre blanco a la derecha
Render "wix-dialog" 493 312 @"
<div style='width:493px;height:312px;background:#fff;position:relative;overflow:hidden'>
  <div style='position:absolute;left:0;top:0;width:164px;height:312px;background:$g;display:flex;flex-direction:column;align-items:center;$font'>
    <div style='width:116px;height:118px;margin-top:62px'>$bubble</div>
    <div style='margin-top:14px;font-size:27px'>Shh<span style='font-weight:400;opacity:.92'>Pass</span></div>
    <div style='width:34px;height:3px;border-radius:2px;background:#0F172A;opacity:.55;margin-top:12px'></div>
  </div>
</div>
"@

"Listo: $out"
"Vista previa (PNG): $tmp"
