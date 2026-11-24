// Leggio for Mac, Windows and Linux: one window per Markdown file, the page (web/dist) does the reading and writing,
// this side does what a page can't: files, settings, keys, the AI chat, menus. The page calls `bridge` with a
// command name (same names the old Swift app answered); the app talks back with `leggio.render(...)` and friends.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use futures_util::StreamExt;
use percent_encoding::{percent_decode_str, utf8_percent_encode, AsciiSet, CONTROLS};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime};
use tauri::menu::{Menu, MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::webview::{PageLoadEvent, WebviewWindowBuilder};
use tauri::{AppHandle, Emitter, Manager, RunEvent, Url, WebviewUrl, WebviewWindow};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

const MD: [&str; 5] = ["md", "markdown", "mdown", "mkd", "mkdn"];
const KEYCHAIN: &str = "it.stek.leggio.chat";

fn is_md(p: &Path) -> bool {
    p.extension().and_then(|e| e.to_str()).map(|e| MD.contains(&e.to_lowercase().as_str())).unwrap_or(false)
}

// ---------- state ----------
struct Win {
    path: PathBuf,
    back: Vec<PathBuf>,
    fwd: Vec<PathBuf>,
    modified: Option<SystemTime>,
    ready: bool,
    fresh: bool,
    anchor: Option<String>,
    find: Option<String>,
}

#[derive(Default)]
struct App {
    wins: Mutex<HashMap<String, Win>>,
    chats: Mutex<HashMap<String, tauri::async_runtime::JoinHandle<()>>>,
    store: Mutex<Value>, // {prefs:{}, scroll:{path:y}, zoom:f}
    next: Mutex<u32>,
}

fn store_file(app: &AppHandle) -> PathBuf {
    app.path().app_config_dir().unwrap_or_else(|_| PathBuf::from(".")).join("settings.json")
}
fn save_store(app: &AppHandle) {
    let s = app.state::<App>().store.lock().unwrap().clone();
    let f = store_file(app);
    let _ = std::fs::create_dir_all(f.parent().unwrap());
    let _ = std::fs::write(f, serde_json::to_vec_pretty(&s).unwrap_or_default());
}
fn prefs(app: &AppHandle) -> Value { app.state::<App>().store.lock().unwrap().get("prefs").cloned().unwrap_or(json!({})) }
fn italian(app: &AppHandle) -> bool { prefs(app).get("lang").and_then(|v| v.as_str()) == Some("it") }
fn zoom(app: &AppHandle) -> f64 { app.state::<App>().store.lock().unwrap().get("zoom").and_then(|v| v.as_f64()).unwrap_or(1.0) }

// ---------- paths and URLs ----------
// Asset URL of a file or folder, one path segment at a time so links like "../img.png" resolve.
const SEG: &AsciiSet = &CONTROLS.add(b' ').add(b'"').add(b'#').add(b'%').add(b'?').add(b'<').add(b'>').add(b'`').add(b'{').add(b'}').add(b':');
fn asset_url(p: &Path, dir: bool) -> String {
    let s = p.to_string_lossy().replace('\\', "/");
    let enc = s.split('/').map(|seg| utf8_percent_encode(seg, SEG).to_string()).collect::<Vec<_>>().join("/");
    // The asset protocol drops one leading "/", so an absolute Unix path keeps its own as %2F.
    let enc = match enc.strip_prefix('/') { Some(r) => format!("%2F{r}"), None => enc };
    let base = if cfg!(windows) { "http://asset.localhost/" } else { "asset://localhost/" };
    format!("{base}{enc}{}", if dir { "/" } else { "" })
}
fn file_url(p: &Path) -> String { Url::from_file_path(p).map(|u| u.to_string()).unwrap_or_default() }
// The page names files as file:// URLs (folder list, search) or as asset URLs (links, images).
fn to_path(s: &str) -> Option<PathBuf> {
    let u = Url::parse(s).ok()?;
    if u.scheme() == "file" { return u.to_file_path().ok() }
    if u.scheme() == "asset" || u.host_str() == Some("asset.localhost") {
        let raw = u.path().strip_prefix('/').unwrap_or(u.path());
        return Some(PathBuf::from(percent_decode_str(raw).decode_utf8_lossy().to_string()));
    }
    None
}
fn mtime(p: &Path) -> Option<SystemTime> { std::fs::metadata(p).and_then(|m| m.modified()).ok() }

fn date(t: SystemTime, it: bool) -> String {
    let d: chrono::DateTime<chrono::Local> = t.into();
    use chrono::{Datelike, Timelike};
    let m = d.month0() as usize;
    let mon = if it { ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"][m] }
              else { ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m] };
    format!("{} {} {} {}, {:02}:{:02}", if it { "modificato" } else { "modified" }, d.day(), mon, d.year(), d.hour(), d.minute())
}

// First start after the Swift version (Mac): its settings come along (theme, accent, language, reading positions…).
fn old_settings() -> Option<Value> {
    #[cfg(target_os = "macos")]
    {
        let f = PathBuf::from(std::env::var("HOME").ok()?).join("Library/Preferences/it.stek.leggio.plist");
        let old = serde_json::to_value(plist::Value::from_file(f).ok()?).ok()?;
        return Some(json!({ "prefs": old.get("prefs").cloned().unwrap_or(json!({})), "scroll": old.get("scroll").cloned().unwrap_or(json!({})), "zoom": old.get("zoom").cloned().unwrap_or(json!(1.0)) }));
    }
    #[allow(unreachable_code)]
    None
}

// ---------- windows ----------
fn open_file(app: &AppHandle, path: PathBuf) {
    let path = std::fs::canonicalize(&path).unwrap_or(path);
    let st = app.state::<App>();
    let existing = st.wins.lock().unwrap().iter().find(|(_, w)| w.path == path).map(|(l, _)| l.clone());
    if let Some(l) = existing {
        if let Some(w) = app.get_webview_window(&l) { let _ = w.set_focus(); }
        return;
    }
    let label = { let mut n = st.next.lock().unwrap(); *n += 1; format!("w{n}") };
    st.wins.lock().unwrap().insert(label.clone(), Win { path: path.clone(), back: vec![], fwd: vec![], modified: None, ready: false, fresh: true, anchor: None, find: None });
    let lang = if italian(app) { "it" } else { "en" };
    let light = prefs(app).get("mode").and_then(|v| v.as_str()) == Some("light");
    let (a1, l1, a2, l2) = (app.clone(), label.clone(), app.clone(), label.clone());
    let mut b = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
        .title(path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default())
        .inner_size(1180.0, 1000.0)
        .min_inner_size(480.0, 400.0)
        .theme(Some(if light { tauri::Theme::Light } else { tauri::Theme::Dark }))
        .background_color(if light { tauri::window::Color(255, 255, 255, 255) } else { tauri::window::Color(8, 9, 10, 255) })
        // Runs before any page script: the page is built in the right language from the first frame.
        .initialization_script(format!("window.leggioLang = localStorage.getItem('leggioLang') || '{lang}'"))
        .on_page_load(move |_, p| if p.event() == PageLoadEvent::Finished {
            if let Some(w) = a1.state::<App>().wins.lock().unwrap().get_mut(&l1) { w.ready = true; }
            let _ = a1.get_webview_window(&l1).map(|w| w.set_zoom(zoom(&a1)));
            render(&a1, &l1);
            // Development builds only: LEGGIO_EVAL runs a test script in the page once it has rendered.
            #[cfg(debug_assertions)]
            if let (Ok(js), Some(w)) = (std::env::var("LEGGIO_EVAL"), a1.get_webview_window(&l1)) { let _ = w.eval(js); }
        })
        // Links: another .md opens here (⌘/Ctrl-click: new window, handled by the page), web links in the browser.
        .on_navigation(move |u| {
            if u.scheme() == "tauri" || u.host_str() == Some("tauri.localhost") || u.scheme() == "about" { return true; }
            if let Some(p) = to_path(u.as_str()).filter(|p| is_md(p)) {
                let (a, l, frag) = (a2.clone(), l2.clone(), u.fragment().map(String::from));
                let _ = a2.run_on_main_thread(move || go(&a, &l, p, frag, None, true));
            } else if matches!(u.scheme(), "http" | "https" | "mailto") {
                let _ = a2.opener().open_url(u.as_str(), None::<&str>);
            }
            false
        });
    #[cfg(target_os = "macos")]
    { b = b.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true); }
    if b.build().is_err() { st.wins.lock().unwrap().remove(&label); }
}

