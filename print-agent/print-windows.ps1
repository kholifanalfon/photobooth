param(
  [Parameter(Mandatory = $true)]
  [string]$ImagePath,

  [string]$PrinterName = "",

  [ValidateSet("4R", "A4", "AUTO")]
  [string]$PaperSize = "4R",

  [int]$Copies = 1,

  [ValidateSet("portrait", "landscape")]
  [string]$Orientation = "portrait"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $ImagePath)) {
  throw "Image file not found: $ImagePath"
}

Add-Type -AssemblyName System.Drawing

$printDoc = New-Object System.Drawing.Printing.PrintDocument
$printDoc.PrintController = New-Object System.Drawing.Printing.StandardPrintController

if ($PrinterName -and $PrinterName.Trim().Length -gt 0) {
  $printDoc.PrinterSettings.PrinterName = $PrinterName.Trim()
}

if (-not $printDoc.PrinterSettings.IsValid) {
  throw "Printer tidak ditemukan atau tidak valid: $($printDoc.PrinterSettings.PrinterName)"
}

$safeCopies = [Math]::Max(1, [Math]::Min(10, $Copies))
$printDoc.PrinterSettings.Copies = [int16]$safeCopies
$printDoc.DefaultPageSettings.Landscape = ($Orientation -eq "landscape")
$printDoc.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)

if ($PaperSize -eq "4R") {
  $customPaper = New-Object System.Drawing.Printing.PaperSize("4R", 400, 600)
  $printDoc.DefaultPageSettings.PaperSize = $customPaper
} elseif ($PaperSize -eq "A4") {
  foreach ($ps in $printDoc.PrinterSettings.PaperSizes) {
    if ($ps.Kind -eq [System.Drawing.Printing.PaperKind]::A4) {
      $printDoc.DefaultPageSettings.PaperSize = $ps
      break
    }
  }
}

$img = [System.Drawing.Image]::FromFile($ImagePath)

try {
  $printDoc.add_PrintPage({
    param($sender, $e)
    $bounds = $e.PageBounds
    $scale = [Math]::Min($bounds.Width / $img.Width, $bounds.Height / $img.Height)
    $drawW = [int][Math]::Round($img.Width * $scale)
    $drawH = [int][Math]::Round($img.Height * $scale)
    $drawX = [int][Math]::Round(($bounds.Width - $drawW) / 2)
    $drawY = [int][Math]::Round(($bounds.Height - $drawH) / 2)
    $e.Graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $e.Graphics.DrawImage($img, $drawX, $drawY, $drawW, $drawH)
    $e.HasMorePages = $false
  })

  $printDoc.Print()
} finally {
  $img.Dispose()
  $printDoc.Dispose()
}
