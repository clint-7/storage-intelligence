# Draws the source app icon (512x512 PNG) with System.Drawing. No external assets needed.
Add-Type -AssemblyName System.Drawing
$size = 512
$bmp = New-Object System.Drawing.Bitmap $size, $size
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$rect = New-Object System.Drawing.Rectangle 0, 0, $size, $size
$bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, ([System.Drawing.Color]::FromArgb(255, 8, 15, 32)), ([System.Drawing.Color]::FromArgb(255, 19, 36, 68)), 60
$g.FillRectangle($bg, $rect)

# Rounded card
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$r = 96
$x = 64; $y = 64; $w = 384; $h = 384
$path.AddArc($x, $y, $r, $r, 180, 90)
$path.AddArc($x + $w - $r, $y, $r, $r, 270, 90)
$path.AddArc($x + $w - $r, $y + $h - $r, $r, $r, 0, 90)
$path.AddArc($x, $y + $h - $r, $r, $r, 90, 90)
$path.CloseFigure()
$card = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.Rectangle 64, 64, 384, 384), ([System.Drawing.Color]::FromArgb(255, 22, 40, 74)), ([System.Drawing.Color]::FromArgb(255, 13, 24, 46)), 90
$g.FillPath($card, $path)
$pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(120, 56, 189, 248)), 6
$g.DrawPath($pen, $path)

# Storage bars
$bars = @(
  @{ x = 128; y = 150; w = 190; h = 44; c = @(56, 189, 248) },
  @{ x = 128; y = 234; w = 130; h = 44; c = @(52, 211, 153) },
  @{ x = 128; y = 318; w = 78;  h = 44; c = @(251, 191, 36) }
)
foreach ($b in $bars) {
  $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, $b.c[0], $b.c[1], $b.c[2]))
  $rr = 18
  $bp = New-Object System.Drawing.Drawing2D.GraphicsPath
  $bx = $b.x; $by = $b.y; $bw = $b.w; $bh = $b.h
  $bp.AddArc($bx, $by, $rr, $rr, 180, 90)
  $bp.AddArc($bx + $bw - $rr, $by, $rr, $rr, 270, 90)
  $bp.AddArc($bx + $bw - $rr, $by + $bh - $rr, $rr, $rr, 0, 90)
  $bp.AddArc($bx, $by + $bh - $rr, $rr, $rr, 90, 90)
  $bp.CloseFigure()
  $g.FillPath($brush, $bp)
}

# Drive status dot
$dot = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 248, 113, 113))
$g.FillEllipse($dot, 340, 318, 44, 44)

$out = Join-Path $PSScriptRoot "..\storage-intelligence\app-icon.png"
$bmp.Save([System.IO.Path]::GetFullPath($out), [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
Write-Output "icon written"
