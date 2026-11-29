use super::{AlertLine, MonitorAction, MonitorStatus};
use std::{
    sync::{Arc, Mutex, mpsc},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};
use veilox_core::{MAX_INPUT_BYTES, find_matching_lines};
use windows::{
    Win32::{
        Foundation::{CloseHandle, HWND, RECT, VARIANT_FALSE},
        System::{
            Com::{
                CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx,
                CoUninitialize,
            },
            Threading::{
                OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
                QueryFullProcessImageNameW,
            },
            Variant::{VT_BOOL, VariantClear},
        },
        UI::{
            Accessibility::{
                CUIAutomation8, IUIAutomation2, IUIAutomationElement,
                IUIAutomationLegacyIAccessiblePattern, IUIAutomationTextEditPattern,
                IUIAutomationTextPattern, IUIAutomationTextRange, IUIAutomationValuePattern,
                ROLE_SYSTEM_TEXT, UIA_CustomControlTypeId, UIA_DocumentControlTypeId,
                UIA_EditControlTypeId, UIA_GroupControlTypeId, UIA_IsReadOnlyAttributeId,
                UIA_LegacyIAccessiblePatternId, UIA_PaneControlTypeId, UIA_TextControlTypeId,
                UIA_TextEditPatternId, UIA_TextPatternId, UIA_ValuePatternId,
            },
            WindowsAndMessaging::{
                GetForegroundWindow, GetWindowThreadProcessId, STATE_SYSTEM_PROTECTED,
                STATE_SYSTEM_READONLY,
            },
        },
    },
    core::{BSTR, PWSTR},
};

const ALERT_LABEL: &str = "prompt-alert";
const PICK_TIME: Duration = Duration::from_secs(10);
const POLL_INTERVAL: Duration = Duration::from_millis(420);
const MAX_ALERT_LINES: usize = 4;
const MAX_EDITOR_ANCESTORS: usize = 4;
const EDITOR_CONTROL_TYPES: [windows::Win32::UI::Accessibility::UIA_CONTROLTYPE_ID; 5] = [
    UIA_EditControlTypeId,
    UIA_DocumentControlTypeId,
    UIA_GroupControlTypeId,
    UIA_CustomControlTypeId,
    UIA_PaneControlTypeId,
];

struct Monitor {
    requests: mpsc::Sender<Request>,
    status: Arc<Mutex<MonitorStatus>>,
}