fn render(app: &AppHandle, label: &str) {
    let Some(w) = app.get_webview_window(label) else { return };
    let st = app.state::<App>();
    let it = italian(app);
    let mut wins = st.wins.lock().unwrap();
    let Some(win) = wins.get_mut(label) else { return };
    if !win.ready { return }
    win.modified = mtime(&win.path);
    let Ok(bytes) = std::fs::read(&win.path) else { return };
    let saved = st.store.lock().unwrap().get("scroll").and_then(|s| s.get(win.path.to_string_lossy().as_ref())).and_then(|v| v.as_f64()).unwrap_or(0.0);
    let mut a = json!({
        "text": String::from_utf8_lossy(&bytes),
        "base": asset_url(win.path.parent().unwrap_or(Path::new("/")), true),
        "path": file_url(&win.path),
        "name": win.path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
        "modified": win.modified.map(|m| date(m, it)).unwrap_or_default(),
        "fresh": win.fresh, "prefs": prefs(app), "savedY": saved,
        "canBack": !win.back.is_empty(), "canForward": !win.fwd.is_empty(),
    });
    if let Some(x) = win.anchor.take() { a["anchor"] = json!(x) }
    if let Some(x) = win.find.take() { a["find"] = json!(x) }
    win.fresh = false;
    drop(wins);
    let _ = w.eval(format!("leggio.render({a})"));
}

