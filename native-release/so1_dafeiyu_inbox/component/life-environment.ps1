# 只报告前台窗口的几何、进程号和状态，不读取标题、正文或截图。
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class FishForeground {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect r);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowLongW(IntPtr h, int index);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hwnd, System.Text.StringBuilder name, int count);
}
'@
[void][FishForeground]::SetThreadDpiAwarenessContext([IntPtr](-4))
$clock = [Diagnostics.Stopwatch]::StartNew()
$lastHandle = [IntPtr]::Zero
$serial = 0
$rect = New-Object FishForeground+Rect
$className = New-Object Text.StringBuilder 128
$previous = $null
$lastSent = 0
$activeUntil = 0
while ($true) {
  $handle = [FishForeground]::GetForegroundWindow()
  if ([FishForeground]::GetWindowRect($handle, [ref]$rect)) {
    if ($handle -ne $lastHandle) {
      # 同一进程可以有多个窗口。仅发本次采样进程内的切换序号，不传句柄。
      $lastHandle = $handle
      $serial++
      $ownerId = [uint32]0
      [void][FishForeground]::GetWindowThreadProcessId($handle, [ref]$ownerId)
      [void]$className.Clear()
      [void][FishForeground]::GetClassName($handle,$className,$className.Capacity)
      $class = $className.ToString()
      $desktop = $class -in @('Progman','WorkerW','SHELLDLL_DefView','SysListView32')
      $shell = $desktop -or $class -in @('Shell_TrayWnd','Shell_SecondaryTrayWnd','NotifyIconOverflowWindow','TaskListThumbnailWnd','#32768')
      $tool = ([FishForeground]::GetWindowLongW($handle,-20) -band 0x80) -ne 0
    }
    $ignore = $shell -or $tool -or [FishForeground]::IsIconic($handle) -or ![FishForeground]::IsWindowVisible($handle)
    $maximized = [FishForeground]::IsZoomed($handle)
    $now = $clock.ElapsedMilliseconds
    $signature = "$serial/$($rect.Left)/$($rect.Top)/$($rect.Right)/$($rect.Bottom)/$ignore/$maximized"
    if ($signature -ne $previous) {
      $previous = $signature
      $activeUntil = $now + 1000
    }
    # 移动后多报告一秒，供主进程确认窗口停稳。空闲时只发低频心跳。
    if ($now -le $activeUntil -or $now - $lastSent -ge 3000) {
      @{x=$rect.Left; y=$rect.Top; width=$rect.Right-$rect.Left; height=$rect.Bottom-$rect.Top
        pid=$ownerId; desktop=$desktop; serial=$serial; ignore=$ignore; maximized=$maximized} | ConvertTo-Json -Compress
      $lastSent = $now
    }
  }
  if ($clock.ElapsedMilliseconds -le $activeUntil) { Start-Sleep -Milliseconds 120 }
  else { Start-Sleep -Milliseconds 250 }
}