enum Request {
    Arm,
    Confirm(&'static str),
    Stop,
}

struct Target {
    element: IUIAutomationElement,
    window: HWND,
    process: u32,
    program: String,
}

enum Session {
    Idle,
    Picking(Instant),
    Chosen(Target),
    Active(Target, &'static str),
}

pub(super) fn setup(app: &AppHandle) {
    let (requests, receiver) = mpsc::channel();
    let status = Arc::new(Mutex::new(MonitorStatus {
        state: "idle",
        ..Default::default()
    }));
    app.manage(Monitor {
        requests,
        status: Arc::clone(&status),
    });
    let handle = app.clone();
    if std::thread::Builder::new()
        .name("veilox-prompt-monitor".into())
        .spawn(move || run(&handle, &receiver, &status))
        .is_err()
    {
        let state = app.state::<Monitor>();
        if let Ok(mut status) = state.status.lock() {
            status.state = "unavailable";
        }
    }
}

pub(super) fn status(app: &AppHandle) -> MonitorStatus {
    app.try_state::<Monitor>()
        .and_then(|monitor| monitor.status.lock().ok().map(|value| value.clone()))
        .unwrap_or(MonitorStatus {
            state: "unavailable",
            ..Default::default()
        })
}

pub(super) fn control(
    app: AppHandle,
    action: MonitorAction,
    vietnamese: bool,
) -> Result<(), &'static str> {
    let monitor = app.try_state::<Monitor>().ok_or("unavailable")?;
    let stopping = matches!(action, MonitorAction::Stop);
    let request = match action {
        MonitorAction::Arm => Request::Arm,
        MonitorAction::Confirm => {
            if status(&app).state != "chosen" {
                return Err("no_target");
            }
            if app.get_webview_window(ALERT_LABEL).is_none() {
                let window = WebviewWindowBuilder::new(
                    &app,
                    ALERT_LABEL,
                    WebviewUrl::App("index.html?prompt-alert".into()),
                )
                .title("VEILOX")
                .inner_size(330.0, 160.0)
                .resizable(false)
                .decorations(false)
                .focusable(false)
                .focused(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .visible(false)
                .build()
                .map_err(|_| "alert_unavailable")?;
                if window.set_ignore_cursor_events(true).is_err() {
                    let _ = window.close();
                    return Err("alert_unavailable");
                }
            }
            Request::Confirm(if vietnamese { "vi" } else { "en" })
        }
        MonitorAction::Stop => Request::Stop,
    };
    monitor.requests.send(request).map_err(|_| "unavailable")?;
    if stopping && let Some(window) = app.get_webview_window(ALERT_LABEL) {
        let _ = window.close();
    }
    Ok(())
}

struct Apartment;

impl Drop for Apartment {
    fn drop(&mut self) {
        // This value lives on the thread that initialized COM.
        unsafe { CoUninitialize() };
    }
}

fn run(app: &AppHandle, receiver: &mpsc::Receiver<Request>, status: &Mutex<MonitorStatus>) {
    // The apartment and provider interfaces never leave this dedicated thread.
    let Ok((_apartment, automation)) = open_automation() else {
        publish(
            status,
            MonitorStatus {
                state: "unavailable",
                ..Default::default()
            },
        );
        return;
    };

    let mut session = Session::Idle;
    loop {
        let request = match &session {
            Session::Idle | Session::Chosen(_) => receiver
                .recv()
                .map_err(|_| mpsc::RecvTimeoutError::Disconnected),
            _ => receiver.recv_timeout(POLL_INTERVAL),
        };
        let mut update = MonitorStatus {
            state: "idle",
            ..Default::default()
        };
        match request {
            Ok(Request::Arm) => {
                session = Session::Picking(Instant::now() + PICK_TIME);
                update.state = "arming";
                update.seconds = PICK_TIME.as_secs();
            }
            Ok(Request::Confirm(locale)) => {
                if let Session::Chosen(target) = session {
                    update.state = "paused";
                    update.program = Some(target.program.clone());
                    update.locale = locale;
                    session = Session::Active(target, locale);
                } else {
                    continue;
                }
            }
            Ok(Request::Stop) => session = Session::Idle,
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => match &session {
                Session::Picking(deadline) => {
                    if let Some(remaining) = deadline.checked_duration_since(Instant::now()) {
                        update.state = "arming";
                        update.seconds = remaining.as_millis().div_ceil(1000) as u64;
                    } else if let Some(target) = choose(&automation) {
                        update.state = "chosen";
                        update.program = Some(target.program.clone());
                        session = Session::Chosen(target);
                    } else {
                        update.state = "noTarget";
                        session = Session::Idle;
                    }
                }
                Session::Active(target, locale) => {
                    let (next, bounds) = scan(&automation, target, locale);
                    publish(status, next);
                    show_alert(app, bounds);
                    continue;
                }
                _ => continue,
            },
        }
        publish(status, update);
        show_alert(app, None);
    }
}

fn open_automation() -> windows::core::Result<(Apartment, IUIAutomation2)> {
    unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
        let apartment = Apartment;
        let automation: IUIAutomation2 =
            CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER)?;
        automation.SetConnectionTimeout(900)?;
        automation.SetTransactionTimeout(900)?;
        Ok((apartment, automation))
    }
}

fn publish(status: &Mutex<MonitorStatus>, next: MonitorStatus) {
    if let Ok(mut value) = status.lock() {
        *value = next;
    }
}

fn foreground() -> Option<(HWND, u32)> {
    // Reading the foreground handle and its owning process does not access window content.
    unsafe {
        let window = GetForegroundWindow();
        let mut process = 0;
        if window.0.is_null()
            || GetWindowThreadProcessId(window, Some(&mut process)) == 0
            || process == 0
            || process == std::process::id()
        {
            return None;
        }
        Some((window, process))
    }
}

enum PromptReader {
    Range(IUIAutomationTextRange),
    Value(IUIAutomationValuePattern),
    Legacy(IUIAutomationLegacyIAccessiblePattern),
}

impl PromptReader {
    fn read(&self) -> windows::core::Result<BSTR> {
        unsafe {
            match self {
                Self::Range(range) => range.GetText((MAX_INPUT_BYTES + 1) as i32),
                Self::Value(value) => value.CurrentValue(),
                Self::Legacy(legacy) => legacy.CurrentValue(),
            }
        }
    }
}

fn is_writable_range(range: &IUIAutomationTextRange) -> bool {
    unsafe {
        let Ok(mut attribute) = range.GetAttributeValue(UIA_IsReadOnlyAttributeId) else {
            return false;
        };
        let value = &*attribute.Anonymous.Anonymous;
        let writable = value.vt == VT_BOOL && value.Anonymous.boolVal == VARIANT_FALSE;
        // Mixed and unsupported attributes can own an IUnknown even though we reject them.
        let _ = VariantClear(&mut attribute);
        writable
    }
}

