$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -Path (Join-Path $PSScriptRoot 'desktop-shell.cs') -ReferencedAssemblies System.Core,Microsoft.CSharp,Accessibility
$desktop = [Environment]::GetFolderPath([Environment+SpecialFolder]::DesktopDirectory)
$commonDesktop = [Environment]::GetFolderPath([Environment+SpecialFolder]::CommonDesktopDirectory)
$windowsRoot = [Environment]::GetFolderPath([Environment+SpecialFolder]::Windows).TrimEnd([char]92) + [char]92
$links = New-Object -ComObject WScript.Shell
$explorer = New-Object -ComObject Shell.Application
$cache = @{}
$wrapperNames = @('cmd.exe','powershell.exe','pwsh.exe','wscript.exe','cscript.exe','mshta.exe','rundll32.exe')

function ShortcutInfo($item) {
    $file = $item.FullName
    $key = "$($item.LastWriteTimeUtc.Ticks):$($item.Length)"
    if (!$cache.ContainsKey($file) -or $cache[$file].key -ne $key) {
        $shortcut = $links.CreateShortcut($file)
        try { $cache[$file] = @{ key = $key; target = $shortcut.TargetPath; arguments = $shortcut.Arguments } }
        finally { $null = [Runtime.InteropServices.Marshal]::ReleaseComObject($shortcut) }
    }
    return $cache[$file]
}

function AppProtocol($file) {
    # An Internet Shortcut can be a game launch URI. Read just its header and
    # compare the scheme locally; the URL itself is never reported.
    $reader = [IO.StreamReader]::new($file,$true)
    try {
        $buffer = New-Object char[] 4096
        $count = $reader.ReadBlock($buffer,0,$buffer.Length)
        $header = [string]::new($buffer,0,$count)
        if ($header -match '(?im)^URL\s*=\s*([a-z][a-z0-9+.-]*):') {
            return $Matches[1] -in @('steam','epicgames','com.epicgames.launcher','uplay','origin','ealink','goggalaxy')
        }
        return $false
    } finally { $reader.Dispose() }
}

function IconType([string]$file) {
    if (!$file) { return 'system' } # Virtual shell items, such as the Recycle Bin.
    try {
        $item = Get-Item -LiteralPath $file -Force
        if ($item.Attributes -band [IO.FileAttributes]::System) { return 'system' }
        if ($item.PSIsContainer) { return 'folder' }
        if ($item.Extension -eq '.url' -and !($item.Attributes -band [IO.FileAttributes]'Offline,ReparsePoint') -and (AppProtocol $file)) {
            return 'app'
        }
        $shortcut = if ($item.Extension -eq '.lnk') { ShortcutInfo $item }
        $target = if ($shortcut) { $shortcut.target } else { $file }
        if (!$target) { return 'file' }
        if ([IO.Path]::GetExtension($target) -in @('.exe','.com','.msi','.appref-ms','.cmd','.bat')) {
            if ($shortcut.arguments -and [IO.Path]::GetFileName($target) -in $wrapperNames) { return 'app' }
            if ($target.StartsWith($windowsRoot,[StringComparison]::OrdinalIgnoreCase)) { return 'system' }
            return 'app'
        }
        if ($item.Extension -eq '.lnk' -and $target -match '^[a-zA-Z]:[\\/]' -and [IO.Directory]::Exists($target)) {
            return 'folder'
        }
    } catch { }
    return 'file'
}

function FileAvailable($item, $running) {
    $stem = [IO.Path]::GetFileNameWithoutExtension($item.FullName)
    if ($item.Extension -eq '.exe' -and $running.names.ContainsKey($stem)) { return $false }
    foreach ($title in $running.titles) {
        if ($title.IndexOf($item.Name,[StringComparison]::OrdinalIgnoreCase) -ge 0 -or
            ($stem.Length -ge 4 -and ($title -eq $stem -or $title.StartsWith("$stem - ",[StringComparison]::OrdinalIgnoreCase)))) { return $false }
    }
    # Probe exclusivity without reading bytes, opening an application, or changing the file.
    $stream = [IO.File]::Open($item.FullName,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::None)
    $stream.Dispose()
    return $true
}

