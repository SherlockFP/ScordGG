#![windows_subsystem = "windows"]
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoop},
    window::{Icon, WindowBuilder},
};
use url::Url;
use wry::{NewWindowResponse, WebContext, WebViewBuilder};

fn external(link: &str) {
    if let Ok(url) = Url::parse(link) {
        if matches!(url.scheme(), "http" | "https") {
            let _ = open::that_detached(url.as_str());
        }
    }
}

fn inside(link: &str, home: &Url) -> bool {
    Url::parse(link).is_ok_and(|url| {
        url.origin() == home.origin()
            || (url.scheme() == "https"
                && url.host_str() == Some("discord.com")
                && url.port().is_none()
                && ["/oauth2/", "/login", "/register", "/authorize"]
                    .iter()
                    .any(|p| url.path().starts_with(p)))
    })
}

// Keep the pipe open only for this window's lifetime. Never attach to a port
// that another program already owns.
fn preview(root: &std::path::Path) -> std::io::Result<std::process::Child> {
    use std::{
        io::{BufRead, BufReader},
        os::windows::process::CommandExt,
        process::{Command, Stdio},
    };
    let mut child = Command::new(root.join("runtime/python.exe"))
        .current_dir(root)
        .args(["-B", "portable.py"])
        .creation_flags(0x08000000)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()?;
    let mut status = String::new();
    BufReader::new(child.stdout.take().unwrap()).read_line(&mut status)?;
    if status.trim() != "READY" {
        return Err(std::io::Error::other("Local SCORD server failed"));
    }
    Ok(child)
}

fn device_id(origin: &str) -> windows::core::Result<String> {
    use sha2::{Digest, Sha256};
    use windows::{Storage::Streams::DataReader, System::Profile::SystemIdentification};
    let buffer = SystemIdentification::GetSystemIdForPublisher()?.Id()?;
    let mut bytes = vec![0; buffer.Length()? as usize];
    DataReader::FromBuffer(&buffer)?.ReadBytes(&mut bytes)?;
    let mut h = Sha256::new();
    h.update(b"SCORD/v1/");
    h.update(origin.as_bytes());
    h.update(bytes);
    Ok(format!("{:x}", h.finalize()))
}

fn main() -> wry::Result<()> {
    let events = EventLoop::new();
    let mut reader = png::Decoder::new(&include_bytes!("../../masaustu/simge.png")[..])
        .read_info()
        .unwrap();
    let mut data = vec![0; reader.output_buffer_size()];
    let info = reader.next_frame(&mut data).unwrap();
    let icon = Icon::from_rgba(data, info.width, info.height).ok();
    let window = WindowBuilder::new()
        .with_title("SCORD")
        .with_window_icon(icon)
        .with_inner_size(LogicalSize::new(1220, 820))
        .with_min_inner_size(LogicalSize::new(360, 480))
        .build(&events)
        .unwrap();
    let exe = std::env::current_exe().unwrap();
    let root = exe.parent().unwrap();
    let bundled = root.join("portable.py").is_file() && !std::env::args().any(|s| s == "--online");
    let local = bundled || std::env::args().any(|s| s == "--local");
    let mut server = bundled.then(|| preview(root));
    let failed = matches!(server, Some(Err(_)));
    let home = Url::parse(if local {
        "http://127.0.0.1:8765/"
    } else {
        "https://scordgg.onrender.com/"
    })
    .unwrap();
    let folder = std::path::PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap())
        .join("SCORD")
        .join(if local { "LocalWeb" } else { "Web" });
    let mut context = WebContext::new(Some(folder));
    let start_url = home.clone();
    let builder = WebViewBuilder::new_with_web_context(&mut context);
    let view = if failed {
        builder.with_html(r#"<meta charset="utf-8"><body style="background:#141526;color:white;font:18px system-ui;padding:10%"><h1>SCORD başlatılamadı</h1><p>Açık bir SCORD penceresi varsa kapat. ZIP dosyasının tamamını çıkardığını ve 8765 portunun boş olduğunu kontrol et.</p></body>"#)
    } else {
        builder
    }
        .with_navigation_handler(move |link| inside(&link, &home))
        .with_new_window_req_handler(|link, _| {
            external(&link);
            NewWindowResponse::Deny
        })
        .build(&window)?;
    if !failed {
        if let Ok(id) = device_id(start_url.as_str()) {
            let cookie = wry::cookie::Cookie::build(("scord_device", id))
                .domain(start_url.host_str().unwrap().to_string())
                .path("/")
                .secure(!local)
                .http_only(true)
                .same_site(wry::cookie::SameSite::Lax)
                .build();
            if let Err(e) = view.set_cookie(&cookie) {
                eprintln!("{e}");
            }
        }
        view.load_url(start_url.as_str())?;
    }
    events.run(move |event, _, flow| {
        let _keep_alive = (&view, &window, &context);
        *flow = ControlFlow::Wait;
        if let Event::WindowEvent {
            event: WindowEvent::CloseRequested,
            ..
        } = event
        {
            if let Some(Ok(mut child)) = server.take() {
                drop(child.stdin.take());
                let _ = child.wait();
            }
            *flow = ControlFlow::Exit;
        }
    })
}

#[test]
fn routes() {
    let home = Url::parse("https://scordgg.onrender.com/").unwrap();
    assert!(inside("https://discord.com/oauth2/authorize", &home));
    assert!(inside(
        "https://scordgg.onrender.com/api/auth/discord/callback",
        &home
    ));
    assert!(!inside("https://discord.com.example.org/login", &home));
    assert!(!inside("file:///C:/test", &home));
}

#[test]
#[cfg(windows)]
fn scoped_device() {
    let a = device_id("https://scordgg.onrender.com/").unwrap();
    assert_eq!(a.len(), 64);
    assert_eq!(a, device_id("https://scordgg.onrender.com/").unwrap());
    assert_ne!(a, device_id("http://127.0.0.1:8765/").unwrap());
}