fn prompt_reader(element: &IUIAutomationElement) -> Option<PromptReader> {
    unsafe {
        if !element.CurrentIsKeyboardFocusable().ok()?.as_bool() {
            return None;
        }
        let kind = element.CurrentControlType().ok()?;
        if !EDITOR_CONTROL_TYPES.contains(&kind) {
            return None;
        }
        // Text ranges preserve line breaks in rich web editors. The check reads only metadata.
        if let Ok(range) = element
            .GetCurrentPatternAs::<IUIAutomationTextEditPattern>(UIA_TextEditPatternId)
            .and_then(|text| text.DocumentRange())
        {
            return Some(PromptReader::Range(range));
        }
        if let Ok(range) = element
            .GetCurrentPatternAs::<IUIAutomationTextPattern>(UIA_TextPatternId)
            .and_then(|text| text.DocumentRange())
            && is_writable_range(&range)
        {
            return Some(PromptReader::Range(range));
        }
        if let Ok(value) =
            element.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId)
            && value.CurrentIsReadOnly().is_ok_and(|flag| !flag.as_bool())
        {
            return Some(PromptReader::Value(value));
        }
        let legacy = element
            .GetCurrentPatternAs::<IUIAutomationLegacyIAccessiblePattern>(
                UIA_LegacyIAccessiblePatternId,
            )
            .ok()?;
        if legacy.CurrentRole().ok()? == ROLE_SYSTEM_TEXT
            && legacy.CurrentState().ok()? & (STATE_SYSTEM_READONLY | STATE_SYSTEM_PROTECTED) == 0
        {
            return Some(PromptReader::Legacy(legacy));
        }
        None
    }
}

fn focused_editor(
    automation: &IUIAutomation2,
    selected: Option<&IUIAutomationElement>,
) -> Option<(IUIAutomationElement, PromptReader)> {
    unsafe {
        let mut element = automation.GetFocusedElement().ok()?;
        let provider = element.CurrentProcessId().ok()?;
        if provider <= 0
            || provider as u32 == std::process::id()
            || !element.CurrentHasKeyboardFocus().ok()?.as_bool()
        {
            return None;
        }
        for depth in 0..=MAX_EDITOR_ANCESTORS {
            if element.CurrentProcessId().ok()? != provider
                || element.CurrentIsPassword().ok()?.as_bool()
                || !element.CurrentIsEnabled().ok()?.as_bool()
            {
                return None;
            }
            let matches_selection = match selected {
                Some(target) => automation.CompareElements(&element, target).ok()?.as_bool(),
                None => true,
            };
            if matches_selection && let Some(reader) = prompt_reader(&element) {
                return Some((element, reader));
            }
            // Only follow structural nodes to their editor, never jump to a sibling or follow a button/link.
            let kind = element.CurrentControlType().ok()?;
            if depth == MAX_EDITOR_ANCESTORS
                || kind == UIA_DocumentControlTypeId
                || (kind != UIA_TextControlTypeId && !EDITOR_CONTROL_TYPES.contains(&kind))
            {
                return None;
            }
            element = automation
                .RawViewWalker()
                .ok()?
                .GetParentElement(&element)
                .ok()?;
        }
        None
    }
}

fn choose(automation: &IUIAutomation2) -> Option<Target> {
    let (window, process) = foreground()?;
    let (element, _) = focused_editor(automation, None)?;
    if foreground()? != (window, process) {
        return None;
    }
    Some(Target {
        element,
        window,
        process,
        program: program_name(process),
    })
}

fn program_name(process: u32) -> String {
    // The handle is used solely to retrieve the executable basename for consent.
    unsafe {
        let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process) else {
            return format!("PID {process}");
        };
        let mut name = [0u16; 512];
        let mut length = name.len() as u32;
        let fetched = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            PWSTR(name.as_mut_ptr()),
            &mut length,
        );
        let _ = CloseHandle(handle);
        if fetched.is_ok() {
            let path = String::from_utf16_lossy(&name[..length as usize]);
            return path.rsplit('\\').next().unwrap_or(&path).to_owned();
        }
        format!("PID {process}")
    }
}

fn focused_target(
    automation: &IUIAutomation2,
    target: &Target,
) -> Option<(IUIAutomationElement, PromptReader)> {
    if foreground()? != (target.window, target.process) {
        return None;
    }
    let editor = focused_editor(automation, Some(&target.element))?;
    (foreground()? == (target.window, target.process)).then_some(editor)
}