fn go(app: &AppHandle, label: &str, target: PathBuf, anchor: Option<String>, find: Option<String>, history: bool) {
    let Some(w) = app.get_webview_window(label) else { return };
    let target = std::fs::canonicalize(&target).unwrap_or(target);
    {
        let st = app.state::<App>();
        let mut wins = st.wins.lock().unwrap();
        let Some(win) = wins.get_mut(label) else { return };
        if win.path == target {
            drop(wins);
            if let Some(q) = find { let _ = w.eval(format!("leggioFind({})", json!(q))); }
            else if let Some(a) = anchor { let _ = w.eval(format!("document.getElementById({})?.scrollIntoView({{behavior:'smooth'}})", json!(a))); }
            return;
        }
        if history { let cur = win.path.clone(); win.back.push(cur); win.fwd.clear(); }
        win.path = target.clone();
        (win.fresh, win.anchor, win.find) = (true, anchor, find);
    }
    let _ = w.set_title(&target.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default());
    render(app, label);
}

fn step(app: &AppHandle, label: &str, back: bool) {
    let target = {
        let st = app.state::<App>();
        let mut wins = st.wins.lock().unwrap();
        let Some(win) = wins.get_mut(label) else { return };
        let Some(t) = (if back { win.back.pop() } else { win.fwd.pop() }) else { return };
        let cur = win.path.clone();
        if back { win.fwd.push(cur) } else { win.back.push(cur) }
        t
    };
    go(app, label, target, None, None, false);
}

fn current(app: &AppHandle, label: &str) -> Option<PathBuf> { app.state::<App>().wins.lock().unwrap().get(label).map(|w| w.path.clone()) }

fn open_dialog(app: &AppHandle) {
    let a = app.clone();
    app.dialog().file().add_filter("Markdown", &MD).pick_files(move |files| {
        match files {
            Some(fs) => for f in fs { if let Ok(p) = f.into_path() { open_file(&a, p) } },
            None => if a.webview_windows().is_empty() { a.exit(0) },
        }
    });
}

