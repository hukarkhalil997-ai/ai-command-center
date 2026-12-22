param([Parameter(Mandatory)][string]$Target)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$picture = [Drawing.Bitmap]::new(64,64)
$graphics = [Drawing.Graphics]::FromImage($picture)
$background = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(19,47,82))
$accent = [Drawing.Pen]::new([Drawing.Color]::FromArgb(105,220,229),6)
$highlight = [Drawing.SolidBrush]::new([Drawing.Color]::White)
$png = [IO.MemoryStream]::new()
try {
  $graphics.SmoothingMode = 'AntiAlias'
  $graphics.FillEllipse($background,1,1,62,62)
  $graphics.DrawLine($accent,20,20,44,32)
  $graphics.DrawLine($accent,44,32,20,44)
  $graphics.FillEllipse($highlight,15,15,10,10)
  $graphics.FillEllipse($highlight,39,27,10,10)
  $graphics.FillEllipse($highlight,15,39,10,10)
  $picture.Save($png,[Drawing.Imaging.ImageFormat]::Png)
  $file = [IO.File]::Create($Target)
  $writer = [IO.BinaryWriter]::new($file)
  try {
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]1)
    $writer.Write([byte]64)
    $writer.Write([byte]64)
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]32)
    $writer.Write([uint32]$png.Length)
    $writer.Write([uint32]22)
    $writer.Write($png.ToArray())
  } finally { $writer.Dispose() }
} finally {
  $png.Dispose()
  $highlight.Dispose()
  $accent.Dispose()
  $background.Dispose()
  $graphics.Dispose()
  $picture.Dispose()
}
