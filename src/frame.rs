use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use slint::winit_030::WinitWindowAccessor;
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    Graphics::Gdi::{
        CreateRectRgn, CreateRoundRectRgn, DeleteObject, GetWindowRgn, PtInRegion, SetWindowRgn,
    },
    UI::{
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::{WM_NCACTIVATE, WM_NCDESTROY, WM_NCPAINT},
    },
};

pub fn hwnd(window: &slint::Window) -> HWND {
    window
        .with_winit_window(|w| match w.window_handle().map(|handle| handle.as_raw()) {
            Ok(RawWindowHandle::Win32(handle)) => handle.hwnd.get() as HWND,
            _ => std::ptr::null_mut(),
        })
        .unwrap_or_default()
}

// Winit keeps the native caption styles for snap and resizing even on an
// undecorated HWND. Its non-client activation path can paint over Slint's
// toolbar when the native rounded region is present.
fn install(handle: HWND) -> bool {
    !handle.is_null() && unsafe { SetWindowSubclass(handle, Some(frame_proc), 1, 0) } != 0
}

// These private Windows theme messages bypass WM_NCPAINT. On a caption drag,
// the first arrives between WM_NCLBUTTONDOWN and SC_MOVE and would paint
// the system buttons and a horizontal rule over the Slint toolbar.
const WM_NCUAHDRAWCAPTION: u32 = 0x00AE;
const WM_NCUAHDRAWFRAME: u32 = 0x00AF;

unsafe extern "system" fn frame_proc(
    handle: HWND,
    msg: u32,
    wp: WPARAM,
    lp: LPARAM,
    id: usize,
    _data: usize,
) -> LRESULT {
    // Keep activation notifications flowing through winit for focus and IME.
    // -1 tells DefWindowProc not to repaint a native caption on activation.
    unsafe {
        match msg {
            WM_NCACTIVATE => DefSubclassProc(handle, msg, wp, -1),
            WM_NCPAINT | WM_NCUAHDRAWCAPTION | WM_NCUAHDRAWFRAME => 0,
            WM_NCDESTROY => {
                RemoveWindowSubclass(handle, Some(frame_proc), id);
                DefSubclassProc(handle, msg, wp, lp)
            }
            _ => DefSubclassProc(handle, msg, wp, lp),
        }
    }
}

#[derive(Default)]
pub struct Frame(Option<(i32, i32, i32)>);

impl Frame {
    pub fn update(&mut self, window: &slint::Window) {
        let size = window.size();
        if size.width == 0 || size.height == 0 || window.is_minimized() {
            return;
        }
        let radius = if window.is_maximized() {
            0
        } else {
            (12. * window.scale_factor()).round() as i32
        };
        let spec = (size.width as i32, size.height as i32, radius);
        if self.0 == Some(spec) {
            return;
        }
        let handle = hwnd(window);
        // The native window may be created only after the event loop starts.
        // Never apply a region before its non-client paint guard is active.
        if self.0.is_none() && !install(handle) {
            return;
        }
        if set_shape(handle, spec) {
            self.0 = Some(spec);
        }
    }
}

// A real window region also clips the hit-test area of the frameless software surface.
fn set_shape(handle: HWND, (width, height, radius): (i32, i32, i32)) -> bool {
    if handle.is_null() {
        return false;
    }
    unsafe {
        if radius == 0 {
            return SetWindowRgn(handle, std::ptr::null_mut(), 1) != 0;
        }
        let region = CreateRoundRectRgn(0, 0, width + 1, height + 1, 2 * radius, 2 * radius);
        if region.is_null() {
            return false;
        }
        if SetWindowRgn(handle, region, 1) == 0 {
            DeleteObject(region);
            return false;
        }
        // After success the system owns the region.
        true
    }
}

pub fn verify(window: &slint::Window) {
    let handle = hwnd(window);
    let size = window.size();
    let (w, h) = (size.width as i32, size.height as i32);
    let r = (window.scale_factor() * 12.).round() as i32;
    unsafe {
        let region = CreateRectRgn(0, 0, 0, 0);
        for pass in 0..2 {
            assert!(GetWindowRgn(handle, region) > 0);
            for (x, y) in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)] {
                assert_eq!(PtInRegion(region, x, y), 0)
            }
            for (x, y) in [(w / 2, 0), (0, h / 2), (w - 1, h / 2), (w / 2, h - 1)] {
                assert_ne!(PtInRegion(region, x, y), 0)
            }
            if pass == 0 {
                assert!(set_shape(handle, (w, h, 0)));
                assert_eq!(GetWindowRgn(handle, region), 0);
                assert!(set_shape(handle, (w, h, r)));
            }
        }
        DeleteObject(region);
    }
}