// ---------- calls from the page ----------
#[tauri::command]
async fn bridge(app: AppHandle, window: WebviewWindow, cmd: String, args: Value) -> Value {
    let label = window.label().to_string();
    #[cfg(debug_assertions)]
    eprintln!("bridge {cmd}");
    let s = |k: &str| args.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let st = app.state::<App>();
    match cmd.as_str() {
        "setPref" => {
            { let mut store = st.store.lock().unwrap(); store["prefs"][s("key")] = args.get("value").cloned().unwrap_or(Value::Null); }
            save_store(&app); Value::Null
        }
        "scroll" => {
            if let Some(p) = current(&app, &label) {
                st.store.lock().unwrap()["scroll"][p.to_string_lossy().to_string()] = args.get("y").cloned().unwrap_or(Value::Null);
                save_store(&app);
            }
            Value::Null
        }
        "mode" => {
            st.store.lock().unwrap()["prefs"]["mode"] = json!(s("mode")); save_store(&app);
            let theme = if s("mode") == "light" { tauri::Theme::Light } else { tauri::Theme::Dark };
            for w in app.webview_windows().values() { let _ = w.set_theme(Some(theme)); }
            Value::Null
        }
        "lang" => {
            let l = if s("lang") == "it" { "it" } else { "en" };
            st.store.lock().unwrap()["prefs"]["lang"] = json!(l); save_store(&app);
            if let Ok(m) = build_menu(&app) { let _ = app.set_menu(m); }
            // Every window reloads in the new language; the page-load handler renders the file again.
            for (l2, w) in app.webview_windows() {
                if let Some(x) = st.wins.lock().unwrap().get_mut(&l2) { x.ready = false; x.fresh = true; }
                let _ = w.eval(format!("localStorage.setItem('leggioLang','{l}'); location.reload()"));
            }
            Value::Null
        }
        "folder" => {
            let Some(cur) = current(&app, &label) else { return json!([]) };
            let dir = cur.parent().unwrap_or(Path::new("/"));
            let mut items: Vec<PathBuf> = std::fs::read_dir(dir).map(|r| r.flatten().map(|e| e.path()).filter(|p| is_md(p) && !p.file_name().unwrap().to_string_lossy().starts_with('.')).collect()).unwrap_or_default();
            items.sort_by_key(|p| p.file_name().unwrap().to_string_lossy().to_lowercase());
            json!(items.iter().map(|p| json!({
                "name": p.file_name().unwrap().to_string_lossy(), "path": file_url(p),
                "modified": mtime(p).and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok()).map(|d| d.as_millis() as f64).unwrap_or(0.0),
                "current": *p == cur,
            })).collect::<Vec<_>>())
        }
        "read" => to_path(&s("path")).and_then(|p| std::fs::read(p).ok()).map(|d| json!(String::from_utf8_lossy(&d[..d.len().min(200_000)]))).unwrap_or(Value::Null),
        "search" => {
            let Some(cur) = current(&app, &label) else { return json!([]) };
            let dir = cur.parent().unwrap_or(Path::new("/")).to_path_buf();
            let q = s("q");
            tauri::async_runtime::spawn_blocking(move || search(&q, &dir)).await.unwrap_or(json!([]))
        }
        "open" => { if let Some(p) = to_path(&s("path")) { let f = args.get("find").and_then(|v| v.as_str()).map(String::from); go(&app, &label, p, None, f, true) } Value::Null }
        "openWindow" => { if let Some(p) = to_path(&s("path")) { open_file(&app, p) } Value::Null }
        "openDialog" => { open_dialog(&app); Value::Null }
        "back" => { step(&app, &label, true); Value::Null }
        "forward" => { step(&app, &label, false); Value::Null }
        "edit" => { if let Some(p) = current(&app, &label) { open_elsewhere(&app, &p) } Value::Null }
        "reveal" => { if let Some(p) = current(&app, &label) { let _ = app.opener().reveal_item_in_dir(p); } Value::Null }
        "finder" => {
            // A path written in the document, relative to the document's folder.
            let raw = s("path");
            let home = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")).unwrap_or_default();
            let raw = raw.strip_prefix('~').map(|r| format!("{home}{r}")).unwrap_or(raw);
            let f = if Path::new(&raw).is_absolute() { PathBuf::from(&raw) } else { current(&app, &label).and_then(|c| c.parent().map(|d| d.join(&raw))).unwrap_or_default() };
            let ok = f.exists();
            if ok { let _ = app.opener().reveal_item_in_dir(f); }
            json!(ok)
        }
        "write" => {
            // Refused if the file changed on disk since the page last read it, so nothing written elsewhere is lost.
            let Some(p) = current(&app, &label) else { return json!(false) };
            let now = std::fs::read(&p).map(|d| String::from_utf8_lossy(&d).to_string()).unwrap_or_default();
            if now != s("base") { return json!(false) }
            let tmp = p.with_extension("leggio-tmp");
            json!(std::fs::write(&tmp, s("text")).and_then(|_| std::fs::rename(&tmp, &p)).is_ok())
        }
        "keySet" => {
            if let Ok(e) = keyring::Entry::new(KEYCHAIN, &s("account")) {
                let k = s("key");
                let _ = if k.is_empty() { e.delete_credential() } else { e.set_password(&k) };
            }
            json!(true)
        }
        "keyHas" => json!(key(&s("account")).is_some()),
        "chat" => {
            let id = s("id");
            let (a, w) = (args.clone(), window.clone());
            let app2 = app.clone();
            let id2 = id.clone();
            let h = tauri::async_runtime::spawn(async move {
                chat(a, |ev| { let _ = w.eval(format!("leggioChat.on({ev})")); }).await;
                app2.state::<App>().chats.lock().unwrap().remove(&id2);
            });
            st.chats.lock().unwrap().insert(id, h);
            json!(true)
        }
        "chatStop" => {
            if let Some(h) = st.chats.lock().unwrap().remove(&s("id")) { h.abort() }
            Value::Null
        }
        "chatModels" => json!(models(&args).await),
        "print" => { let _ = window.print(); Value::Null }
        "copy" => { let _ = app.clipboard().write_text(s("text")); Value::Null }
        "zoom" => {
            let step = args.get("step").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let z = if args.get("reset").is_some() { set_zoom(&app, 1.0) } else if step != 0.0 { set_zoom(&app, zoom(&app) + step * 0.1) } else { zoom(&app) };
            json!(z)
        }
        _ => Value::Null,
    }
}

