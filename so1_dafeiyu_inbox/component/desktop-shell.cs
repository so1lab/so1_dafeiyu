// Desktop icon positions through the Shell view, including Win11 views without a UIA item tree.
// Shell view pattern: https://devblogs.microsoft.com/oldnewthing/20130318-00/?p=4933/
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;

public static class FishDesktopShell {
    [StructLayout(LayoutKind.Sequential)] public struct Point { public int X,Y; }
    public sealed class Result { public int X,Y; public long Hwnd; public string Path; }
    public sealed class Icon {
        public string Id, Path;
        public int X,Y;
        public Bounds Bounds;
    }
    public sealed class Bounds { public int X,Y,Width,Height; }
    public sealed class Layout {
        public long Hwnd;
        public int X,Y,StepX,StepY;
        public bool Auto,Visible,Foreground;
        public List<Icon> Icons=new List<Icon>();
    }
    [ComImport,Guid("6d5140c1-7436-11ce-8034-00aa006009fa"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ServiceProvider { [PreserveSig] int QueryService(ref Guid service,ref Guid iid,out IntPtr value); }
    [ComImport,Guid("000214E2-0000-0000-C000-000000000046"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ShellBrowser {
        [PreserveSig] int GetWindow(out IntPtr hwnd);
        [PreserveSig] int ContextSensitiveHelp(bool enter);
        void InsertMenusSB();void SetMenuSB();void RemoveMenusSB();void SetStatusTextSB();void EnableModelessSB();
        void TranslateAcceleratorSB();void BrowseObject();void GetViewStateStream();void GetControlWindow();void SendControlMsg();
        [PreserveSig] int QueryActiveShellView(out IntPtr view);
    }
    [ComImport,Guid("000214E3-0000-0000-C000-000000000046"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ShellView { [PreserveSig] int GetWindow(out IntPtr hwnd); [PreserveSig] int ContextSensitiveHelp(bool enter); }
    [ComImport,Guid("cde725b0-ccc9-4519-917e-325d72fab4ce"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface FolderView {
        [PreserveSig] int GetCurrentViewMode(out uint mode);
        [PreserveSig] int SetCurrentViewMode(uint mode);
        [PreserveSig] int GetFolder(ref Guid iid,[MarshalAs(UnmanagedType.IUnknown)] out object folder);
        [PreserveSig] int Item(int index,out IntPtr pidl);
        [PreserveSig] int ItemCount(uint flags,out int count);
        void Items();void GetSelectionMarkedItem();void GetFocusedItem();
        [PreserveSig] int GetItemPosition(IntPtr pidl,out Point point);
        [PreserveSig] int GetSpacing(out Point point);
        [PreserveSig] int GetDefaultSpacing(out Point point);
        [PreserveSig] int GetAutoArrange();
        [PreserveSig] int SelectItem(int index,uint flags);
        [PreserveSig] int SelectAndPositionItems(uint count,ref IntPtr items,ref Point points,uint flags);
    }
    // Flatten IFolderView2's inherited slots for the CLR COM declaration.
    [ComImport,Guid("1af3a467-214f-4298-908e-06b03e0b39f9"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface FolderViewFlags {
        void GetCurrentViewMode();void SetCurrentViewMode();void GetFolder();void Item();void ItemCount();void Items();
        void GetSelectionMarkedItem();void GetFocusedItem();void GetItemPosition();void GetSpacing();
        void GetDefaultSpacing();void GetAutoArrange();void SelectItem();void SelectAndPositionItems();
        void SetGroupBy();void GetGroupBy();void SetViewProperty();void GetViewProperty();
        void SetTileViewProperties();void SetExtendedTileViewProperties();void SetText();
        [PreserveSig] int SetCurrentFolderFlags(uint mask,uint flags);
        [PreserveSig] int GetCurrentFolderFlags(out uint flags);
    }
    [ComImport,Guid("3cc974d2-b302-4d36-ad3e-06d93f695d3f"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface FolderViewOptions {
        [PreserveSig] int SetFolderViewOptions(uint mask,uint flags);
        [PreserveSig] int GetFolderViewOptions(out uint flags);
    }
    public sealed class Alignment {
        public bool Snap,CustomPosition;
    }
    const uint SnapToGrid=4,CustomPosition=2;

    public static Alignment DesktopAlignment(long expectedHwnd, bool change, bool snap, bool customPosition) {
        return Open<Alignment>((view,hwnd,parent)=>{
            if(expectedHwnd!=0 && expectedHwnd!=hwnd.ToInt64())
                throw new InvalidOperationException("Desktop view changed");
            var flags=(FolderViewFlags)view;
            var options=(FolderViewOptions)view;
            uint currentFlags,currentOptions;
            Check(flags.GetCurrentFolderFlags(out currentFlags));
            Check(options.GetFolderViewOptions(out currentOptions));
            if(change) {
                bool currentSnap=(currentFlags&SnapToGrid)!=0;
                bool currentCustom=(currentOptions&CustomPosition)!=0;
                try {
                    if(currentSnap!=snap) {
                        if(!currentCustom) {
                            int enable=options.SetFolderViewOptions(CustomPosition,CustomPosition);
                            if(enable<0 && enable!=unchecked((int)0x80004001))Check(enable);
                        }
                        int result=flags.SetCurrentFolderFlags(SnapToGrid,snap?SnapToGrid:0);
                        if(result<0)throw new InvalidOperationException("SetCurrentFolderFlags failed: 0x"+result.ToString("X8"));
                    }
                    Check(options.GetFolderViewOptions(out currentOptions));
                    if(((currentOptions&CustomPosition)!=0)!=customPosition)
                        Check(options.SetFolderViewOptions(CustomPosition,customPosition?CustomPosition:0));
                    Check(flags.GetCurrentFolderFlags(out currentFlags));
                    Check(options.GetFolderViewOptions(out currentOptions));
                    if(((currentFlags&SnapToGrid)!=0)!=snap || ((currentOptions&CustomPosition)!=0)!=customPosition)
                        throw new InvalidOperationException("Desktop alignment did not apply");
                }catch {
                    // Best effort; the caller also persists the original settings before writing.
                    options.SetFolderViewOptions(CustomPosition,CustomPosition);
                    flags.SetCurrentFolderFlags(SnapToGrid,currentSnap?SnapToGrid:0);
                    options.SetFolderViewOptions(CustomPosition,currentCustom?CustomPosition:0);
                    throw;
                }
            }
            return new Alignment {Snap=(currentFlags&SnapToGrid)!=0,CustomPosition=(currentOptions&CustomPosition)!=0};
        });
    }

    [DllImport("shell32")] static extern int SHGetIDListFromObject([MarshalAs(UnmanagedType.IUnknown)]object value,out IntPtr pidl);
    [DllImport("shell32")] static extern IntPtr ILCombine(IntPtr parent,IntPtr child);
    [DllImport("shell32")] static extern int SHGetNameFromIDList(IntPtr pidl,uint kind,out IntPtr name);
    [DllImport("shell32")] static extern void SHChangeNotify(
        int eventId,uint flags,[MarshalAs(UnmanagedType.LPWStr)]string item,IntPtr other);
    [DllImport("user32")] static extern bool ClientToScreen(IntPtr hwnd,ref Point point);
    [DllImport("user32")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32")] static extern IntPtr GetAncestor(IntPtr hwnd,uint flags);
    [DllImport("user32")] static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32",CharSet=CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent,IntPtr after,string type,string name);
    [DllImport("oleacc")] static extern int AccessibleObjectFromWindow(IntPtr hwnd,uint id,ref Guid iid,
        [MarshalAs(UnmanagedType.Interface)] out Accessibility.IAccessible accessible);
    [DllImport("user32")] static extern int GetClassName(IntPtr hwnd,System.Text.StringBuilder text,int capacity);
    static void Check(int hr){if(hr<0)Marshal.ThrowExceptionForHR(hr);}
    static void Release(object value){if(value!=null && Marshal.IsComObject(value))try{Marshal.ReleaseComObject(value);}catch{}}

    static T Open<T>(Func<FolderView,IntPtr,IntPtr,T> action) {
        object windows=null,desktop=null,browserObject=null,viewObject=null,folder=null;
        IntPtr browserPtr=IntPtr.Zero,viewPtr=IntPtr.Zero,parent=IntPtr.Zero;
        IntPtr dpi=SetThreadDpiAwarenessContext(new IntPtr(-4)); // Per-monitor V2, returning physical screen points.
        try {
            windows=Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("9BA05972-F6A8-11CF-A442-00A0C90A8F39")));
            dynamic shellWindows=windows;object location=0;object empty=null;int browserHwnd;
            desktop=shellWindows.FindWindowSW(ref location,ref empty,8,out browserHwnd,1);
            Guid service=new Guid("4C96BE40-915C-11CF-99D3-00AA004AE837"),browserId=new Guid("000214E2-0000-0000-C000-000000000046");
            Check(((ServiceProvider)desktop).QueryService(ref service,ref browserId,out browserPtr));
            browserObject=Marshal.GetObjectForIUnknown(browserPtr);
            Check(((ShellBrowser)browserObject).QueryActiveShellView(out viewPtr));
            viewObject=Marshal.GetObjectForIUnknown(viewPtr);FolderView view=(FolderView)viewObject;
            IntPtr hwnd;Check(((ShellView)viewObject).GetWindow(out hwnd));
            Guid folderId=new Guid("000214E6-0000-0000-C000-000000000046");
            Check(view.GetFolder(ref folderId,out folder));Check(SHGetIDListFromObject(folder,out parent));
            return action(view,hwnd,parent);
        } finally {
            if(parent!=IntPtr.Zero)Marshal.FreeCoTaskMem(parent);
            if(viewPtr!=IntPtr.Zero)Marshal.Release(viewPtr);
            if(browserPtr!=IntPtr.Zero)Marshal.Release(browserPtr);
            Release(folder);Release(viewObject);Release(browserObject);Release(desktop);Release(windows);
            if(dpi!=IntPtr.Zero)SetThreadDpiAwarenessContext(dpi);
        }
    }

    static string Name(IntPtr absolute,uint kind) {
        IntPtr value=IntPtr.Zero;
        try {return SHGetNameFromIDList(absolute,kind,out value)<0?null:Marshal.PtrToStringUni(value);}
        finally {if(value!=IntPtr.Zero)Marshal.FreeCoTaskMem(value);}
    }

    delegate bool Visit(Icon row,IntPtr child);
    static void Enumerate(FolderView view,IntPtr parent,Visit visit,bool strict) {
        int count;Check(view.ItemCount(2,out count));
        for(int index=0;index<count;index++) {
            IntPtr child=IntPtr.Zero,absolute=IntPtr.Zero;
            try {
                int hr=view.Item(index,out child);
                if(strict)Check(hr);
                if(hr<0 || child==IntPtr.Zero)continue;
                absolute=ILCombine(parent,child);
                if(absolute==IntPtr.Zero)throw new InvalidOperationException("Cannot resolve desktop item");
                string file=Name(absolute,0x80058000); // SIGDN_FILESYSPATH
                string id=file ?? Name(absolute,0x80028000); // An absolute parsing name also identifies virtual icons.
                Point point;hr=view.GetItemPosition(child,out point);
                if(strict)Check(hr);
                if(hr<0)continue;
                if(visit(new Icon {Id=id,Path=file,X=point.X,Y=point.Y},child))return;
            } finally {
                if(absolute!=IntPtr.Zero)Marshal.FreeCoTaskMem(absolute);
                if(child!=IntPtr.Zero)Marshal.FreeCoTaskMem(child);
            }
        }
    }

    public static Result Locate(string target) {
        return Open<Result>((view,hwnd,parent)=>{
            Result result=null;
            Enumerate(view,parent,(row,child)=>{
                if(!String.Equals(row.Path,target,StringComparison.OrdinalIgnoreCase))return false;
                Point point=new Point {X=row.X+32,Y=row.Y+24};
                ClientToScreen(hwnd,ref point);
                result=new Result {X=point.X,Y=point.Y,Hwnd=hwnd.ToInt64(),Path=row.Path};
                return true;
            },false);
            return result;
        });
    }

    static bool IsDesktopForeground(IntPtr hwnd,long pet,long panel,long[] petWindows) {
        IntPtr fg=GetAncestor(GetForegroundWindow(),2);
        if(fg==IntPtr.Zero || fg==GetAncestor(hwnd,2) || fg.ToInt64()==pet || fg.ToInt64()==panel || PetWindow(fg,petWindows))return true;
        var name=new System.Text.StringBuilder(64);
        GetClassName(fg,name,name.Capacity);
        return name.ToString()=="Progman" || name.ToString()=="WorkerW";
    }

    static Layout Read(FolderView view,IntPtr hwnd,IntPtr parent,long pet,long panel,long[] petWindows) {
        Point origin=new Point(),spacing;
        if(!ClientToScreen(hwnd,ref origin))throw new InvalidOperationException("Desktop view unavailable");
        int auto=view.GetAutoArrange();Check(auto);
        // Some Shell views return S_FALSE for GetSpacing even when default spacing is available.
        if(view.GetSpacing(out spacing)!=0 || spacing.X<=0 || spacing.Y<=0)Check(view.GetDefaultSpacing(out spacing));
        var layout=new Layout {Hwnd=hwnd.ToInt64(),X=origin.X,Y=origin.Y,StepX=spacing.X,StepY=spacing.Y,
            Auto=auto==0,Visible=IsWindowVisible(hwnd),Foreground=IsDesktopForeground(hwnd,pet,panel,petWindows)};
        Enumerate(view,parent,(row,child)=>{layout.Icons.Add(row);return false;},true);
        return layout;
    }

    // Read measured list item rectangles through Windows accessibility.
    // Match by physical position because accessibility child IDs and Shell indices can be ordered differently.
    static void MeasureIcons(Layout layout,IntPtr hwnd) {
        IntPtr list=FindWindowEx(hwnd,IntPtr.Zero,"SysListView32",null);
        if(list==IntPtr.Zero)return;
        Accessibility.IAccessible accessible=null;
        try {
            Guid iid=new Guid("618736e0-3c3d-11cf-810c-00aa00389b71");
            if(AccessibleObjectFromWindow(list,0xFFFFFFFC,ref iid,out accessible)<0 || accessible==null)return;
            var rectangles=new List<Bounds>();
            int count=Math.Min(accessible.accChildCount,layout.Icons.Count+32);
            for(int child=1;child<=count;child++) {
                try {
                    int x,y,w,h;
                    accessible.accLocation(out x,out y,out w,out h,child);
                    if(w>0 && h>0 && w<=layout.StepX*2 && h<=layout.StepY*2)
                        rectangles.Add(new Bounds {X=x-layout.X,Y=y-layout.Y,Width=w,Height=h});
                } catch(COMException) {} catch(ArgumentException) {}
            }
            foreach(Icon icon in layout.Icons) {
                Bounds best=null;
                double distance=Double.MaxValue;
                foreach(Bounds rect in rectangles) {
                    double dx=Math.Abs(rect.X+rect.Width*.5-(icon.X+layout.StepX*.40));
                    double dy=Math.Abs(rect.Y-icon.Y);
                    double score=dx+dy;
                    if(dx<layout.StepX*.40 && dy<layout.StepY*.30 && score<distance) {
                        best=rect;distance=score;
                    }
                }
                if(best!=null){icon.Bounds=best;rectangles.Remove(best);}
            }
        } catch(COMException) {} catch(InvalidCastException) {}
        finally {Release(accessible);}
    }

    public static void NotifyDesktopUpdated(string desktop) {
        // SHCNE_UPDATEDIR and SHCNF_PATHW | SHCNF_FLUSHNOWAIT.
        SHChangeNotify(0x1000,0x2005,desktop,IntPtr.Zero);
    }

    public static Layout Snapshot(long pet,long panel,bool previewGeometry,long[] petWindows) {
        return Open<Layout>((view,hwnd,parent)=>{
            Layout layout=Read(view,hwnd,parent,pet,panel,petWindows);
            if(previewGeometry)MeasureIcons(layout,hwnd);
            return layout;
        });
    }

    static bool PetWindow(IntPtr hwnd,long[] petWindows) {
        return petWindows!=null && Array.IndexOf(petWindows,hwnd.ToInt64())>=0;
    }

    static bool Uncovered(IntPtr hwnd,Layout layout,int x,int y,long pet,long panel,long overlay,long[] petWindows) {
        var point=new Point {X=layout.X+x+layout.StepX/2,Y=layout.Y+y+layout.StepY/3};
        var root=GetAncestor(WindowFromPoint(point),2);
        return root==GetAncestor(hwnd,2) || root.ToInt64()==pet || root.ToInt64()==panel || root.ToInt64()==overlay || PetWindow(root,petWindows);
    }

    public static Layout Move(long expectedHwnd,int originX,int originY,int stepX,int stepY,
        string file,string desktop,string commonDesktop,int x,int y,int toX,int toY,long pet,long panel,long overlay,bool requireFreePosition,long[] petWindows) {
        return Open<Layout>((view,hwnd,parent)=>{
            Layout layout=Read(view,hwnd,parent,pet,panel,petWindows);
            if(layout.Hwnd!=expectedHwnd || layout.X!=originX || layout.Y!=originY ||
                layout.StepX!=stepX || layout.StepY!=stepY || layout.Auto)
                throw new InvalidOperationException("Desktop grid changed");
            if(!layout.Visible || !layout.Foreground)
                throw new InvalidOperationException("Desktop foreground changed");
            if(requireFreePosition) {
                uint flags;
                Check(((FolderViewFlags)view).GetCurrentFolderFlags(out flags));
                if((flags&SnapToGrid)!=0)throw new InvalidOperationException("Desktop grid changed");
            }
            if(GetAsyncKeyState(1)<0 || GetAsyncKeyState(2)<0)
                throw new InvalidOperationException("Mouse button is down");
            string folder=Path.GetDirectoryName(file);
            bool personal=String.Equals(folder,desktop,StringComparison.OrdinalIgnoreCase);
            bool commonLink=String.Equals(folder,commonDesktop,StringComparison.OrdinalIgnoreCase) &&
                String.Equals(Path.GetExtension(file),".lnk",StringComparison.OrdinalIgnoreCase);
            if((!personal && !commonLink) ||
                !(File.Exists(file) || Directory.Exists(file)) || (File.GetAttributes(file)&(FileAttributes.Hidden|FileAttributes.System|
                FileAttributes.ReparsePoint|FileAttributes.Offline))!=0)
                throw new InvalidOperationException("Item is outside the allowed desktop");
            if(!Uncovered(hwnd,layout,x,y,pet,panel,overlay,petWindows) || !Uncovered(hwnd,layout,toX,toY,pet,panel,overlay,petWindows))
                throw new InvalidOperationException("Desktop icon is obscured");
            foreach(Icon icon in layout.Icons) {
                if(String.Equals(icon.Path,file,StringComparison.OrdinalIgnoreCase))continue;
                if(Math.Abs((long)icon.X-toX)*2<stepX && Math.Abs((long)icon.Y-toY)*2<stepY)
                    throw new InvalidOperationException("Destination cell is occupied");
            }
            Icon moved=null;
            bool confirmed=false;
            Enumerate(view,parent,(row,child)=>{
                if(!String.Equals(row.Path,file,StringComparison.OrdinalIgnoreCase))return false;
                if(row.X!=x || row.Y!=y)throw new InvalidOperationException("Item was moved outside this task");
                // Passing POSITIONITEM only preserves the existing selection.
                Point target=new Point {X=toX,Y=toY};
                Check(view.SelectAndPositionItems(1,ref child,ref target,0x80));
                Point actual;
                confirmed=view.GetItemPosition(child,out actual)>=0 && actual.X==toX && actual.Y==toY;
                if(confirmed){row.X=actual.X;row.Y=actual.Y;}
                moved=row;
                return true;
            },true);
            if(moved==null)throw new InvalidOperationException("Item is no longer visible");
            if(!confirmed)return Read(view,hwnd,parent,pet,panel,petWindows);
            // The caller journals this icon immediately and verifies the full layout once at the end.
            layout.Icons.Clear();
            layout.Icons.Add(moved);
            return layout;
        });
    }
}
