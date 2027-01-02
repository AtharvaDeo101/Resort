# Lets the front desk app use the scanner connected to this computer.
# A web page cannot reach a scanner by itself, so the app asks this helper, and Windows does the scanning.
# It answers only this computer, and only the app addresses listed below. Nothing is saved here: a scan goes
# straight to the app and the temporary file is deleted.
param(
  # Where the app is opened from: the online address, and this computer's own copies
  [string[]]$AppAddress = @('https://sagar-resort.pages.dev', 'http://localhost:5173', 'http://localhost:4173'),
  [int]$Port = 47815
)
$ErrorActionPreference = 'Stop'
$jpeg = '{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}'

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
try { $listener.Start() } catch {
  Write-Host 'The scanner helper is already running, or something else is using its port. You can close this window.'
  exit 1
}

# What Windows calls each problem, in words for the front desk.
$problems = @{
  '80210001' = 'The scanner had a problem. Turn it off and on, then try again'
  '80210002' = 'Paper is jammed in the scanner'
  '80210003' = 'There is no paper in the feeder'
  '80210005' = 'The scanner is off or not connected'
  '80210006' = 'The scanner is busy. Wait a moment and try again'
  '80210007' = 'The scanner is warming up. Try again in a moment'
  '80210008' = 'The scanner needs attention. Look at its own screen'
  '8021000A' = 'Lost the connection to the scanner. Check the cable or Wi-Fi'
  '8021000D' = 'The scanner is locked by another program. Close it and try again'
  '80210015' = 'No scanner is connected'
  '80210016' = 'The scanner cover is open'
}
function Get-Problem($record) {
  $e = $record.Exception
  while ($e) {
    $code = '{0:X8}' -f $e.HResult
    if ($problems.ContainsKey($code)) { return $problems[$code] }
    $e = $e.InnerException
  }
  return "The scan did not finish: $($record.Exception.Message)"
}

function Get-Scanners {
  $manager = New-Object -ComObject WIA.DeviceManager
  foreach ($info in $manager.DeviceInfos) {
    if ($info.Type -eq 1) { @{ id = $info.DeviceID; name = [string]$info.Properties.Item('Name').Value } }
  }
}

function Find-Property($owner, [int]$id) {
  foreach ($p in $owner.Properties) { if ($p.PropertyID -eq $id) { return $p } }
}
# Scanners differ in what they allow, so a setting one refuses is left as it was.
function Set-Property($owner, [int]$id, $value) {
  $p = Find-Property $owner $id
  if ($p) { try { $p.Value = $value } catch { } }
}

function Invoke-Scan([string]$id, [string]$area) {
  $manager = New-Object -ComObject WIA.DeviceManager
  $info = $null
  foreach ($d in $manager.DeviceInfos) { if ($d.Type -eq 1 -and (-not $id -or $d.DeviceID -eq $id)) { $info = $d; break } }
  if (-not $info) { throw (New-Object System.Runtime.InteropServices.COMException 'No scanner', ([int]0x80210015)) }
  $device = $info.Connect()
  Set-Property $device 3088 2        # the glass, not the feeder
  $item = $device.Items.Item(1)
  Set-Property $item 6146 1          # colour
  $dpi = if ($area -eq 'page') { 200 } else { 300 }
  Set-Property $item 6147 $dpi
  Set-Property $item 6148 $dpi
  Set-Property $item 6149 0
  Set-Property $item 6150 0
  # A card lies in the corner of the glass, so only 130 x 95 mm is scanned. A page is A4.
  $size = if ($area -eq 'page') { 210, 297 } else { 130, 95 }
  foreach ($way in @(@(6151, 6147, $size[0]), @(6152, 6148, $size[1]))) {
    $extent = Find-Property $item $way[0]
    $actual = Find-Property $item $way[1]
    if ($extent -and $actual) {
      $want = [int]($way[2] / 25.4 * $actual.Value)
      try { if ($want -gt $extent.SubTypeMax) { $want = $extent.SubTypeMax } } catch { }
      Set-Property $item $way[0] $want
    }
  }
  $image = $item.Transfer($jpeg)
  # Some scanners send another format whatever they are asked for
  if ($image.FormatID -ne $jpeg) {
    $process = New-Object -ComObject WIA.ImageProcess
    $process.Filters.Add($process.FilterInfos.Item('Convert').FilterID)
    $process.Filters.Item(1).Properties.Item('FormatID').Value = $jpeg
    $process.Filters.Item(1).Properties.Item('Quality').Value = 85
    $image = $process.Apply($image)
  }
  return , [byte[]]$image.FileData.BinaryData
}

function Send-Reply($context, [int]$status, [byte[]]$bytes, [string]$type) {
  $r = $context.Response
  $r.StatusCode = $status
  $r.ContentType = $type
  $r.Headers['Cache-Control'] = 'no-store'
  $r.ContentLength64 = $bytes.Length
  if ($bytes.Length) { $r.OutputStream.Write($bytes, 0, $bytes.Length) }
  $r.Close()
}
function Send-Json($context, [int]$status, $value) {
  Send-Reply $context $status ([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $value -Compress -Depth 4))) 'application/json; charset=utf-8'
}

Write-Host "Scanner helper is ready. Keep this window open while scanning IDs. Close it to stop."
try {
  while ($listener.IsListening) {
    # Waits in short turns, so Ctrl+C works
    $waiting = $listener.GetContextAsync()
    while (-not $waiting.Wait(500)) { }
    $context = $waiting.Result
    try {
      $request = $context.Request
      $origin = $request.Headers['Origin']
      # Any website could try this address, so everything but the app is turned away before the scanner is touched
      if ($AppAddress -notcontains $origin) { Send-Json $context 403 @{ error = 'Only the front desk app can use the scanner' }; continue }
      $context.Response.Headers['Access-Control-Allow-Origin'] = $origin
      $context.Response.Headers['Vary'] = 'Origin'
      $what = "$($request.HttpMethod) $($request.Url.AbsolutePath)"
      if ($request.HttpMethod -eq 'OPTIONS') {
        $context.Response.Headers['Access-Control-Allow-Methods'] = 'GET, POST'
        $context.Response.Headers['Access-Control-Allow-Headers'] = 'Content-Type'
        $context.Response.Headers['Access-Control-Allow-Private-Network'] = 'true'
        Send-Reply $context 204 (New-Object byte[] 0) 'text/plain'
      }
      elseif ($what -eq 'GET /scanners') { Send-Json $context 200 @{ scanners = @(Get-Scanners) } }
      elseif ($what -eq 'POST /scan') {
        $body = (New-Object IO.StreamReader $request.InputStream, ([Text.Encoding]::UTF8)).ReadToEnd() | ConvertFrom-Json
        Write-Host "$(Get-Date -Format HH:mm:ss)  Scanning"
        $bytes = Invoke-Scan ([string]$body.scanner) ([string]$body.area)
        Send-Reply $context 200 $bytes 'image/jpeg'
      }
      else { Send-Json $context 404 @{ error = 'Not found' } }
    }
    catch {
      $message = Get-Problem $_
      Write-Host "$(Get-Date -Format HH:mm:ss)  $message"
      # The app may have closed the window meanwhile, so there may be no one to tell
      try { Send-Json $context 500 @{ error = $message } } catch { }
    }
  }
}
finally { $listener.Close() }