fn set_zoom(app: &AppHandle, z: f64) -> f64 {
    let v = (z.clamp(0.6, 2.5) * 10.0).round() / 10.0;
    for w in app.webview_windows().values() { let _ = w.set_zoom(v); }
    app.state::<App>().store.lock().unwrap()["zoom"] = json!(v);
    save_store(app);
    v
}

fn open_elsewhere(app: &AppHandle, p: &Path) {
    #[cfg(target_os = "macos")]
    for id in ["com.microsoft.VSCode", "com.todesktop.230313mzl4w4u92", "dev.zed.Zed", "com.apple.TextEdit"] {
        if std::process::Command::new("open").arg("-b").arg(id).arg(p).status().map(|s| s.success()).unwrap_or(false) { return }
    }
    #[cfg(not(target_os = "macos"))]
    { let _ = app.opener().open_path(p.to_string_lossy(), Some(if cfg!(windows) { "notepad" } else { "xdg-open" })); }
    let _ = app;
}

// Lines containing q in the Markdown files of a folder and its subfolders (bounded, so a huge folder stays fast).
fn search(q: &str, dir: &Path) -> Value {
    if q.chars().count() < 3 { return json!([]) }
    let ql = q.to_lowercase();
    let skip = ["node_modules", ".git", "build", "dist", "Library"];
    let (mut out, mut seen) = (vec![], 0);
    let walk = walkdir::WalkDir::new(dir).max_depth(4).into_iter()
        .filter_entry(|e| { let n = e.file_name().to_string_lossy(); !(n.starts_with('.') && e.depth() > 0) && !skip.contains(&n.as_ref()) });
    for e in walk.flatten() {
        if !e.file_type().is_file() || !is_md(e.path()) { continue }
        seen += 1;
        if seen > 400 || out.len() >= 50 { break }
        let Ok(text) = std::fs::read_to_string(e.path()) else { continue };
        let mut per = 0;
        for (i, line) in text.lines().enumerate() {
            if !line.to_lowercase().contains(&ql) { continue }
            let clean = line.trim().trim_start_matches(|c: char| "#>*-0123456789. |".contains(c));
            out.push(json!({ "name": e.file_name().to_string_lossy(), "path": file_url(e.path()), "line": i + 1, "text": clean.chars().take(140).collect::<String>() }));
            per += 1;
            if per == 3 { break }
        }
    }
    json!(out)
}

// ---------- AI chat ----------
// Keys live in the system keychain (Keychain on Mac, Credential Manager on Windows, Secret Service on Linux), never in the page.
fn key(account: &str) -> Option<String> { keyring::Entry::new(KEYCHAIN, account).ok()?.get_password().ok().filter(|k| !k.is_empty()) }

