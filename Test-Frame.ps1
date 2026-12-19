param([string]$Exe = "$PSScriptRoot\RuriRuri-Slint.exe")
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class FrameProbe {
 [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
 [DllImport("user32.dll")] public static extern IntPtr GetWindowDC(IntPtr h);
 [DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr h, IntPtr d);
 [DllImport("user32.dll")] public static extern IntPtr SendMessageW(IntPtr h,int msg,IntPtr wp,IntPtr lp);
 [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr h,int msg,IntPtr wp,IntPtr lp);
 [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after,int x,int y,int w,int height,int flags);
 [DllImport("user32.dll")] public static extern int GetDpiForWindow(IntPtr h);
 [DllImport("gdi32.dll")] public static extern uint GetPixel(IntPtr d,int x,int y);
 [StructLayout(LayoutKind.Sequential)] public struct RECT {public int x,y,r,b;}
 [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr dpi);
 [DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);
 public static int Width(IntPtr h) {
    RECT c; if(!GetClientRect(h,out c)) throw new Exception("Missing test window");
    return c.r;
 }
 public static int Mismatches(IntPtr h, bool right) {
    var scale=GetDpiForWindow(h)/96.0;
    var d=GetWindowDC(h);
    if(d==IntPtr.Zero) throw new Exception("Missing window DC");
    try {
        int n=0;
        // Both gutters should be solid #FAF8F5. Sample the system caption
        // boundary as well as the resize borders, excluding the corner arcs.
        foreach(double left in new double[]{3,12}) {
            int x=(int)Math.Round(left*scale);
            if(right) x=Width(h)-1-x;
            for(int y=(int)Math.Ceiling(12*scale);y<(int)(50*scale);y++){
                uint pixel=GetPixel(d,x,y);
                if(pixel==0xffffffffu)throw new Exception("Pixel outside the test window");
                if(pixel!=0xf5f8fa) n++;
            }
        }
        return n;
    } finally { ReleaseDC(h,d); }
 }
}
"@
$dir=Join-Path $PSScriptRoot 'target/frame-check'
New-Item -Type Directory -Path $dir -Force | Out-Null
$p=Start-Process -FilePath $Exe -ArgumentList '--benchmark' -WindowStyle Hidden -PassThru -WorkingDirectory $dir
try {
    Start-Sleep -Milliseconds 1150
    $p.Refresh()
    $h=$p.MainWindowHandle
    if($h -eq 0){throw 'Missing test window'}
    $dpi=[FrameProbe]::SetThreadDpiAwarenessContext(-4)
    $width=[FrameProbe]::Width($h)
    $screen=[FrameProbe]::GetSystemMetrics(0)
    $y=[FrameProbe]::GetSystemMetrics(1)-[int]([FrameProbe]::GetDpiForWindow($h)*0.75)
    # Move just the sampled side into the work area without taking focus.
    # WM_NCACTIVATE, WM_ENTERSIZEMOVE, WM_EXITSIZEMOVE and WM_NCPAINT
    # reproduce the native frame handling without moving the user's pointer.
    $errors=0
    foreach ($right in @($false,$true)) {
        $x=if($right){115-$width}else{$screen-115}
        [void][FrameProbe]::SetWindowPos($h,-1,$x,$y,0,0,17)
        Start-Sleep -Milliseconds 220
        $initial=[FrameProbe]::Mismatches($h,$right)
        if ($initial -ne 0 -and !$right) { throw "Expected solid title-bar background before moving. Changed pixels: $initial" }
        [void][FrameProbe]::SendMessageW($h,0x86,1,0)
        [void][FrameProbe]::SendMessageW($h,0x231,0,0)
        [void][FrameProbe]::SetWindowPos($h,0,($x-10),($y-10),0,0,21)
        [void][FrameProbe]::SendMessageW($h,0x232,0,0)
        Start-Sleep -Milliseconds 70
        $move=[FrameProbe]::Mismatches($h,$right)
        [void][FrameProbe]::SendMessageW($h,0x86,0,0)
        [void][FrameProbe]::SendMessageW($h,0x85,1,0)
        Start-Sleep -Milliseconds 100
        $blur=[FrameProbe]::Mismatches($h,$right)
        [void][FrameProbe]::SendMessageW($h,0x86,1,0)
        Start-Sleep -Milliseconds 60
        $restore=[FrameProbe]::Mismatches($h,$right)
        Write-Output "Changed pixels on $(if($right){'right'}else{'left'}) edge: initial=$initial move=$move deactivate=$blur reactivate=$restore"
        $errors+=$initial + $move + $blur + $restore
    }
    if ($errors -ne 0) {throw 'Native frame overwrote Slint pixels'}
}finally{
    if($dpi){[void][FrameProbe]::SetThreadDpiAwarenessContext($dpi)}
    if($h -and !$p.HasExited){[void][FrameProbe]::PostMessageW($h,0x10,0,0)}
    [void]$p.WaitForExit(3000)
}