fn scan(
    automation: &IUIAutomation2,
    target: &Target,
    locale: &'static str,
) -> (MonitorStatus, Option<RECT>) {
    let mut update = MonitorStatus {
        state: "paused",
        program: Some(target.program.clone()),
        locale,
        ..Default::default()
    };
    let Some((element, reader)) = focused_target(automation, target) else {
        return (update, None);
    };
    let text = reader.read();
    if focused_target(automation, target).is_none() {
        return (update, None);
    }
    let Ok(text) = text else {
        update.state = "unavailable";
        return (update, None);
    };
    if text.len() > MAX_INPUT_BYTES {
        update.state = "tooLarge";
        return (update, None);
    }
    let text = text.to_string().replace("\r\n", "\n").replace('\r', "\n");
    let Ok(lines) = find_matching_lines(&text) else {
        update.state = "tooLarge";
        return (update, None);
    };
    update.state = "watching";
    update.truncated = lines.len() > MAX_ALERT_LINES;
    update.lines = lines
        .into_iter()
        .take(MAX_ALERT_LINES)
        .map(|(line, rule)| AlertLine {
            line,
            rule_id: rule.as_str(),
        })
        .collect();
    let bounds = if update.lines.is_empty() {
        None
    } else {
        unsafe { element.CurrentBoundingRectangle().ok() }
    };
    (update, bounds)
}

fn show_alert(app: &AppHandle, bounds: Option<RECT>) {
    let Some(window) = app.get_webview_window(ALERT_LABEL) else {
        return;
    };
    if let Some(bounds) = bounds {
        let origin = window
            .monitor_from_point(f64::from(bounds.left), f64::from(bounds.top))
            .ok()
            .flatten();
        if let (Some(monitor), Ok(size)) = (origin, window.outer_size()) {
            let area = monitor.work_area();
            let x = area.position.x
                + (area.size.width.saturating_sub(size.width) as i32)
                    .saturating_sub(16)
                    .max(0);
            let y = area.position.y + 16;
            let _ = window.set_position(PhysicalPosition::new(x, y));
        }
        if !window.is_visible().unwrap_or(false) {
            let _ = window.show();
        }
    } else if window.is_visible().unwrap_or(false) {
        let _ = window.hide();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::{
        Win32::{
            Foundation::{LPARAM, WPARAM},
            System::Threading::GetCurrentThreadId,
            UI::WindowsAndMessaging::{
                CreateWindowExW, DestroyWindow, DispatchMessageW, ES_MULTILINE, GetMessageW, MSG,
                PostThreadMessageW, SetWindowTextW, WINDOW_STYLE, WM_QUIT, WS_EX_NOACTIVATE,
                WS_POPUP,
            },
        },
        core::w,
    };

    #[test]
    fn detects_an_added_key_on_line_two_and_clears_after_removal_in_a_windows_edit_provider() {
        let (sender, receiver) = mpsc::sync_channel(0);
        let fixture = std::thread::spawn(move || unsafe {
            let handle = CreateWindowExW(
                WS_EX_NOACTIVATE,
                w!("EDIT"),
                w!("Check checkout"),
                WS_POPUP | WINDOW_STYLE(ES_MULTILINE as u32),
                0,
                0,
                320,
                160,
                None,
                None,
                None,
                None,
            )
            .unwrap();
            sender
                .send((handle.0 as isize, GetCurrentThreadId()))
                .unwrap();
            let mut message = MSG::default();
            while GetMessageW(&mut message, None, 0, 0).0 > 0 {
                DispatchMessageW(&message);
            }
            DestroyWindow(handle).unwrap();
        });
        let (handle, thread_id) = receiver.recv_timeout(Duration::from_secs(5)).unwrap();
        let handle = HWND(handle as *mut _);
        let result = (|| -> windows::core::Result<_> {
            let (_apartment, automation) = open_automation()?;
            let element = unsafe { automation.ElementFromHandle(handle)? };
            let read_text = || {
                prompt_reader(&element)
                    .expect("the Windows edit provider must expose writable text")
                    .read()
            };
            let initial = read_text()?;
            unsafe {
                SetWindowTextW(
                    handle,
                    w!("Check checkout\r\nAPI_KEY=fixture-ui-automation-key"),
                )?
            };
            let with_key = read_text()?;
            unsafe { SetWindowTextW(handle, w!("Check checkout"))? };
            Ok((initial, with_key, read_text()?))
        })();
        unsafe { PostThreadMessageW(thread_id, WM_QUIT, WPARAM(0), LPARAM(0)) }.unwrap();
        fixture.join().unwrap();
        let (initial, with_key, after_removal) = result.unwrap();
        let lines = |text: BSTR| {
            let text = text.to_string().replace("\r\n", "\n");
            find_matching_lines(&text)
                .unwrap()
                .into_iter()
                .collect::<Vec<_>>()
        };
        assert!(lines(initial).is_empty());
        assert_eq!(
            lines(with_key),
            [(2, veilox_core::RuleId::ApiKeyAssignment)]
        );
        assert!(lines(after_removal).is_empty());
    }
}