async fn models(b: &Value) -> Vec<String> {
    let s = |k: &str| b.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let client = reqwest::Client::new();
    let req = if s("provider") == "openai" {
        let base = s("url"); let base = base.trim_end_matches('/');
        let r = client.get(format!("{}/models", if base.is_empty() { "http://localhost:11434/v1" } else { base }));
        match key("openai") { Some(k) => r.bearer_auth(k), None => r }
    } else {
        let Some(k) = key("anthropic") else { return vec![] };
        client.get("https://api.anthropic.com/v1/models?limit=100").header("x-api-key", k).header("anthropic-version", "2026-10-21")
    };
    let Ok(r) = req.timeout(Duration::from_secs(8)).send().await else { return vec![] };
    let Ok(j) = r.json::<Value>().await else { return vec![] };
    j["data"].as_array().map(|a| a.iter().filter_map(|m| m["id"].as_str().map(String::from)).collect()).unwrap_or_default()
}

// Streams {id, type: text|done|error, text} back to the page.
async fn chat(b: Value, emit: impl Fn(Value)) {
    let s = |k: &str| b.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let (id, provider, model, system) = (s("id"), s("provider"), s("model"), s("system"));
    let it = s("lang") == "it";
    let say = |t: &str, x: &str| emit(json!({ "id": id, "type": t, "text": x }));
    let msgs = b.get("messages").cloned().unwrap_or(json!([]));
    let client = reqwest::Client::new();
    let anthropic = provider != "openai";
    let req = if anthropic {
        let Some(k) = key("anthropic") else { return say("error", if it { "Manca la chiave API di Claude: aprila nelle impostazioni della chat." } else { "Claude's API key is missing: add it in the chat settings." }) };
        let mut body = json!({ "model": model, "max_tokens": 64000, "stream": true, "system": system, "messages": msgs,
                               "cache_control": { "type": "ephemeral" } }); // the document sits in the system prompt: cached between questions
        let mut r = client.post("https://api.anthropic.com/v1/messages").header("x-api-key", k).header("anthropic-version", "2026-10-21");
        // On a safety decline the API re-runs the turn on another model by itself (models that support it).
        if ["claude-opus-5", "claude-fable-5", "claude-sonnet-5-5"].iter().any(|p| model.starts_with(p)) {
            r = r.header("anthropic-beta", "server-side-fallback-2026-07-01");
            body["fallbacks"] = json!("default");
        }
        r.json(&body)
    } else {
        let base = s("url"); let base = base.trim_end_matches('/');
        let mut all = vec![json!({ "role": "system", "content": system })];
        all.extend(msgs.as_array().cloned().unwrap_or_default());
        let r = client.post(format!("{}/chat/completions", if base.is_empty() { "http://localhost:11434/v1" } else { base }))
            .json(&json!({ "model": model, "stream": true, "messages": all }));
        match key("openai") { Some(k) => r.bearer_auth(k), None => r }
    };
    let resp = match req.timeout(Duration::from_secs(300)).send().await {
        Ok(r) => r,
        Err(e) => return say("error", &format!("{} {e}", if it { "Non riesco a raggiungere il modello:" } else { "Can't reach the model:" })),
    };
    if !resp.status().is_success() {
        let code = resp.status().as_u16();
        let raw = resp.text().await.unwrap_or_default();
        let j: Value = serde_json::from_str(&raw).unwrap_or(Value::Null);
        let msg = j["error"]["message"].as_str().or(j["error"].as_str()).map(String::from).unwrap_or_else(|| raw.chars().take(300).collect());
        return say("error", &format!("{} {code}: {msg}", if it { "Errore" } else { "Error" }));
    }
    let mut stream = resp.bytes_stream();
    let mut buf = String::new();
    while let Some(chunk) = stream.next().await {
        let Ok(chunk) = chunk else { break };
        buf.push_str(&String::from_utf8_lossy(&chunk));
        while let Some(n) = buf.find('\n') {
            let line: String = buf.drain(..=n).collect();
            let Some(data) = line.trim().strip_prefix("data:") else { continue };
            let data = data.trim();
            if data == "[DONE]" { return say("done", "") }
            let Ok(e) = serde_json::from_str::<Value>(data) else { continue };
            if anthropic {
                match e["type"].as_str() {
                    Some("content_block_delta") if e["delta"]["type"] == "text_delta" => say("text", e["delta"]["text"].as_str().unwrap_or("")),
                    Some("message_delta") if e["delta"]["stop_reason"] == "refusal" =>
                        say("error", if it { "Claude ha rifiutato di rispondere a questa richiesta." } else { "Claude declined to answer this request." }),
                    Some("error") => say("error", e["error"]["message"].as_str().unwrap_or(if it { "Errore dal servizio" } else { "Error from the service" })),
                    _ => {}
                }
            } else if let Some(t) = e["choices"][0]["delta"]["content"].as_str() {
                say("text", t)
            }
        }
    }
    say("done", "")
}