function Eligibility([string]$file, $running) {
    if (!$file) { return 'system' }
    $parent = [IO.Path]::GetDirectoryName($file)
    if ($parent -ne $desktop -and !($parent -eq $commonDesktop -and [IO.Path]::GetExtension($file) -eq '.lnk')) { return 'outside' }
    try {
        $item = Get-Item -LiteralPath $file -Force
        if ($item.Attributes -band [IO.FileAttributes]'Hidden,System') { return 'system' }
        if ($item.Attributes -band [IO.FileAttributes]'ReparsePoint,Offline') { return 'unavailable' }
        if ($item.PSIsContainer) {
            if ($null -eq $running.folders) { return 'unavailable' }
            if ($running.folders.ContainsKey($item.FullName)) { return 'active' }
            return 'ready'
        }
        if ($item.Extension -ne '.lnk') {
            if (FileAvailable $item $running) { return 'ready' }
            return 'active'
        }
        $shortcut = ShortcutInfo $item
        $target = $shortcut.target
        if (!$target) { return 'unavailable' }
        if ([IO.Path]::GetExtension($target) -eq '.exe') {
            if (![IO.File]::Exists($target)) { return 'unavailable' }
            $processName=[IO.Path]::GetFileNameWithoutExtension($target)
            if ($running.names.ContainsKey($processName)) {
                $launch = ([string]$shortcut.arguments).Trim()
                if (!$launch -or [IO.Path]::GetFileName($target) -notin $wrapperNames) { return 'active' }
                # A console used for unrelated tasks does not mean this particular tool is open.
                # Compare launch arguments locally, without returning command lines.
                $exe=[IO.Path]::GetFileName($target)
                if (!$running.commands.ContainsKey($exe)) {
                    $running.commands[$exe]=@(Get-CimInstance Win32_Process -Filter "Name='$exe'" -ErrorAction Stop |
                        ForEach-Object { $_.CommandLine })
                }
                foreach($command in $running.commands[$exe]){
                    if ($command -and $command.IndexOf($launch,[StringComparison]::OrdinalIgnoreCase) -ge 0) { return 'active' }
                }
                if (!(FileAvailable $item $running)) { return 'active' }
            }
            return 'ready'
        }
        # A shortcut to a personal document or folder follows the same activity checks.
        if ([IO.Path]::GetDirectoryName($target) -ne $desktop -or [IO.Path]::GetExtension($target) -eq '.lnk') { return 'unavailable' }
        return Eligibility $target $running
    } catch {
        if (($_.Exception.GetBaseException().HResult -band 0xFFFF) -in @(32,33)) { return 'active' }
        return 'unavailable'
    }
}

function RunningApps {
    $names = @{}
    $titles = [Collections.Generic.List[string]]::new()
    foreach ($process in [Diagnostics.Process]::GetProcesses()) {
        try {
            $names[$process.ProcessName] = $true
            if ($process.MainWindowTitle) { $titles.Add($process.MainWindowTitle) }
        } catch [InvalidOperationException] {
            # An exited process cannot still be using a document.
        } finally { $process.Dispose() }
    }
    $folders = @{}
    try {
        foreach ($window in $explorer.Windows()) {
            try {
                $folder = $window.Document.Folder.Self.Path
                if ($folder -and [IO.Path]::IsPathRooted($folder)) { $folders[$folder.TrimEnd('')] = $true }
            } catch { }
        }
    } catch { $folders = $null }
    return @{ names=$names; titles=$titles; folders=$folders; commands=@{} }
}

while ($null -ne ($line = [Console]::ReadLine())) {
    try {
        $req = ConvertFrom-Json -InputObject $line
        $running = if (!$req.positionsOnly -or $req.op -eq 'move') { RunningApps }
        $pet = [long]$req.pet
        $panel = [long]$req.panel
        if ($req.op -eq 'move') {
            if ((Eligibility $req.file $running) -ne 'ready') { throw 'Item is protected or currently in use' }
            $layout = [FishDesktopShell]::Move($req.layout.Hwnd,$req.layout.X,$req.layout.Y,$req.layout.StepX,$req.layout.StepY,
                $req.file,$desktop,$commonDesktop,$req.from.x,$req.from.y,$req.to.x,$req.to.y,$pet,$panel,[long]$req.overlay)
        } elseif ($req.op -eq 'snapshot') {
            $layout = [FishDesktopShell]::Snapshot($pet,$panel,[bool]$req.previewGeometry)
        } else { throw 'Unsupported operation' }
        $icons = @(
            foreach ($row in $layout.Icons) {
                $type = if ($req.iconTypes -or $req.includeTypes) { IconType $row.Path }
                $reason = if ($req.op -eq 'snapshot' -and !$req.positionsOnly -and (!$req.iconTypes -or $type -eq 'app')) { Eligibility $row.Path $running }
                $result = @{ id=$row.Id; file=$row.Path; x=$row.X; y=$row.Y; movable=($reason -eq 'ready'); reason=$reason }
                if ($type) { $result.type = $type }
                if ($row.Bounds) { $result.bounds = @{x=$row.Bounds.X;y=$row.Bounds.Y;width=$row.Bounds.Width;height=$row.Bounds.Height} }
                $result
            }
        )
        $value = @{
            Hwnd=$layout.Hwnd; X=$layout.X; Y=$layout.Y; StepX=$layout.StepX; StepY=$layout.StepY
            auto=$layout.Auto; visible=$layout.Visible; foreground=$layout.Foreground; icons=$icons
        }
        [Console]::WriteLine((ConvertTo-Json -InputObject @{ ok=$true; value=$value } -Depth 6 -Compress))
    } catch {
        [Console]::WriteLine((ConvertTo-Json -InputObject @{ ok=$false; error=$_.Exception.GetBaseException().Message } -Compress))
    }
}
