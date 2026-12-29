# Tells Chrome, Brave and Edge about host.cmd, for this user only. Run it again after moving the extension's folder.
$ErrorActionPreference = 'Stop'
$name = 'com.twitter_scraper.link'
$extension = Split-Path $PSScriptRoot

# The id that browsers give to an unpacked extension comes from its path.
$hash = [Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::Unicode.GetBytes($extension))
$id = -join ($hash[0..15] | ForEach-Object { [char](97 + ($_ -shr 4)); [char](97 + ($_ -band 15)) })

$file = "$PSScriptRoot\host.json"
$json = ConvertTo-Json @{
    name = $name; description = 'Links the folder that Twitter Scraper saves in'; type = 'stdio'
    path = "$PSScriptRoot\host.cmd"; allowed_origins = @("chrome-extension://$id/")
}
[IO.File]::WriteAllText($file, $json)
foreach ($browser in 'Google\Chrome', 'BraveSoftware\Brave-Browser', 'Microsoft\Edge') {
    $key = "HKCU:\Software\$browser\NativeMessagingHosts\$name"
    New-Item -Path $key -Force | Out-Null
    Set-Item -Path $key -Value $file
}
Write-Host "Done. The extension's id should be $id"
Write-Host 'Now enter the folder in the panel again.'