// ---------- menu ----------
// On the Mac the menu bar holds the shortcuts; on Windows and Linux the page handles them (no menu bar on the window).
fn build_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let it = italian(app);
    let l = |it_s: &'static str, en: &'static str| if it { it_s } else { en };
    let item = |id: &str, text: &str, acc: Option<&str>| {
        let b = MenuItemBuilder::with_id(id, text);
        match acc { Some(a) => b.accelerator(a), None => b }.build(app)
    };
    let leggio = SubmenuBuilder::new(app, "Leggio").about(None).separator().hide().hide_others().separator().quit().build()?;
    let file = SubmenuBuilder::new(app, "File")
        .item(&item("open", l("Apri…", "Open…"), Some("CmdOrCtrl+O"))?)
        .item(&item("page:edit", l("Scrivi", "Write"), Some("CmdOrCtrl+E"))?)
        .item(&item("elsewhere", l("Apri in un altro editor", "Open in Another Editor"), None)?)
        .item(&item("reveal", l("Mostra nel Finder", "Show in Finder"), Some("CmdOrCtrl+Shift+R"))?)
        .separator().close_window().separator()
        .item(&item("print", l("Stampa / PDF…", "Print / PDF…"), Some("CmdOrCtrl+P"))?)
        .build()?;
    let edit = SubmenuBuilder::new(app, l("Modifica", "Edit"))
        .undo().redo().separator().cut().copy().paste().select_all().separator()
        .item(&item("page:find", l("Cerca nella pagina…", "Find in Page…"), Some("CmdOrCtrl+F"))?)
        .item(&item("findNext", l("Trova successivo", "Find Next"), Some("CmdOrCtrl+G"))?)
        .item(&item("findPrev", l("Trova precedente", "Find Previous"), Some("CmdOrCtrl+Shift+G"))?)
        .separator()
        .item(&item("page:palette", l("Cerca ovunque…", "Search Everywhere…"), Some("CmdOrCtrl+K"))?)
        .build()?;
    let view = SubmenuBuilder::new(app, l("Vista", "View"))
        .item(&item("page:sidebar", l("Barra laterale", "Sidebar"), Some("CmdOrCtrl+B"))?)
        .item(&item("page:focus", l("Concentrazione", "Focus"), Some("CmdOrCtrl+Shift+F"))?)
        .item(&item("page:chat", l("Chat con l'IA", "Chat with AI"), Some("CmdOrCtrl+J"))?)
        .separator()
        .item(&item("page:wide", l("Righe larghe o comode", "Wide or Comfortable Lines"), None)?)
        .item(&item("page:motion", l("Sfondo animato", "Moving Backdrop"), None)?)
        .separator()
        .item(&item("zoomIn", l("Ingrandisci testo", "Bigger Text"), Some("CmdOrCtrl+Plus"))?)
        .item(&item("zoomOut", l("Riduci testo", "Smaller Text"), Some("CmdOrCtrl+-"))?)
        .item(&item("zoomReset", l("Dimensione reale", "Actual Size"), Some("CmdOrCtrl+0"))?)
        .separator()
        .item(&item("page:foldAll", l("Chiudi tutte le sezioni", "Collapse All Sections"), None)?)
        .item(&item("page:unfoldAll", l("Apri tutte le sezioni", "Expand All Sections"), None)?)
        .separator().fullscreen()
        .build()?;
    let goto = SubmenuBuilder::new(app, l("Vai", "Go"))
        .item(&item("back", l("Indietro", "Back"), Some("CmdOrCtrl+["))?)
        .item(&item("forward", l("Avanti", "Forward"), Some("CmdOrCtrl+]"))?)
        .item(&item("page:top", l("Torna all'inizio", "Back to Top"), Some("CmdOrCtrl+Up"))?)
        .build()?;
    let window = SubmenuBuilder::new(app, l("Finestra", "Window")).minimize().build()?;
    MenuBuilder::new(app).items(&[&leggio, &file, &edit, &view, &goto, &window]).build()
}

