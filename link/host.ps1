# Started by the browser for the extension. Links a folder in Downloads to the folder
# that the extension should save in, as a browser can't save outside of Downloads.
# It can do nothing else. Messages are a length in 4 bytes, and then JSON.
$ErrorActionPreference = 'Stop'

function Read-Bytes($stream, $count) {
    $bytes = New-Object byte[] $count
    $have = 0
    while ($have -lt $count) {
        $n = $stream.Read($bytes, $have, $count - $have)
        if ($n -le 0) { exit }
        $have += $n
    }
    , $bytes
}

function Set-Link($downloads, $target) {
    if ($target -notmatch '^[A-Za-z]:[\\/]') { throw 'Enter a full path, such as D:\Archive\twitter' }
    $target = [IO.Path]::GetFullPath($target)
    $downloads = [IO.Path]::GetFullPath($downloads).TrimEnd('\')
    if (-not [IO.Directory]::Exists($target)) { throw "There is no folder $target" }
    if (-not [IO.Directory]::Exists($downloads)) { throw "There is no folder $downloads" }
    if ("$downloads\".StartsWith($target.TrimEnd('\') + '\', 'OrdinalIgnoreCase')) { throw "$target has the Downloads folder in it. Choose another" }
    $drive = New-Object IO.DriveInfo $target.Substring(0, 1)
    if ($drive.DriveType -eq 'Network') { throw 'Folders on a network drive cannot be linked' }

    $link = "$downloads\twitter-scraper-link"
    if ([IO.Directory]::Exists($link) -or [IO.File]::Exists($link)) {
        if (-not ([IO.File]::GetAttributes($link) -band [IO.FileAttributes]::ReparsePoint)) {
            throw "$link is a real folder and not a link. Move what is in it elsewhere and delete it"
        }
        # Takes away only the link, never what is in the folder it leads to.
        [IO.Directory]::Delete($link)
    }
    New-Item -ItemType Junction -Path $link -Target ([WildcardPattern]::Escape($target)) | Out-Null
    $target
}

$in = [Console]::OpenStandardInput()
$size = [BitConverter]::ToInt32((Read-Bytes $in 4), 0)
if ($size -le 0 -or $size -gt 65536) { exit }
$message = [Text.Encoding]::UTF8.GetString((Read-Bytes $in $size)) | ConvertFrom-Json
try { $answer = @{ path = (Set-Link $message.downloads $message.target) } }
catch { $answer = @{ error = $_.Exception.Message } }

$bytes = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $answer -Compress))
$out = [Console]::OpenStandardOutput()
$out.Write([BitConverter]::GetBytes($bytes.Length), 0, 4)
$out.Write($bytes, 0, $bytes.Length)
$out.Flush()
