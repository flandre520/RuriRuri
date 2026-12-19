param([string]$Exe = "$PSScriptRoot\RuriRuri-Slint.exe")
$ErrorActionPreference = 'Stop'
# Interactive Windows desktop test. Only mouse-down over the disposable process.
Add-Type -TypeDefinition @"
using System;
using System.Threading;
using System.Runtime.InteropServices;
public static class DragProbe {
 [StructLayout(LayoutKind.Sequential)] public struct RECT {public int x,y,r,b;}
 [StructLayout(LayoutKind.Sequential)] public struct POINT {public int x,y;}
 [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
 [DllImport("user32.dll")] static extern IntPtr GetWindowDC(IntPtr h);
 [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr d);
 [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr h,int msg,IntPtr wp,IntPtr lp);
 [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after,int x,int y,int w,int height,int flags);
 [DllImport("user32.dll")] static extern int GetDpiForWindow(IntPtr h);
 [DllImport("gdi32.dll")] static extern uint GetPixel(IntPtr d,int x,int y);
 [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr dpi);
 [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
 [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT pos);
 [DllImport("user32.dll")] static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT pos);
 [DllImport("user32.dll")] static extern short GetAsyncKeyState(int k);
 [DllImport("user32.dll")] static extern void mouse_event(uint flags,int x,int y,uint buttons,UIntPtr extra);
 static uint[] Pixels(IntPtr h) {
    double scale=GetDpiForWindow(h)/96.0;
    var d=GetWindowDC(h);
    if(d==IntPtr.Zero) throw new Exception("Window DC unavailable");
    try {
        RECT r; GetWindowRect(h,out r);
        int w=r.r-r.x;
        int bottom=(int)(scale*35);
        uint[] samples=new uint[bottom*5]; int i=0;
        foreach(int x in new int[]{(int)(12*scale),(int)(76*scale),w-(int)(11*scale),w-(int)(30*scale),w-(int)(55*scale)}){
            for(int y=(int)(scale*10);y<bottom;y++){
                uint pixel=GetPixel(d,x,y);
                if(pixel==0xffffffffu)throw new Exception("Sample outside window");
                samples[i++]=pixel;
            }
        }
        return samples;
    } finally { ReleaseDC(h,d); }
 }
 static int Diff(uint[] baseline,IntPtr h){
    uint[] next=Pixels(h);
    int n=0;
    for(int i=0;i<next.Length;i++) if(next[i]!=baseline[i]) n++;
    return n;
 }
 public static void Drag(IntPtr h) {
    var prev=SetThreadDpiAwarenessContext((IntPtr)(-4));
    bool held=false, moved=false;
    POINT origin; GetCursorPos(out origin);
    try {
        RECT rect; GetWindowRect(h,out rect);
        int width=rect.r-rect.x;
        if(width<1000)throw new Exception("Unexpected test window");
        int left=(GetSystemMetrics(0)-width)/2, top=GetSystemMetrics(1)-205;
        if(!SetWindowPos(h,(IntPtr)(-1),left,top,0,0,17))throw new Exception("Position failed");
        Thread.Sleep(250);
        GetWindowRect(h,out rect);
        double scale=GetDpiForWindow(h)/96.0;
        var p=new POINT{x=rect.x+(int)(150*scale),y=rect.y+(int)(26*scale)};
        if(GetAsyncKeyState(1)<0 || GetAsyncKeyState(2)<0 || WindowFromPoint(p)!=h)
            throw new Exception("Test window not available or pointer busy");
        SetCursorPos(p.x,p.y); moved=true; Thread.Sleep(70);
        var before=Pixels(h);
        POINT cur; GetCursorPos(out cur);
        if(WindowFromPoint(cur)!=h || cur.x!=p.x || cur.y!=p.y) throw new Exception("Pointer moved");
        mouse_event(2,0,0,0,UIntPtr.Zero); held=true;
        Thread.Sleep(75);
        int down=Diff(before,h),during=0;
        for(int i=1;i<=6;i++){
            SetCursorPos(p.x+12*i,p.y-6*i); Thread.Sleep(38);
            during=Math.Max(during,Diff(before,h));
        }
        mouse_event(4,0,0,0,UIntPtr.Zero); held=false;
        Thread.Sleep(95);
        int after=Diff(before,h);
        RECT final; GetWindowRect(h,out final);
        Console.WriteLine("Window delta=({0},{1}), changed toolbar pixels: down={2} drag={3} release={4}",final.x-rect.x,final.y-rect.y,down,during,after);
        if(Math.Abs(final.x-rect.x)<25)throw new Exception("Window did not follow pointer");
        if(down+after+during>0)throw new Exception("Title bar changed during drag");
    } finally {
        if(held) mouse_event(4,0,0,0,UIntPtr.Zero);
        if(moved) SetCursorPos(origin.x,origin.y);
        SetThreadDpiAwarenessContext(prev);
    }
 }
}
"@
$dir=Join-Path $PSScriptRoot 'target/drag-check'
New-Item -Type Directory -Path $dir -Force | Out-Null
$p=Start-Process -FilePath $Exe -ArgumentList '--benchmark' -WindowStyle Hidden -PassThru -WorkingDirectory $dir
try {
    Start-Sleep -Milliseconds 1100
    $p.Refresh()
    $h=$p.MainWindowHandle
    if($h -eq 0){throw 'Missing test window'}
    [DragProbe]::Drag($h)
}finally{
    if($h -and !$p.HasExited){[void][DragProbe]::PostMessageW($h,0x10,0,0)}
    [void]$p.WaitForExit(3000)
}