fn on_menu(app: &AppHandle, id: &str) {
    if id == "open" { return open_dialog(app) }
    let Some(w) = app.webview_windows().into_values().find(|w| w.is_focused().unwrap_or(false)) else { return };
    let label = w.label().to_string();
    match id {
        "findNext" => { let _ = w.eval("leggio.findNext(false)"); }
        "findPrev" => { let _ = w.eval("leggio.findNext(true)"); }
        "elsewhere" => if let Some(p) = current(app, &label) { open_elsewhere(app, &p) },
        "reveal" => if let Some(p) = current(app, &label) { let _ = app.opener().reveal_item_in_dir(p); },
        "print" => { let _ = w.print(); }
        "zoomIn" => { set_zoom(app, zoom(app) + 0.1); }
        "zoomOut" => { set_zoom(app, zoom(app) - 0.1); }
        "zoomReset" => { set_zoom(app, 1.0); }
        "back" => step(app, &label, true),
        "forward" => step(app, &label, false),
        _ => if let Some(c) = id.strip_prefix("page:") { let _ = w.eval(format!("leggio.cmd({})", json!(c))); },
    }
}

fn main() {
    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default();
    #[cfg(not(target_os = "macos"))]
    {
        // A second launch (double-click on another file) hands its files to the running app.
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _| {
            for a in argv.iter().skip(1) { let p = PathBuf::from(a); if is_md(&p) { open_file(app, p) } }
        }));
    }
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(App::default())
        .invoke_handler(tauri::generate_handler![bridge])
        .on_menu_event(|app, e| on_menu(app, e.id().as_ref()))
        .on_window_event(|w, e| if let tauri::WindowEvent::Destroyed = e {
            let st = w.state::<App>();
            st.wins.lock().unwrap().remove(w.label());
        })
        .setup(|app| {
            let h = app.handle().clone();
            let saved = std::fs::read(store_file(&h)).ok().and_then(|d| serde_json::from_slice::<Value>(&d).ok()).unwrap_or_else(|| old_settings().unwrap_or(json!({})));
            let mut s = Map::new();
            s.insert("prefs".into(), saved.get("prefs").cloned().unwrap_or(json!({})));
            s.insert("scroll".into(), saved.get("scroll").cloned().unwrap_or(json!({})));
            s.insert("zoom".into(), saved.get("zoom").cloned().unwrap_or(json!(1.0)));
            *h.state::<App>().store.lock().unwrap() = Value::Object(s);
            #[cfg(target_os = "macos")]
            { let m = build_menu(&h)?; app.set_menu(m)?; }
            // Files given on the command line (Windows/Linux double-click).
            for a in std::env::args().skip(1) { let p = PathBuf::from(&a); if is_md(&p) { open_file(&h, p) } }
            // The file watcher: editors save atomically, so a missing file just waits for the next tick.
            let w = h.clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(Duration::from_millis(700));
                let changed: Vec<String> = w.state::<App>().wins.lock().unwrap().iter()
                    .filter(|(_, x)| x.ready && mtime(&x.path).is_some() && mtime(&x.path) != x.modified).map(|(l, _)| l.clone()).collect();
                for l in changed { let (a, l2) = (w.clone(), l.clone()); let _ = w.run_on_main_thread(move || render(&a, &l2)); }
            });
            // Launched on its own: ask for a file (on the Mac, files from Finder arrive just after through Opened).
            let d = h.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(500));
                let d2 = d.clone();
                let _ = d.run_on_main_thread(move || if d2.webview_windows().is_empty() { open_dialog(&d2) });
            });
            let _ = h.emit("ready", ());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Leggio could not start");
    app.run(|app, event| {
        #[cfg(target_os = "macos")]
        if let RunEvent::Opened { urls } = &event {
            for u in urls { if let Ok(p) = u.to_file_path() { open_file(app, p) } }
        }
        let _ = (app, event);
    });
}
